import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { pointsForAmount } from "../loyalty/loyalty.rules";
import { Prisma } from "@prisma/client";
import { barcodeLookupCandidates, resolveBarcodeMapKey } from "../../common/barcode.util";
import { searchStorefrontProductIds, normalizeSearchText } from "../../common/smart-search";
import { PrismaService } from "../../common/prisma.service";
import { resolveProductNames } from "../../common/product-names.util";
import { resolveProductDescriptions } from "../../common/product-descriptions.util";
import { HomeFeedCacheService } from "../../common/home-feed-cache.service";
import { LowStockPolicy } from "../../common/low-stock.policy";
import { paginate } from "../../common/dto/pagination.dto";
import { getCached, setCached } from "../../common/memory-cache.util";
import { CategoriesService } from "./categories.service";
import { AdvisorService } from "../advisor/advisor.service";
import { CreateProductDto, QueryProductsDto, UpdateProductDto } from "./dto/product.dto";
import { InventorySyncService } from "../sync/inventory-sync.service";
import { ProductOffersService } from "../sync/product-offers.service";
import { SettingsService } from "../settings/settings.service";
import { withPlaceholderImages, activeWithoutRealImagesWhere, hasRealProductImagesWhere } from "../../common/product-placeholder.util";
import { rewriteProductMediaUrls, rewriteMediaUrl } from "../../common/media-url.util";
import { PRODUCT_ORDER_BY_BRAND, PRODUCT_ORDER_WITHIN_BRAND } from "../../common/product-order.util";
import { sortShadesByNumber } from "../../common/shade-sort.util";
import { resolveBrandId, resolveCategoryId } from "../../common/entity-resolve.util";
import {
  dedupeKeysForMedia,
  partitionDuplicateProductImages,
  type MediaForDedupe,
} from "./product-image-dedupe.util";

const productRelationsFull = {
  brand: { select: { id: true, name: true, slug: true } },
  category: { select: { id: true, name: true, slug: true } },
  subcategory: { select: { id: true, name: true, slug: true, parentId: true } },
  tertiaryCategory: { select: { id: true, name: true, slug: true, parentId: true } },
  subcategories: { select: { id: true, name: true, slug: true, parentId: true } },
  tertiaryCategories: { select: { id: true, name: true, slug: true, parentId: true } },
  images: {
    orderBy: { position: "asc" as const },
    include: { media: true },
  },
  shades: { orderBy: { position: "asc" as const }, include: { image: true } },
  variants: true,
  skinConcerns: { include: { concern: { select: { id: true, slug: true, name: true } } } },
};

export const productRelationsLite = {
  brand: { select: { id: true, name: true, slug: true } },
  category: { select: { id: true, name: true, slug: true } },
  subcategory: { select: { id: true, name: true, slug: true, parentId: true } },
  tertiaryCategory: { select: { id: true, name: true, slug: true, parentId: true } },
  images: {
    take: 1,
    orderBy: { position: "asc" as const },
    include: { media: true },
  },
  shades: {
    orderBy: { position: "asc" as const },
    include: { image: true },
  },
  _count: { select: { shades: true, variants: true, images: true } },
};

/** أقصى عدد معرّفات في `ids` (رفوف مختارة يدوياً، «تابعي التسوق»). */
const MAX_IDS = 50;

/** «a,b,c» ← معرّفات فريدة بالترتيب، حتى 50. */
function parseIdList(raw?: string | null): string[] {
  if (!raw) return [];
  const ids = raw
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  return [...new Set(ids)].slice(0, MAX_IDS);
}

/**
 * مفاتيح أنواع البشرة ← أسماؤها العربية. نموذج المنتج في لوحة التحكم يحفظ الاسم العربي («جافة»)،
 * والتطبيق والباقات يرسلان المفتاح («dry») — نطابق الصيغتين معاً.
 */
const SKIN_TYPE_LABELS: Record<string, string> = {
  dry: "جافة",
  oily: "دهنية",
  combination: "مختلطة",
  normal: "عادية",
  sensitive: "حساسة",
};

/**
 * نوع البشرة محفوظ نصاً بصيغة JSON (`["دهنية","جافة"]`) — نطابق القيمة بين علامتي تنصيص
 * حتى لا تطابق جزءاً من قيمة أخرى، وبلا حساسية لحالة الأحرف، بالمفتاح وبالاسم العربي.
 */
function skinTypeWhere(raw?: string | null): Prisma.ProductWhereInput | null {
  const value = raw?.trim().replace(/"/g, "");
  if (!value) return null;
  const key = value.toLowerCase();
  const byLabel = Object.keys(SKIN_TYPE_LABELS).find((k) => SKIN_TYPE_LABELS[k] === value);
  const variants = [...new Set([value, SKIN_TYPE_LABELS[key], byLabel].filter((v): v is string => Boolean(v)))];
  return { OR: variants.map((v) => ({ skinType: { contains: `"${v}"`, mode: "insensitive" as const } })) };
}

/** أقسام «العالم» المرتبطة: الفرعية (أو الدقيقة) كما هي، والرئيسية القديمة بكل فروعها. */
export interface WorldScope {
  subIds: string[];
  legacyRootIds: string[];
}

/**
 * شرط منتجات العالم — اتحاد ما تعرضه أقسامه عند فتحها (نفس منطق buildCategoryFilter):
 * القسم الفرعي ودقيقه، والرئيسي القديم بكل فروعه، بالحقول المفردة وبالتصنيف المتعدد معاً.
 * null = عالم بلا أقسام مرتبطة (لا تضييق).
 */
export function worldProductMatch(scope: WorldScope): Prisma.ProductWhereInput[] | null {
  const { subIds, legacyRootIds } = scope;
  const match: Prisma.ProductWhereInput[] = [];
  if (subIds.length) {
    match.push(
      { subcategoryId: { in: subIds } },
      { subcategories: { some: { id: { in: subIds } } } },
      { tertiaryCategory: { parentId: { in: subIds } } },
      { tertiaryCategories: { some: { parentId: { in: subIds } } } },
      // عالم يربط قسماً دقيقاً مباشرة.
      { tertiaryCategoryId: { in: subIds } },
      { tertiaryCategories: { some: { id: { in: subIds } } } },
    );
  }
  if (legacyRootIds.length) {
    match.push(
      { categoryId: { in: legacyRootIds } },
      { subcategory: { parentId: { in: legacyRootIds } } },
      { subcategories: { some: { parentId: { in: legacyRootIds } } } },
      { tertiaryCategory: { parent: { parentId: { in: legacyRootIds } } } },
      { tertiaryCategories: { some: { parent: { parentId: { in: legacyRootIds } } } } },
    );
  }
  return match.length ? match : null;
}

/**
 * نطاق العالم من الـ slug (يُحفظ دقيقة). عالم غير موجود أو موقوف = null (القائمة بلا تضييق،
 * فالروابط القديمة لعالم أُوقف لا تنتهي بصفحة فارغة).
 */
export async function resolveWorldScope(prisma: PrismaService, slug?: string | null): Promise<WorldScope | null> {
  const key = slug?.trim();
  if (!key) return null;
  const cacheKey = `world:scope:${key}`;
  const hit = getCached<WorldScope | false>(cacheKey);
  if (hit !== null) return hit || null;
  const world = await prisma.world.findFirst({
    where: { slug: key, isActive: true },
    select: { categories: { select: { category: { select: { id: true, parentId: true } } } } },
  });
  const linked = world?.categories.map((link) => link.category) ?? [];
  const scope: WorldScope | null = world
    ? {
        subIds: linked.filter((c) => c.parentId).map((c) => c.id),
        legacyRootIds: linked.filter((c) => !c.parentId).map((c) => c.id),
      }
    : null;
  setCached(cacheKey, scope ?? false, 60_000);
  return scope;
}

/** معرّفات منتجات العالم النشطة — للبحث في الذاكرة (فهرس «ديما»). null = بلا تضييق. */
export async function worldProductIds(prisma: PrismaService, slug?: string | null): Promise<ReadonlySet<string> | null> {
  const scope = await resolveWorldScope(prisma, slug);
  const match = scope ? worldProductMatch(scope) : null;
  if (!match) return null;
  const cacheKey = `world:product-ids:${slug!.trim()}`;
  const hit = getCached<Set<string>>(cacheKey);
  if (hit) return hit;
  const rows = await prisma.product.findMany({ where: { isActive: true, OR: match }, select: { id: true } });
  const ids = new Set(rows.map((row) => row.id));
  setCached(cacheKey, ids, 60_000);
  return ids;
}

@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly categories: CategoriesService,
    private readonly inventorySync: InventorySyncService,
    private readonly settings: SettingsService,
    private readonly homeFeedCache: HomeFeedCacheService,
    private readonly advisor: AdvisorService,
    private readonly productOffers: ProductOffersService,
  ) {}

  /** قوائم المتجر تتكرر كثيراً أثناء التنقل بين الأقسام — نحفظها 20 ثانية. */
  async list(q: QueryProductsDto, storefront = false) {
    if (!storefront || q.search?.trim()) return this.buildList(q, storefront);
    const key = `products:list:${JSON.stringify(q)}`;
    const hit = getCached<Awaited<ReturnType<ProductsService["buildList"]>>>(key);
    if (hit) return hit;
    const fresh = await this.buildList(q, storefront);
    setCached(key, fresh, 20_000);
    return fresh;
  }

  /** فلاتر القائمة الأساسية (بلا البحث النصي) — تشترك فيها القائمة وعدّادات الفلاتر. */
  private async baseFilters(q: QueryProductsDto, storefront: boolean) {
    // المعرّفات تحدد المجموعة بنفسها: شارات التسويق والعالم لا تُضيّقها
    // (روابط «عرض الكل» تُبقي isBestSeller=1 للنسخ القديمة التي لا تعرف ids).
    const ids = parseIdList(q.ids);
    const curated = ids.length > 0;
    const [brandId, categoryId, subcategoryId, tertiaryCategoryId, worldScope] = await Promise.all([
      resolveBrandId(this.prisma, q.brandId),
      resolveCategoryId(this.prisma, q.categoryId),
      resolveCategoryId(this.prisma, q.subcategoryId),
      resolveCategoryId(this.prisma, q.tertiaryCategoryId),
      curated ? Promise.resolve(null) : resolveWorldScope(this.prisma, q.world || q.worldSlug),
    ]);

    const andFilters: Prisma.ProductWhereInput[] = [
      {
        isActive: storefront ? true : q.status === "all" ? undefined : true,
        id: curated ? { in: ids } : undefined,
        brandId,
        isFeatured: curated ? undefined : q.isFeatured,
        isNew: curated ? undefined : q.isNew,
        isBestSeller: curated ? undefined : q.isBestSeller,
        isPromo: curated ? undefined : q.isPromo,
        discountPercent: q.minDiscount ? { gte: q.minDiscount } : undefined,
        tags: q.tag ? { contains: q.tag } : undefined,
        skinConcerns: q.concernSlug
          ? { some: { concern: { slug: q.concernSlug } } }
          : q.concernId
            ? { some: { concernId: q.concernId } }
            : undefined,
        price:
          q.minPrice !== undefined || q.maxPrice !== undefined
            ? {
                gte: q.minPrice ?? undefined,
                lte: q.maxPrice ?? undefined,
              }
            : undefined,
        rating: q.minRating !== undefined ? { gte: q.minRating } : undefined,
        stock: q.inStock ? { gt: 0 } : undefined,
      },
    ];

    const categoryFilter = this.buildCategoryFilter({
      ...q,
      categoryId,
      subcategoryId,
      tertiaryCategoryId,
    });
    if (categoryFilter) andFilters.push(categoryFilter);

    const skinFilter = skinTypeWhere(q.skinType);
    if (skinFilter) andFilters.push(skinFilter);

    // «عرض الكل» داخل عالم (العطور مثلاً) يبقى في العالم نفسه.
    const worldMatch = worldScope ? worldProductMatch(worldScope) : null;
    if (worldMatch) andFilters.push({ OR: worldMatch });

    const textSearch = Boolean(q.search?.trim());

    // فلاتر ظهور واجهة المتجر — لا تُطبَّق أثناء البحث حتى يظهر المنتج حتى لو بلا صورة أو نفد
    if (storefront && !textSearch) {
      const s = (await this.settings.getAll()) as Record<string, unknown>;
      if (s.hideOutOfStock) {
        andFilters.push({ stock: { gt: 0 } });
      }
      if (s.hideProductsWithoutImages) {
        andFilters.push(hasRealProductImagesWhere());
      }
    }
    return { andFilters, brandId, ids };
  }

  /**
   * عدّادات فلاتر صفحات الأقسام والبراندات (متجر الويب): البراندات وعدد منتجات كلٍّ منها،
   * ومدى السعر — محسوبة بنفس الفلاتر عدا البراند والسعر نفسيهما.
   */
  async facets(q: QueryProductsDto) {
    const key = `products:facets:${JSON.stringify(q)}`;
    const hit = getCached<{ brands: { id: string; name: string; slug: string; count: number }[]; categories: { id: string; name: string; slug: string; count: number }[]; price: { min: number; max: number } | null }>(key);
    if (hit) return hit;
    // عدّاد البراندات بلا فلتر البراند؛ الأقسام ومدى السعر ضمن البراند المختار.
    const [{ andFilters }, scoped] = await Promise.all([
      this.baseFilters({ ...q, brandId: undefined, minPrice: undefined, maxPrice: undefined } as QueryProductsDto, true),
      this.baseFilters({ ...q, minPrice: undefined, maxPrice: undefined } as QueryProductsDto, true),
    ]);
    const where: Prisma.ProductWhereInput = { AND: andFilters };
    const scopedWhere: Prisma.ProductWhereInput = { AND: scoped.andFilters };
    // أقسام البراند: فقط حين لا يوجد فلتر قسم (صفحة البراند).
    const byCategory = !q.categoryId && !q.subcategoryId && !q.tertiaryCategoryId;
    const [groups, agg, cats] = await Promise.all([
      this.prisma.product.groupBy({ by: ["brandId"], where, _count: { _all: true } }),
      this.prisma.product.aggregate({ where: scopedWhere, _min: { price: true }, _max: { price: true } }),
      byCategory ? this.prisma.product.groupBy({ by: ["subcategoryId"], where: scopedWhere, _count: { _all: true } }) : Promise.resolve([]),
    ]);
    const catCounted = cats.filter((g) => g.subcategoryId).sort((a, b) => b._count._all - a._count._all).slice(0, 30);
    const catRows = catCounted.length
      ? await this.prisma.category.findMany({ where: { id: { in: catCounted.map((g) => g.subcategoryId!) }, isActive: true }, select: { id: true, name: true, slug: true } })
      : [];
    const catById = new Map(catRows.map((c) => [c.id, c]));
    const counted = groups.filter((g) => g.brandId).sort((a, b) => b._count._all - a._count._all).slice(0, 80);
    const rows = counted.length
      ? await this.prisma.brand.findMany({ where: { id: { in: counted.map((g) => g.brandId!) } }, select: { id: true, name: true, slug: true } })
      : [];
    const byId = new Map(rows.map((b) => [b.id, b]));
    const result = {
      brands: counted.flatMap((g) => {
        const b = byId.get(g.brandId!);
        return b ? [{ ...b, count: g._count._all }] : [];
      }),
      categories: catCounted.flatMap((g) => {
        const c = catById.get(g.subcategoryId!);
        return c ? [{ ...c, count: g._count._all }] : [];
      }),
      price: agg._min.price != null && agg._max.price != null ? { min: agg._min.price, max: agg._max.price } : null,
    };
    setCached(key, result, 60_000);
    return result;
  }

  private async buildList(q: QueryProductsDto, storefront: boolean) {
    const { andFilters, brandId, ids } = await this.baseFilters(q, storefront);
    // مختارات بعينها: علاقات مصغّرة دائماً، وترتيبها الافتراضي ترتيب المعرّفات
    // («brand» هو افتراضي قائمة التطبيق، فيُعامل كغياب الترتيب هنا).
    const curated = ids.length > 0;
    const keepIdOrder = curated && !q.search?.trim() && (!q.sort || q.sort === "default" || q.sort === "brand");
    const relations = q.lite || curated ? productRelationsLite : productRelationsFull;
    // الترقيم من الصفحة والحد مباشرة (لا من getter الـ DTO) — يصح حتى لو مُرِّر كائن عادي.
    const page = Math.max(1, q.page ?? 1);
    const limit = q.limit ?? 20;
    const skip = (page - 1) * limit;

    let rankedSearchIds: string[] = [];
    if (q.search) {
      const barcodeCandidates = barcodeLookupCandidates(q.search);
      // المحرك الجديد في الذاكرة (أجزاء من الثانية)؛ القديم احتياط ريثما يجهز الفهرس.
      rankedSearchIds = this.advisor.rankedIds(q.search, 400) ?? (await searchStorefrontProductIds(this.prisma, q.search, 200));
      const orFilters: Prisma.ProductWhereInput[] = [];
      if (rankedSearchIds.length) orFilters.push({ id: { in: rankedSearchIds } });
      if (barcodeCandidates.length) {
        orFilters.push(
          { barcode: { in: barcodeCandidates } },
          { sku: { in: barcodeCandidates } },
          { shades: { some: { barcode: { in: barcodeCandidates } } } },
        );
      }
      andFilters.push(orFilters.length ? { OR: orFilters } : { id: { in: ["00000000-0000-0000-0000-000000000000"] } });
    }

    const where: Prisma.ProductWhereInput = { AND: andFilters };

    const orderBy = q.search?.trim()
      ? ({ id: "asc" } as const)
      : this.buildOrderBy(q.sort, storefront, brandId);

    const fetchItems = (w: Prisma.ProductWhereInput, range?: { skip: number; take: number }) =>
      this.prisma.product.findMany({
        where: w,
        ...(range ? { orderBy, skip: range.skip, take: range.take } : {}),
        include: relations,
      });
    let total: number;
    let rawItems: Awaited<ReturnType<typeof fetchItems>>;
    if (keepIdOrder) {
      // حتى 50 منتجاً: نجلبها كلها ونرتّبها بترتيب المعرّفات ثم نقطع الصفحة.
      const rank = new Map(ids.map((id, index) => [id, index]));
      const matching = await fetchItems(where);
      matching.sort((a, b) => (rank.get(a.id) ?? MAX_IDS) - (rank.get(b.id) ?? MAX_IDS));
      total = matching.length;
      rawItems = matching.slice(skip, skip + limit);
    } else if (rankedSearchIds.length) {
      // البحث: نرقّم بترتيب الملاءمة نفسه (كان يُرقَّم بالمعرّف فتضيع أفضل النتائج).
      const matching = await this.prisma.product.findMany({ where, select: { id: true } });
      const allowed = new Set(matching.map((m) => m.id));
      const ranked = new Set(rankedSearchIds);
      const ordered = [
        ...matching.map((m) => m.id).filter((id) => !ranked.has(id)), // مطابقة باركود/SKU مباشرة أولاً
        ...rankedSearchIds.filter((id) => allowed.has(id)),
      ];
      total = ordered.length;
      const pageIds = ordered.slice(skip, skip + limit);
      rankedSearchIds = pageIds;
      rawItems = pageIds.length ? await fetchItems({ id: { in: pageIds } }) : [];
    } else {
      const priority = storefront && !brandId && (!q.sort || q.sort === "default" || q.sort === "brand")
        ? await this.priorityProductsWhere()
        : null;
      if (priority) {
        // البراندات المميزة (الوكالة الحصرية) أولاً في أقسامها، ثم البقية بترتيب البراندات المعتاد.
        const first: Prisma.ProductWhereInput = { AND: [where, priority] };
        const rest: Prisma.ProductWhereInput = { AND: [where, { NOT: priority }] };
        const [pCount, rCount] = await Promise.all([this.prisma.product.count({ where: first }), this.prisma.product.count({ where: rest })]);
        total = pCount + rCount;
        const fromFirst = skip < pCount ? await fetchItems(first, { skip, take: Math.min(limit, pCount - skip) }) : [];
        const need = limit - fromFirst.length;
        const fromRest = need > 0 ? await fetchItems(rest, { skip: Math.max(0, skip - pCount), take: need }) : [];
        rawItems = [...fromFirst, ...fromRest];
      } else {
        [total, rawItems] = await Promise.all([this.prisma.product.count({ where }), fetchItems(where, { skip, take: limit })]);
      }
    }

    const items = rankedSearchIds.length
      ? this.orderProductsByRank(rawItems, rankedSearchIds)
      : rawItems;

    return paginate(
      items.map((p) => withPlaceholderImages(rewriteProductMediaUrls(p))),
      total,
      page,
      limit,
    );
  }

  /** بحث ذكي للمتجر — منتجات مرتبة بالملاءمة، ثنائي اللغة. `world` يحصر النتائج بأقسام عالم واحد. */
  async searchStorefront(query: string, limit = 40, storefront = true, world?: string) {
    const q = query.trim();
    if (q.length < 2) {
      return paginate([], 0, 1, limit);
    }
    // نسخة فعلية من الـ DTO (لا كائن عادي) — فيها `skip` التي ترقّم نتائج الملاءمة.
    return this.list(
      Object.assign(new QueryProductsDto(), {
        page: 1,
        limit: Math.min(Math.max(limit, 1), 60),
        search: q,
        lite: true,
        world: world?.trim() || undefined,
      }),
      storefront,
    );
  }

/**
 * اقتراحات البحث الحية — منتجات مصغّرة + براندات + أقسام + تصحيح مقترح.
 * يعتمد كلياً على الكتالوج (بدون سجل بحث).
 */
async suggest(query: string, lang: "ar" | "en" = "ar") {
    const q = (query || "").trim();
    if (q.length < 2) {
      return { products: [], brands: [], categories: [], corrected: null };
    }

    const rankedIds = await searchStorefrontProductIds(this.prisma, q, 6);

    const products = rankedIds.length
      ? await this.prisma.product.findMany({
          where: { id: { in: rankedIds }, isActive: true },
          select: {
            id: true,
            slug: true,
            name: true,
            nameAr: true,
            nameEn: true,
            price: true,
            discountPercent: true,
            brand: { select: { name: true } },
            images: { take: 1, orderBy: { position: "asc" }, include: { media: true } },
          },
        })
      : [];

    const [brands, categories] = await Promise.all([
      this.suggestBrands(q),
      this.suggestCategories(q),
    ]);

    // تصحيح مقترح: إن لم يطابق الاستعلام شيئاً لكن أقرب اسم منتج قريب جداً — اقترحه.
    let corrected: string | null = null;
    if (!rankedIds.length && q.length >= 3) {
      corrected = await this.nearestCatalogTerm(q);
    }

    return {
      products: this.orderProductsByRank(products, rankedIds).map((p) => ({
        id: p.id,
        slug: p.slug,
        name: lang === "en" ? p.nameEn || p.name : p.nameAr || p.name,
        brandName: p.brand?.name ?? null,
        price: p.price,
        discountPercent: p.discountPercent,
        imageUrl: p.images[0]?.media
          ? rewriteMediaUrl((p.images[0].media as { url?: string }).url ?? null)
          : null,
      })),
      brands,
      categories,
      corrected,
    };
  }

  /** أقرب مصطلح كتالوج لاستعلام بلا نتائج — لتصحيح الأخطاء المطبعية. */
  private async nearestCatalogTerm(q: string): Promise<string | null> {
    const normalized = normalizeSearchText(q);
    if (normalized.length < 3) return null;
    try {
      const rows = await this.prisma.$queryRaw<Array<{ namear: string | null; nameen: string | null }>>`
        SELECT p."nameAr" AS namear, p."nameEn" AS nameen
        FROM "Product" p
        LEFT JOIN "Brand" b ON b.id = p."brandId"
        WHERE p."isActive" = true
          AND (
            word_similarity(${normalized}, regexp_replace(translate(lower(coalesce(p.name,'') || ' ' || coalesce(p."nameAr",'') || ' ' || coalesce(p."nameEn",'')), ${"أإآىةؤئ"}, ${"ااايهوي"}), '[ً-ْٰـ]', '', 'g')) > 0.42
            OR word_similarity(${normalized}, regexp_replace(translate(lower(coalesce(b.name,'')), ${"أإآىةؤئ"}, ${"ااايهوي"}), '[ً-ْٰـ]', '', 'g')) > 0.42
          )
        ORDER BY GREATEST(
            word_similarity(${normalized}, regexp_replace(translate(lower(coalesce(p.name,'') || ' ' || coalesce(p."nameAr",'') || ' ' || coalesce(p."nameEn",'')), ${"أإآىةؤئ"}, ${"ااايهوي"}), '[ً-ْٰـ]', '', 'g')),
            word_similarity(${normalized}, regexp_replace(translate(lower(coalesce(b.name,'')), ${"أإآىةؤئ"}, ${"ااايهوي"}), '[ً-ْٰـ]', '', 'g'))
          ) DESC
        LIMIT 1
      `;
      if (!rows.length) return null;
      const row = rows[0];
      // رجّع أول كلمتين من الاسم الأنسب — اقتراح قصير قابل للنقر.
      const name = (row.nameen || row.namear || "").trim();
      if (!name) return null;
      return name.split(/\s+/).slice(0, 2).join(" ");
    } catch {
      return null;
    }
  }

  private async suggestBrands(q: string) {
    const rows = await this.prisma.brand.findMany({
      where: {
        isActive: true,
        name: { contains: q, mode: "insensitive" },
      },
      select: { id: true, name: true, slug: true },
      take: 4,
      orderBy: { position: "asc" },
    });
    return rows.map((b) => ({
      id: b.id,
      slug: b.slug,
      name: b.name,
    }));
  }

  private async suggestCategories(q: string) {
    const rows = await this.prisma.category.findMany({
      where: {
        isActive: true,
        parentId: null,
        OR: [
          { name: { contains: q, mode: "insensitive" } },
          { nameAr: { contains: q, mode: "insensitive" } },
          { nameEn: { contains: q, mode: "insensitive" } },
        ],
      },
      select: { id: true, name: true, nameAr: true, nameEn: true, slug: true },
      take: 3,
      orderBy: { position: "asc" },
    });
    return rows.map((c) => ({
      id: c.id,
      slug: c.slug,
      name: c.nameAr || c.nameEn || c.name,
    }));
  }

  private orderProductsByRank<T extends { id: string }>(items: T[], rankedIds: string[]): T[] {
    if (!rankedIds.length || items.length < 2) return items;
    const rank = new Map(rankedIds.map((id, index) => [id, index]));
    return [...items].sort((a, b) => (rank.get(a.id) ?? 999_999) - (rank.get(b.id) ?? 999_999));
  }

  /**
   * «يُشترى معه غالباً»: منتجات اشتُريت مع هذا المنتج في نفس الطلبات (غير الملغاة)،
   * مرتبة بعدد الطلبات المشتركة. إن قلّت البيانات نكمل بأكثر منتجات البراند مبيعاً
   * من أقسام أخرى (مكمّلة لا مشابهة — المشابهة لها قسم مستقل في الصفحة).
   */
  async boughtTogether(idOrSlug: string, limit = 8) {
    const take = Math.min(Math.max(limit, 1), 12);
    const cacheKey = `bought-together:${idOrSlug}:${take}`;
    const cached = getCached<{ items: unknown[]; source: string }>(cacheKey);
    if (cached) return cached;

    const product = await this.prisma.product.findFirst({
      where: { OR: [{ id: idOrSlug }, { slug: idOrSlug }], isActive: true },
      select: { id: true, brandId: true, subcategoryId: true, categoryId: true },
    });
    if (!product) throw new NotFoundException("Product not found");

    const pairs = await this.prisma.$queryRaw<{ productId: string; n: bigint }[]>`
      SELECT b."productId", COUNT(DISTINCT b."orderId") AS n
      FROM "OrderItem" a
      JOIN "OrderItem" b ON b."orderId" = a."orderId" AND b."productId" <> a."productId"
      JOIN "Order" o ON o.id = a."orderId"
      WHERE a."productId" = ${product.id} AND o.status <> 'CANCELLED'
      GROUP BY b."productId"
      ORDER BY n DESC
      LIMIT 40`;

    const visible: Prisma.ProductWhereInput = { isActive: true, stock: { gt: 0 } };
    const ranked = pairs.map((p) => p.productId);
    const fromOrders = ranked.length
      ? await this.prisma.product.findMany({
          where: { ...visible, id: { in: ranked } },
          include: productRelationsLite,
        })
      : [];
    fromOrders.sort((x, y) => ranked.indexOf(x.id) - ranked.indexOf(y.id));
    let items = fromOrders.slice(0, take);

    if (items.length < take && product.brandId) {
      const fill = await this.prisma.product.findMany({
        where: {
          ...visible,
          brandId: product.brandId,
          id: { notIn: [product.id, ...items.map((i) => i.id)] },
          ...(product.subcategoryId ? { NOT: { subcategoryId: product.subcategoryId } } : {}),
        },
        orderBy: [{ soldCount: "desc" }, { createdAt: "desc" }],
        take: take - items.length,
        include: productRelationsLite,
      });
      items = [...items, ...fill];
    }

    if (items.length < take && product.categoryId) {
      const fill = await this.prisma.product.findMany({
        where: {
          ...visible,
          categoryId: product.categoryId,
          id: { notIn: [product.id, ...items.map((i) => i.id)] },
          ...(product.subcategoryId ? { NOT: { subcategoryId: product.subcategoryId } } : {}),
        },
        orderBy: [{ soldCount: "desc" }, { createdAt: "desc" }],
        take: take - items.length,
        include: productRelationsLite,
      });
      items = [...items, ...fill];
    }

    const result = {
      source: fromOrders.length ? "orders" : "brand",
      items: items.map((p) => withPlaceholderImages(rewriteProductMediaUrls(p))),
    };
    setCached(cacheKey, result, 10 * 60_000);
    return result;
  }

  /**
   * «اطلبيها مرة ثانية»: ما اشترته الزبونة نفسها (طلبات غير ملغاة)، الأحدث أولاً،
   * بسعره ومخزونه الحاليين — المتوفر فقط.
   */
  async buyAgain(userId: string, limit = 12) {
    const s = (await this.settings.getAll()) as Record<string, unknown>;
    if (s.showBuyAgain === false) return [];
    const take = Math.min(Math.max(limit, 1), 20);
    const rows = await this.prisma.orderItem.findMany({
      where: { order: { userId, status: { notIn: ["CANCELLED", "REFUNDED"] } } },
      select: { productId: true, order: { select: { createdAt: true } } },
      orderBy: { order: { createdAt: "desc" } },
      take: 200,
    });
    const ids: string[] = [];
    for (const r of rows) if (!ids.includes(r.productId)) ids.push(r.productId);
    if (!ids.length) return [];
    const products = await this.prisma.product.findMany({
      where: { id: { in: ids.slice(0, 60) }, isActive: true, stock: { gt: 0 } },
      include: productRelationsLite,
    });
    products.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    return products.slice(0, take).map((p) => withPlaceholderImages(rewriteProductMediaUrls(p)));
  }

  async findOne(idOrSlug: string, storefront = false) {
    const product = await this.prisma.product.findFirst({
      where: {
        OR: [{ id: idOrSlug }, { slug: idOrSlug }],
        ...(storefront ? { isActive: true } : {}),
      },
      include: {
        brand: true,
        category: true,
        subcategory: { select: { id: true, name: true, slug: true, parentId: true } },
        tertiaryCategory: { select: { id: true, name: true, slug: true, parentId: true } },
        subcategories: { select: { id: true, name: true, slug: true, parentId: true } },
        tertiaryCategories: { select: { id: true, name: true, slug: true, parentId: true } },
        images: { orderBy: { position: "asc" }, include: { media: true } },
        shades: { orderBy: { position: "asc" }, include: { image: true } },
        variants: { orderBy: { position: "asc" } },
        reviews: { where: { approved: true }, take: 10, orderBy: { createdAt: "desc" } },
        skinConcerns: { include: { concern: true } },
      },
    });
    if (!product) throw new NotFoundException("Product not found");
    // عرض لوحة التحكم الساري: شارته ووقت انتهائه (عدّاد في التطبيق والمتجر).
    const activeOffer = await this.productOffers.activeOfferFor(product.offerId).catch(() => null);
    return withPlaceholderImages(rewriteProductMediaUrls({ ...this.formatProduct(product), activeOffer }));
  }

  private formatProduct(product: any) {
    let skinType: string[] = [];
    let tags: string[] = [];
    try {
      skinType = JSON.parse(product.skinType || "[]");
    } catch {
      skinType = [];
    }
    try {
      tags = JSON.parse(product.tags || "[]");
    } catch {
      tags = [];
    }
    return {
      ...product,
      skinType,
      tags,
      images: this.filterDuplicateImages(product.images),
      concernIds: product.skinConcerns?.map((sc: any) => sc.concernId) ?? [],
      skinConcerns: product.skinConcerns?.map((sc: any) => sc.concern) ?? [],
      subcategoryIds:
        product.subcategories?.map((s: any) => s.id) ??
        (product.subcategoryId ? [product.subcategoryId] : []),
      tertiaryCategoryIds:
        product.tertiaryCategories?.map((t: any) => t.id) ??
        (product.tertiaryCategoryId ? [product.tertiaryCategoryId] : []),
    };
  }

  async create(dto: CreateProductDto) {
    // «عدد محلي»: السعر والخصم من الكاشير، والعدد كما أدخله المدير (للمنتج ولكل تدرج).
    const manualStock = dto.manualStock === true;
    dto = await this.applySyncedPricing(dto, manualStock);
    dto = this.applyShadeAggregates(dto);
    const names = resolveProductNames(dto);
    const descriptions = resolveProductDescriptions(dto);
    const subcategoryIds = await this.categories.validateSubcategoriesForCategory(
      this.mergeCategoryIds(dto.subcategoryIds, dto.subcategoryId),
      dto.categoryId,
    );
    const tertiaryCategoryIds = await this.categories.validateTertiariesForProduct(
      this.mergeCategoryIds(dto.tertiaryCategoryIds, dto.tertiaryCategoryId),
      subcategoryIds,
      dto.categoryId,
    );
    // الحقلان المفردان يبقيان للتوافق (أول عنصر من كل قائمة)
    const subcategoryId = subcategoryIds[0] ?? null;
    const tertiaryCategoryId = tertiaryCategoryIds[0] ?? null;
    const imageIds = await this.dedupeImageIds(dto.imageIds);
    const position = await this.nextProductPosition(dto.brandId);

    try {
      const product = await this.prisma.product.create({
        data: {
          sku: dto.sku,
          barcode: dto.barcode?.trim() || undefined,
          name: names.name,
          nameAr: names.nameAr,
          nameEn: names.nameEn,
          slug: dto.slug,
          description: descriptions.description,
          descriptionAr: descriptions.descriptionAr,
          descriptionEn: descriptions.descriptionEn,
          ingredients: dto.ingredients ?? "",
          howToUse: dto.howToUse ?? "",
          price: dto.price,
          originalPrice: dto.originalPrice ?? dto.price,
          discountPercent: dto.discountPercent ?? 0,
          stock: dto.stock ?? 0,
          manualStock,
          rating: dto.rating ?? 0,
          pointsEarned: dto.pointsEarned ?? pointsForAmount(dto.price),
          isNew: dto.isNew ?? false,
          isBestSeller: dto.isBestSeller ?? false,
          isFeatured: dto.isFeatured ?? false,
          isPromo: dto.isPromo ?? false,
          isBogo: dto.isBogo ?? false,
          isActive: dto.isActive ?? true,
          position,
          brandId: dto.brandId,
          categoryId: dto.categoryId || null,
          subcategoryId,
          tertiaryCategoryId,
          subcategories: subcategoryIds.length
            ? { connect: subcategoryIds.map((cid) => ({ id: cid })) }
            : undefined,
          tertiaryCategories: tertiaryCategoryIds.length
            ? { connect: tertiaryCategoryIds.map((cid) => ({ id: cid })) }
            : undefined,
          tags: JSON.stringify(dto.tags ?? []),
          skinType: JSON.stringify(dto.skinType ?? []),
          images: imageIds.length
            ? {
                create: imageIds.map((mediaId, i) => ({
                  mediaId,
                  position: i,
                  isPrimary: i === 0,
                })),
              }
            : undefined,
          shades: dto.shades?.length
            ? { create: this.shadeCreateData(dto.shades) }
            : undefined,
          variants: dto.variants?.length
            ? { create: dto.variants.map((v, i) => ({ ...v, position: v.position ?? i })) }
            : undefined,
        },
        include: {
          images: { include: { media: true } },
          brand: true,
          category: true,
          subcategory: true,
          shades: true,
          variants: true,
          skinConcerns: { include: { concern: true } },
        },
      });
      if (dto.concernIds?.length) {
        await this.syncSkinConcerns(product.id, dto.concernIds);
      }
      if (manualStock) LowStockPolicy.invalidate();
      // أسعار الـ POS كُتبت للتو — نعيد عرض لوحة التحكم الساري عليه (إن وُجد).
      await this.productOffers.reconcile([product.id]).catch(() => undefined);
      await this.homeFeedCache.invalidateAll();
      this.advisor.markDirty();
      return this.findOne(product.id);
    } catch (error) {
      throw this.mapProductWriteError(error);
    }
  }

  async update(id: string, dto: UpdateProductDto) {
    // حالة التشغيل لكل تدرج تُحفظ عبر إعادة الإنشاء (الواجهات التي لا ترسل isActive).
    if (dto.shades) {
      const prev = await this.prisma.productShade.findMany({
        where: { productId: id },
        select: { name: true, barcode: true, isActive: true },
      });
      const state = shadeStateMap(prev);
      dto = {
        ...dto,
        shades: dto.shades.map((s) => ({ ...s, isActive: s.isActive ?? previousShadeActive(state, s) ?? true })),
      };
    }
    const current = await this.prisma.product.findUnique({ where: { id }, select: { manualStock: true } });
    const manualStock = dto.manualStock ?? current?.manualStock ?? false;
    dto = await this.applySyncedPricing(dto, manualStock);
    dto = this.applyShadeAggregates(dto);
    await this.ensureExists(id);
    const existing = await this.prisma.product.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Product not found");

    const hasNamePatch =
      dto.name !== undefined || dto.nameAr !== undefined || dto.nameEn !== undefined;
    const hasDescPatch =
      dto.description !== undefined ||
      dto.descriptionAr !== undefined ||
      dto.descriptionEn !== undefined;
    const names = hasNamePatch ? resolveProductNames(dto) : null;
    const descriptions = hasDescPatch ? resolveProductDescriptions(dto) : null;
    const categoryId = dto.categoryId ?? existing.categoryId;
    const touchesCategories =
      dto.categoryId !== undefined ||
      dto.subcategoryId !== undefined ||
      dto.tertiaryCategoryId !== undefined ||
      dto.subcategoryIds !== undefined ||
      dto.tertiaryCategoryIds !== undefined;

    let subcategoryId: string | null | undefined;
    let tertiaryCategoryId: string | null | undefined;
    let subcategoryIds: string[] | undefined;
    let tertiaryCategoryIds: string[] | undefined;
    if (touchesCategories) {
      subcategoryIds = await this.categories.validateSubcategoriesForCategory(
        this.mergeCategoryIds(dto.subcategoryIds, dto.subcategoryId),
        categoryId,
      );
      tertiaryCategoryIds = await this.categories.validateTertiariesForProduct(
        this.mergeCategoryIds(dto.tertiaryCategoryIds, dto.tertiaryCategoryId),
        subcategoryIds,
        categoryId,
      );
      subcategoryId = subcategoryIds[0] ?? null;
      tertiaryCategoryId = tertiaryCategoryIds[0] ?? null;
    }
    if (dto.imageIds) {
      await this.prisma.productImage.deleteMany({ where: { productId: id } });
    }
    if (dto.shades) {
      await this.prisma.productShade.deleteMany({ where: { productId: id } });
    }
    if (dto.variants) {
      await this.prisma.productVariant.deleteMany({ where: { productId: id } });
    }
    const imageIds = dto.imageIds ? await this.dedupeImageIds(dto.imageIds) : undefined;
    const nextPosition =
      dto.brandId && dto.brandId !== existing.brandId
        ? await this.nextProductPosition(dto.brandId)
        : undefined;
    try {
      await this.prisma.product.update({
        where: { id },
        data: {
          sku: dto.sku,
          barcode: dto.barcode !== undefined ? dto.barcode?.trim() || null : undefined,
          name: names?.name,
          nameAr: names ? names.nameAr : undefined,
          nameEn: names ? names.nameEn : undefined,
          slug: dto.slug,
          description: descriptions?.description,
          descriptionAr: descriptions ? descriptions.descriptionAr : undefined,
          descriptionEn: descriptions ? descriptions.descriptionEn : undefined,
          ingredients: dto.ingredients,
          howToUse: dto.howToUse,
          price: dto.price,
          originalPrice: dto.originalPrice,
          discountPercent: dto.discountPercent,
          stock: dto.stock,
          manualStock: dto.manualStock,
          rating: dto.rating,
          pointsEarned: dto.pointsEarned,
          isNew: dto.isNew,
          isBestSeller: dto.isBestSeller,
          isFeatured: dto.isFeatured,
          isPromo: dto.isPromo,
          isBogo: dto.isBogo,
          isActive: dto.isActive,
          position: nextPosition,
          brandId: dto.brandId,
          categoryId: dto.categoryId,
          subcategoryId: subcategoryId !== undefined ? subcategoryId : undefined,
          tertiaryCategoryId: tertiaryCategoryId !== undefined ? tertiaryCategoryId : undefined,
          subcategories: subcategoryIds
            ? { set: subcategoryIds.map((cid) => ({ id: cid })) }
            : undefined,
          tertiaryCategories: tertiaryCategoryIds
            ? { set: tertiaryCategoryIds.map((cid) => ({ id: cid })) }
            : undefined,
          tags: dto.tags ? JSON.stringify(dto.tags) : undefined,
          skinType: dto.skinType ? JSON.stringify(dto.skinType) : undefined,
          images: imageIds?.length
            ? {
                create: imageIds.map((mediaId, i) => ({
                  mediaId,
                  position: i,
                  isPrimary: i === 0,
                })),
              }
            : undefined,
          shades: dto.shades?.length
            ? { create: this.shadeCreateData(dto.shades) }
            : undefined,
          variants: dto.variants?.length
            ? { create: dto.variants.map((v, i) => ({ ...v, position: v.position ?? i })) }
            : undefined,
        },
      });
    } catch (error) {
      throw this.mapProductWriteError(error);
    }
    if (dto.concernIds) {
      await this.syncSkinConcerns(id, dto.concernIds);
    }
    if (dto.manualStock !== undefined && dto.manualStock !== existing.manualStock) LowStockPolicy.invalidate();
    await this.productOffers.reconcile([id]).catch(() => undefined);
    await this.homeFeedCache.invalidateAll();
    this.advisor.markDirty();
    return this.findOne(id);
  }

  private async syncSkinConcerns(productId: string, concernIds: string[]) {
    await this.prisma.productSkinConcern.deleteMany({ where: { productId } });
    if (!concernIds.length) return;
    await this.prisma.productSkinConcern.createMany({
      data: concernIds.map((concernId) => ({ productId, concernId })),
      skipDuplicates: true,
    });
  }

  /// فحص وجود منتج بنفس الباركود (المنتج نفسه أو أحد درجاته).
  /** منتجات نشطة بدون صور حقيقية (تظهر بالصورة الافتراضية فقط في التطبيق). */
  private activeWithoutImagesWhere(): Prisma.ProductWhereInput {
    return activeWithoutRealImagesWhere();
  }

  async countActiveWithoutImages() {
    const count = await this.prisma.product.count({ where: this.activeWithoutImagesWhere() });
    return { count };
  }

  /** أصناف POS: منتج بلا تدرجات + باركود، أو كل تدرج بباركود يُحسب وحدة مستقلة. */
  async countPosStats() {
    const [row] = await this.prisma.$queryRaw<
      [{ total_products: bigint; pos_units: bigint; pos_shade_units: bigint; pos_single_units: bigint }]
    >`
      SELECT
        (SELECT COUNT(*)::bigint FROM "Product") AS total_products,
        (
          (SELECT COUNT(*)::bigint FROM "ProductShade"
           WHERE barcode IS NOT NULL AND BTRIM(barcode) <> '')
          +
          (SELECT COUNT(*)::bigint FROM "Product" p
           WHERE NOT EXISTS (SELECT 1 FROM "ProductShade" s WHERE s."productId" = p.id)
             AND p.barcode IS NOT NULL AND BTRIM(p.barcode) <> '')
        ) AS pos_units,
        (SELECT COUNT(*)::bigint FROM "ProductShade"
         WHERE barcode IS NOT NULL AND BTRIM(barcode) <> '') AS pos_shade_units,
        (SELECT COUNT(*)::bigint FROM "Product" p
         WHERE NOT EXISTS (SELECT 1 FROM "ProductShade" s WHERE s."productId" = p.id)
           AND p.barcode IS NOT NULL AND BTRIM(p.barcode) <> '') AS pos_single_units
    `;

    return {
      totalProducts: Number(row?.total_products ?? 0),
      posUnits: Number(row?.pos_units ?? 0),
      posShadeUnits: Number(row?.pos_shade_units ?? 0),
      posSingleUnits: Number(row?.pos_single_units ?? 0),
    };
  }

  async hideActiveWithoutImages() {
    const result = await this.prisma.product.updateMany({
      where: this.activeWithoutImagesWhere(),
      data: { isActive: false },
    });
    await this.homeFeedCache.invalidateAll();
    return { hidden: result.count };
  }

  /** إزالة الصور المكررة من كل المنتجات (نفس mediaId، hash، مسار، رابط، أو اسم ملف). */
  async dedupeAllProductImages() {
    const products = await this.prisma.product.findMany({ select: { id: true, name: true, sku: true } });
    let removed = 0;
    let productsAffected = 0;
    const samples: { productId: string; name: string; sku: string | null; removed: number }[] = [];

    for (const product of products) {
      const n = await this.dedupeProductImages(product.id);
      if (n > 0) {
        removed += n;
        productsAffected += 1;
        if (samples.length < 20) {
          samples.push({ productId: product.id, name: product.name, sku: product.sku, removed: n });
        }
      }
    }

    if (removed > 0) await this.homeFeedCache.invalidateAll();
    return { removed, productsAffected, samples };
  }

  async lookupByBarcode(raw: string, storefront = false) {
    const hit = await this.resolveBarcodeHit(raw, { storefrontOnly: storefront });
    if (!hit) throw new NotFoundException("Product not found");
    return hit;
  }

  async checkBarcode(barcode?: string) {
    const hit = await this.resolveBarcodeHit(barcode ?? "");
    if (!hit) return { exists: false, product: null, matchedShadeName: null };
    return {
      exists: true,
      product: hit.product,
      matchedShadeName: hit.matchedShade?.name ?? null,
    };
  }

  private async resolveBarcodeHit(
    raw: string,
    opts: { storefrontOnly?: boolean } = {},
  ) {
    const candidates = barcodeLookupCandidates(raw);
    if (!candidates.length) return null;

    const productWhere: Prisma.ProductWhereInput = opts.storefrontOnly
      ? { isActive: true }
      : {};

    const productSelect = {
      id: true,
      slug: true,
      name: true,
      nameAr: true,
      nameEn: true,
      descriptionAr: true,
      descriptionEn: true,
      sku: true,
      barcode: true,
      isActive: true,
      price: true,
      stock: true,
      brandId: true,
      categoryId: true,
      subcategoryId: true,
      tertiaryCategoryId: true,
      brand: { select: { id: true, name: true } },
      category: { select: { id: true, name: true, nameAr: true } },
      _count: { select: { images: true, shades: true } },
    } as const;

    const products = await this.prisma.product.findMany({
      where: { barcode: { in: candidates }, ...productWhere },
      select: productSelect,
    });
    const productByBarcode = new Map(
      products.flatMap((product) =>
        product.barcode ? [[product.barcode, product] as const] : [],
      ),
    );
    for (const code of candidates) {
      const product = productByBarcode.get(code);
      if (product) {
        return { barcode: code, product, matchedShade: null };
      }
    }

    const shades = await this.prisma.productShade.findMany({
      where: {
        barcode: { in: candidates },
        product: productWhere,
        ...(opts.storefrontOnly ? { isActive: true } : {}),
      },
      select: {
        id: true,
        name: true,
        barcode: true,
        isActive: true,
        product: { select: productSelect },
      },
    });
    const shadeByBarcode = new Map(
      shades.flatMap((shade) =>
        shade.barcode ? [[shade.barcode, shade] as const] : [],
      ),
    );
    for (const code of candidates) {
      const shade = shadeByBarcode.get(code);
      if (shade?.product) {
        return {
          barcode: code,
          product: shade.product,
          matchedShade: { id: shade.id, name: shade.name, isActive: shade.isActive },
        };
      }
    }

    return null;
  }

  async remove(id: string) {
    await this.ensureExists(id);
    await this.prisma.product.delete({ where: { id } });
    await this.homeFeedCache.invalidateAll();
    this.advisor.markDirty();
    return { success: true };
  }

  /** حفظ ترتيب منتجات براند واحد في التطبيق. */
  async reorder(brandId: string, orderedIds: string[]) {
    const brand = brandId?.trim();
    if (!brand) throw new BadRequestException("brandId required");

    const ids = [...new Set((orderedIds ?? []).map((id) => String(id || "").trim()).filter(Boolean))];
    if (!ids.length) throw new BadRequestException("ids required");

    const rows = await this.prisma.product.findMany({
      where: { brandId: brand },
      orderBy: [{ position: "asc" }, { createdAt: "asc" }, { id: "asc" }],
      select: { id: true },
    });
    const allIds = rows.map((p) => p.id);
    const known = new Set(allIds);
    for (const id of ids) {
      if (!known.has(id)) throw new BadRequestException(`Unknown product for brand: ${id}`);
    }

    let merged = ids;
    if (ids.length !== allIds.length) {
      const subset = new Set(ids);
      let cursor = 0;
      merged = allIds.map((id) => (subset.has(id) ? ids[cursor++]! : id));
    }

    await this.prisma.$transaction(
      merged.map((id, position) => this.prisma.product.update({ where: { id }, data: { position } })),
    );
    await this.homeFeedCache.invalidateAll();
    return { success: true, count: merged.length };
  }

  private async ensureExists(id: string) {
    const exists = await this.prisma.product.findUnique({ where: { id } });
    if (!exists) throw new NotFoundException("Product not found");
  }

  private async nextProductPosition(brandId: string) {
    const row = await this.prisma.product.aggregate({
      where: { brandId },
      _max: { position: true },
    });
    return (row._max.position ?? -1) + 1;
  }

  private async dedupeImageIds(imageIds?: string[]) {
    const trimmed: string[] = [];
    const seenIds = new Set<string>();
    for (const id of imageIds ?? []) {
      const mediaId = id?.trim();
      if (!mediaId || seenIds.has(mediaId)) continue;
      seenIds.add(mediaId);
      trimmed.push(mediaId);
    }
    if (!trimmed.length) return [];

    const media = await this.prisma.media.findMany({
      where: { id: { in: trimmed } },
      select: {
        id: true,
        hash: true,
        filename: true,
        storagePath: true,
        publicUrlBase: true,
        originalName: true,
        width: true,
        height: true,
        bytes: true,
      },
    });
    const mediaById = new Map(media.map((m) => [m.id, m]));
    const seenKeys = new Set<string>();
    const unique: string[] = [];
    for (const mediaId of trimmed) {
      const row = mediaById.get(mediaId);
      if (!row) continue;
      const keys = dedupeKeysForMedia(row as MediaForDedupe);
      if (keys.some((k) => seenKeys.has(k))) continue;
      for (const k of keys) seenKeys.add(k);
      unique.push(mediaId);
    }
    return unique;
  }

  private async dedupeProductImages(productId: string) {
    const images = await this.prisma.productImage.findMany({
      where: { productId },
      orderBy: { position: "asc" },
      include: {
        media: {
          select: {
            id: true,
            hash: true,
            filename: true,
            storagePath: true,
            publicUrlBase: true,
            originalName: true,
            width: true,
            height: true,
            bytes: true,
          },
        },
      },
    });
    if (images.length <= 1) return 0;

    const { keep, removeIds } = partitionDuplicateProductImages(
      images.map((img) => ({
        id: img.id,
        mediaId: img.mediaId,
        media: img.media as MediaForDedupe,
      })),
    );

    if (!removeIds.length) return 0;

    await this.prisma.$transaction(async (tx) => {
      await tx.productImage.deleteMany({ where: { id: { in: removeIds } } });
      for (let i = 0; i < keep.length; i++) {
        await tx.productImage.update({
          where: { id: keep[i].id },
          data: { position: i, isPrimary: i === 0 },
        });
      }
    });

    return removeIds.length;
  }

  private filterDuplicateImages(images: any[] | undefined) {
    const seen = new Set<string>();
    const out: any[] = [];
    for (const img of images ?? []) {
      const media = img?.media;
      if (!media?.id) {
        out.push(img);
        continue;
      }
      const keys = dedupeKeysForMedia(media as MediaForDedupe);
      if (keys.some((k) => seen.has(k))) continue;
      for (const k of keys) seen.add(k);
      out.push(img);
    }
    return out;
  }

  private mapProductWriteError(error: unknown) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") {
        const target = Array.isArray(error.meta?.target)
          ? error.meta.target.join(",")
          : String(error.meta?.target ?? "");
        if (target.includes("sku")) {
          return new ConflictException("رمز SKU مستخدم مسبقاً");
        }
        if (target.includes("slug")) {
          return new ConflictException("الرابط الدائم (slug) مستخدم مسبقاً");
        }
        if (target.includes("barcode")) {
          return new ConflictException("الباركود مستخدم في منتج آخر");
        }
        return new ConflictException("قيمة مكررة — تحقق من الصور أو الباركود");
      }
    }
    return error;
  }

  private collectBarcodes(dto: { barcode?: string; shades?: CreateProductDto["shades"] }): string[] {
    const codes = new Set<string>();
    if (dto.barcode?.trim()) codes.add(dto.barcode.trim());
    for (const shade of dto.shades ?? []) {
      if (shade.barcode?.trim()) codes.add(shade.barcode.trim());
    }
    return [...codes];
  }

  private shadeCreateData(shades: CreateProductDto["shades"]) {
    return sortShadesByNumber(shades ?? []).map((s, i) => ({
      isActive: s.isActive ?? true,
      name: s.name,
      colorHex: s.colorHex,
      colorHexEnd: s.colorHexEnd,
      barcode: s.barcode?.trim() || undefined,
      imageId: s.imageId,
      price: s.price ?? null,
      originalPrice: s.originalPrice ?? 0,
      discountPercent: s.discountPercent ?? 0,
      stock: s.stock ?? 0,
      position: s.position ?? i,
    }));
  }

  private applyShadeAggregates<T extends { shades?: CreateProductDto["shades"]; stock?: number; price?: number; originalPrice?: number; discountPercent?: number; isPromo?: boolean }>(dto: T): T {
    if (!dto.shades?.length) return dto;

    // التدرج الموقوف لا يُحسب في مخزون المنتج ولا سعره (التدرج الصريح فقط — الفارغ يعتبر شغالاً).
    const live = dto.shades.filter((shade) => shade.isActive !== false);
    const totalStock = live.reduce((sum, shade) => sum + (shade.stock ?? 0), 0);
    const inStock = live.filter((shade) => (shade.stock ?? 0) > 0);
    const pool = inStock.length ? inStock : live.length ? live : dto.shades;
    const lead = [...pool].sort((a, b) => {
      const disc = (b.discountPercent ?? 0) - (a.discountPercent ?? 0);
      if (disc !== 0) return disc;
      return (a.price ?? Number.MAX_SAFE_INTEGER) - (b.price ?? Number.MAX_SAFE_INTEGER);
    })[0];
    if (!lead) return dto;

    const maxDiscount = Math.max(0, ...(live.length ? live : dto.shades).map((s) => s.discountPercent ?? 0));

    return {
      ...dto,
      stock: totalStock,
      price: lead.price ?? dto.price,
      originalPrice: lead.originalPrice ?? dto.originalPrice ?? dto.price,
      discountPercent: maxDiscount,
      isPromo: maxDiscount > 0,
    };
  }

  private async applySyncedPricing<T extends { barcode?: string; shades?: CreateProductDto["shades"]; price?: number; originalPrice?: number; discountPercent?: number; stock?: number; isPromo?: boolean }>(dto: T, keepStock = false): Promise<T> {
    const shadeCodes = (dto.shades ?? [])
      .map((shade) => shade.barcode?.trim())
      .filter((code): code is string => !!code);
    const allCodes = [
      ...new Set([...(dto.barcode?.trim() ? [dto.barcode.trim()] : []), ...shadeCodes]),
    ];
    if (!allCodes.length) return dto;

    const snapshots = await this.inventorySync.getSnapshotsMapForBarcodes(allCodes);
    if (!snapshots.size) return dto;

    let next = { ...dto };

    if (dto.shades?.length) {
      next.shades = dto.shades.map((shade) => {
        if (!shade.barcode?.trim()) return shade;
        const snap = resolveBarcodeMapKey(snapshots, shade.barcode);
        if (!snap) return shade;
        const pricing = this.inventorySync.pricingFromSnapshot(snap);
        return {
          ...shade,
          price: pricing.price,
          originalPrice: pricing.originalPrice,
          discountPercent: pricing.discountPercent,
          stock: keepStock ? shade.stock : pricing.stock,
        };
      });
    }

    if (dto.barcode?.trim()) {
      const snap = resolveBarcodeMapKey(snapshots, dto.barcode);
      if (snap) {
        const pricing = this.inventorySync.pricingFromSnapshot(snap);
        next = {
          ...next,
          price: pricing.price,
          originalPrice: pricing.originalPrice,
          discountPercent: pricing.discountPercent,
          stock: keepStock ? next.stock : pricing.stock,
          isPromo: pricing.isPromo,
        };
      }
    }

    return next;
  }

  /// دمج القائمة الجديدة مع الحقل المفرد القديم (توافق مع الواجهات القديمة).
  private mergeCategoryIds(ids?: string[] | null, single?: string | null): string[] {
    const merged = [...(ids ?? [])];
    if (single && !merged.includes(single)) merged.unshift(single);
    return merged.filter(Boolean);
  }

  private buildCategoryFilter(q: {
    categoryId?: string;
    subcategoryId?: string;
    tertiaryCategoryId?: string;
  }): Prisma.ProductWhereInput | null {
    if (q.tertiaryCategoryId) {
      return {
        OR: [
          { tertiaryCategoryId: q.tertiaryCategoryId },
          { tertiaryCategories: { some: { id: q.tertiaryCategoryId } } },
        ],
      };
    }
    if (q.subcategoryId) {
      return {
        OR: [
          { subcategoryId: q.subcategoryId },
          { subcategories: { some: { id: q.subcategoryId } } },
          { tertiaryCategory: { parentId: q.subcategoryId } },
          { tertiaryCategories: { some: { parentId: q.subcategoryId } } },
        ],
      };
    }
    if (q.categoryId) {
      return {
        OR: [
          { categoryId: q.categoryId },
          { subcategory: { parentId: q.categoryId } },
          { subcategories: { some: { parentId: q.categoryId } } },
          { tertiaryCategory: { parent: { parentId: q.categoryId } } },
          { tertiaryCategories: { some: { parent: { parentId: q.categoryId } } } },
        ],
      };
    }
    return null;
  }

  /**
   * «براندات في المقدمة» من الإعدادات: منتجات هذه البراندات داخل الأقسام الرئيسية المختارة
   * تتصدّر القوائم (مثلاً كريجي وريبيلا في المكياج) دون أن تمسّ ترتيب العطور أو بقية الأقسام.
   */
  private async priorityProductsWhere(): Promise<Prisma.ProductWhereInput | null> {
    const s = (await this.settings.getAll()) as Record<string, unknown>;
    const brandIds = Array.isArray(s.priorityBrandIds) ? (s.priorityBrandIds as unknown[]).filter((v): v is string => typeof v === "string") : [];
    const rootIds = Array.isArray(s.priorityCategoryIds) ? (s.priorityCategoryIds as unknown[]).filter((v): v is string => typeof v === "string") : [];
    if (!brandIds.length || !rootIds.length) return null;
    return { brandId: { in: brandIds }, categoryId: { in: rootIds } };
  }

  private buildOrderBy(
    sort?: string,
    storefront = false,
    brandId?: string | null,
  ): Prisma.ProductOrderByWithRelationInput | Prisma.ProductOrderByWithRelationInput[] {
    const catalogOrder = brandId ? PRODUCT_ORDER_WITHIN_BRAND : PRODUCT_ORDER_BY_BRAND;

    switch (sort) {
      case "price_asc":
        return { price: "asc" };
      case "price_desc":
        return { price: "desc" };
      case "rating":
        return [{ rating: "desc" }, { reviewCount: "desc" }, { soldCount: "desc" }, { id: "asc" }];
      case "popular":
        return { soldCount: "desc" };
      case "discount":
        // الأكبر خصماً أولاً، وعند التساوي الأكثر مبيعاً (ثم ثابت حتى لا تتكرر المنتجات بين الصفحات).
        return [{ discountPercent: "desc" }, { soldCount: "desc" }, { createdAt: "desc" }, { id: "asc" }];
      case "oldest":
        return { createdAt: "asc" };
      case "latest":
        return { createdAt: "desc" };
      case "brand":
        return catalogOrder;
      default:
        return storefront ? catalogOrder : { createdAt: "desc" };
    }
  }
}

/** مفتاح مطابقة التدرج عبر إعادة الإنشاء: الباركود أولاً ثم الاسم. */
function shadeKeys(s: { name?: string | null; barcode?: string | null }): string[] {
  const keys: string[] = [];
  const code = s.barcode?.trim();
  if (code) keys.push(`b:${code}`);
  const name = s.name?.trim().toLowerCase();
  if (name) keys.push(`n:${name}`);
  return keys;
}

function shadeStateMap(rows: Array<{ name: string; barcode: string | null; isActive: boolean }>) {
  const map = new Map<string, boolean>();
  for (const row of rows) for (const key of shadeKeys(row)) if (!map.has(key)) map.set(key, row.isActive);
  return map;
}

function previousShadeActive(
  previous: Map<string, boolean> | undefined,
  shade: { name?: string | null; barcode?: string | null },
): boolean | undefined {
  if (!previous) return undefined;
  for (const key of shadeKeys(shade)) {
    const hit = previous.get(key);
    if (hit !== undefined) return hit;
  }
  return undefined;
}
