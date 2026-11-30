import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { barcodeLookupCandidates, normalizeBarcode } from "../../common/barcode.util";
import { HomeFeedCacheService } from "../../common/home-feed-cache.service";
import { mediaRecordToUrl } from "../../common/media-url.util";
import { PrismaService } from "../../common/prisma.service";
import {
  CompiledRule,
  OFFER_DISCOUNT_TYPES,
  OfferRule,
  compileRule,
  offerPrice,
  percentOff,
  pickBest,
  ruleMatches,
} from "./product-offers.pricing";

/** كل كم يُراجَع بدء العروض وانتهاؤها (وأي سعر غيّره شيء آخر أثناء العرض). */
const RECONCILE_EVERY_MS = 2 * 60_000;
/** حدود IN في الاستعلامات (Postgres يقبل 32767 متغيراً). */
const CHUNK = 5000;

export type ProductOfferInput = {
  name?: string;
  label?: string | null;
  notes?: string;
  discountType?: string;
  discountValue?: number;
  /** قديم: يعني discountType=PERCENT. */
  discountPercent?: number;
  maxDiscount?: number | null;
  roundTo?: number;
  priority?: number;
  minBasePrice?: number;
  startsAt?: string | Date;
  endsAt?: string | Date;
  isActive?: boolean;
  allProducts?: boolean;
  brandIds?: string[];
  categoryIds?: string[];
  productIds?: string[];
  barcodes?: string[];
  excludeProductIds?: string[];
  excludeBrandIds?: string[];
};

type ShadePrice = { id: string; price: number | null; originalPrice: number; discountPercent: number };

type Target = {
  id: string;
  brandId: string;
  barcode: string | null;
  sku: string;
  categoryId: string | null;
  subcategoryId: string | null;
  tertiaryCategoryId: string | null;
  subcategories: { id: string }[];
  tertiaryCategories: { id: string }[];
  price: number;
  originalPrice: number;
  discountPercent: number;
  isPromo: boolean;
  offerId: string | null;
  shades: (ShadePrice & { barcode: string | null })[];
};

type Prev = {
  prevPrice: number;
  prevOriginalPrice: number;
  prevDiscountPercent: number;
  prevIsPromo: boolean;
  prevShades: ShadePrice[];
};

type Snapshot = { barcode: string; productNum: string | null; price: number; originalPrice: number; discountPercent: number };

type LiveRule = CompiledRule & { name: string; label: string | null; endsAt: Date };

const TARGET_SELECT = {
  id: true,
  brandId: true,
  barcode: true,
  sku: true,
  categoryId: true,
  subcategoryId: true,
  tertiaryCategoryId: true,
  subcategories: { select: { id: true } },
  tertiaryCategories: { select: { id: true } },
  price: true,
  originalPrice: true,
  discountPercent: true,
  isPromo: true,
  offerId: true,
  shades: { select: { id: true, barcode: true, price: true, originalPrice: true, discountPercent: true } },
} as const;

const chunks = <T>(arr: T[], size = CHUNK) => {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
};

const uniq = (list?: string[] | null) => [...new Set((list ?? []).map((s) => String(s).trim()).filter(Boolean))];

/**
 * عروض الخصم من لوحة التحكم — للتطبيق والمتجر فقط (لا تُرسل للكاشير).
 * النطاق: كل المتجر أو براندات أو أقسام (بكل ما تحتها) أو منتجات أو باركودات، ناقص المستثنى.
 * الخصم: نسبة أو مبلغ من السعر الأصلي، أو سعر نهائي ثابت — على المنتج وعلى كل تدرج له سعر.
 * الـ POS يكتب السعر في كل رفع، فالعرض يُعاد تطبيقه بعد كل رفع وكل دقيقتين،
 * ويرجع السعر (من لقطة الـ POS أو المحفوظ قبل العرض) حين ينتهي أو يُوقف.
 */
@Injectable()
export class ProductOffersService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ProductOffersService.name);
  private timer?: NodeJS.Timeout;
  private running: Promise<unknown> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly homeFeedCache: HomeFeedCacheService,
  ) {}

  onModuleInit() {
    const run = () =>
      this.reconcile().catch((e) => this.logger.warn(`reconcile: ${e instanceof Error ? e.message : e}`));
    setTimeout(run, 15_000).unref?.();
    this.timer = setInterval(run, RECONCILE_EVERY_MS);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  // ---------- لوحة التحكم ----------

  async list() {
    const [offers, index, appliedRows] = await Promise.all([
      this.prisma.productOffer.findMany({ orderBy: [{ startsAt: "desc" }, { createdAt: "desc" }] }),
      this.loadIndex(),
      this.prisma.product.groupBy({ by: ["offerId"], where: { offerId: { not: null } }, _count: { _all: true } }),
    ]);
    const applied = new Map(appliedRows.map((r) => [r.offerId, r._count._all]));
    const children = await this.categoryChildren();
    const now = new Date();
    return offers.map((o) => {
      const rule = compileRule(this.ruleOf(o), children);
      let matched = 0;
      let active = 0;
      for (const p of index) {
        if (!ruleMatches(rule, p)) continue;
        matched++;
        if (p.isActive) active++;
      }
      return {
        ...o,
        status: this.statusOf(o, now),
        matchedProducts: matched,
        activeProducts: active,
        appliedProducts: applied.get(o.id) ?? 0,
      };
    });
  }

  /** العرض مع منتجاته: السعر الآن وسعر العرض، والباركودات غير الموجودة، وأسماء المختار. */
  async detail(id: string) {
    const offer = await this.prisma.productOffer.findUnique({ where: { id } });
    if (!offer) throw new NotFoundException("Offer not found");
    const evaluation = await this.evaluate(this.ruleOf(offer), offer.id);
    const [pickedProducts, excludedProducts] = await Promise.all([
      this.productLabels(offer.productIds),
      this.productLabels(offer.excludeProductIds),
    ]);
    return {
      ...offer,
      status: this.statusOf(offer, new Date()),
      ...evaluation,
      pickedProducts,
      excludedProducts,
    };
  }

  /** معاينة قبل الحفظ: كم منتجاً يشمل، وكيف تصبح أسعارها، وما يتعارض مع عروض أخرى. */
  async preview(input: ProductOfferInput, excludeOfferId?: string) {
    const data = this.clean({ isActive: true, startsAt: new Date(), endsAt: new Date(Date.now() + 1000), ...input, name: input.name || "معاينة" }, false);
    return this.evaluate({ id: excludeOfferId ?? "__preview__", ...data }, excludeOfferId);
  }

  /** بحث منتجات لاختيارها في العرض (بالاسم أو الباركود). */
  async searchProducts(q: string, limit = 30) {
    const term = q.trim();
    if (!term) return [];
    const codes = barcodeLookupCandidates(term);
    const rows = await this.prisma.product.findMany({
      where: {
        OR: [
          { name: { contains: term, mode: "insensitive" } },
          { nameAr: { contains: term, mode: "insensitive" } },
          { nameEn: { contains: term, mode: "insensitive" } },
          ...(codes.length ? [{ barcode: { in: codes } }, { sku: { in: codes } }, { shades: { some: { barcode: { in: codes } } } }] : []),
        ],
      },
      select: this.labelSelect,
      orderBy: [{ isActive: "desc" }, { soldCount: "desc" }],
      take: Math.min(Math.max(limit, 1), 60),
    });
    return rows.map((r) => this.toLabel(r));
  }

  async create(input: ProductOfferInput) {
    const data = this.clean(input, true);
    const offer = await this.prisma.productOffer.create({ data });
    await this.reconcile();
    return offer;
  }

  async update(id: string, input: ProductOfferInput) {
    const prev = await this.prisma.productOffer.findUnique({ where: { id } });
    if (!prev) throw new NotFoundException("Offer not found");
    const data = this.clean({ ...prev, ...input } as ProductOfferInput, false);
    const offer = await this.prisma.productOffer.update({ where: { id }, data });
    await this.reconcile();
    return offer;
  }

  /** نسخة جديدة موقوفة من عرض (لتكرار الحملات). */
  async duplicate(id: string) {
    const prev = await this.prisma.productOffer.findUnique({ where: { id } });
    if (!prev) throw new NotFoundException("Offer not found");
    const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = prev;
    return this.prisma.productOffer.create({ data: { ...rest, name: `${prev.name} (نسخة)`, isActive: false } });
  }

  async remove(id: string) {
    const prev = await this.prisma.productOffer.findUnique({ where: { id } });
    if (!prev) throw new NotFoundException("Offer not found");
    // نوقفه أولاً ليرجع سعر منتجاته، ثم نحذفه.
    await this.prisma.productOffer.update({ where: { id }, data: { isActive: false } });
    await this.reconcile();
    await this.prisma.productOffer.delete({ where: { id } });
    return { ok: true };
  }

  /** للمتجر: العرض المطبّق على منتج (الشارة ووقت الانتهاء للعدّاد). */
  async activeOfferFor(offerId?: string | null) {
    if (!offerId) return null;
    const o = await this.prisma.productOffer.findUnique({
      where: { id: offerId },
      select: { id: true, name: true, label: true, endsAt: true, isActive: true, startsAt: true },
    });
    if (!o || !o.isActive || o.endsAt <= new Date() || o.startsAt > new Date()) return null;
    return { id: o.id, label: o.label || null, endsAt: o.endsAt };
  }

  // ---------- التطبيق ----------

  /**
   * يطبّق العروض السارية ويرجع أسعار المنتجات التي انتهى عرضها.
   * productIds: لمنتجات حدّثها الـ POS أو الإدارة للتو فقط؛ بدونه = كل المنتجات المعنية.
   */
  async reconcile(productIds?: string[]) {
    // تشغيلة واحدة في كل مرة — الرفع من الـ POS والمؤقت قد يتزامنان.
    while (this.running) await this.running.catch(() => undefined);
    const job = this.doReconcile(productIds);
    this.running = job;
    try {
      return await job;
    } finally {
      this.running = null;
    }
  }

  private async liveRules(now = new Date()): Promise<LiveRule[]> {
    const offers = await this.prisma.productOffer.findMany({
      where: { isActive: true, startsAt: { lte: now }, endsAt: { gt: now } },
    });
    if (!offers.length) return [];
    const children = await this.categoryChildren();
    return offers.map((o) => ({ ...compileRule(this.ruleOf(o), children), name: o.name, label: o.label, endsAt: o.endsAt }));
  }

  private async doReconcile(productIds?: string[]) {
    if (productIds && !productIds.length) return { applied: 0, restored: 0 };
    const rules = await this.liveRules();

    let where: Prisma.ProductWhereInput;
    if (productIds) where = { id: { in: productIds } };
    else if (rules.some((r) => r.allProducts)) where = {};
    else {
      const or: Prisma.ProductWhereInput[] = [{ offerId: { not: null } }];
      const ids = uniq(rules.flatMap((r) => [...r.productSet]));
      const brands = uniq(rules.flatMap((r) => [...r.brandSet]));
      const cats = uniq(rules.flatMap((r) => [...r.categorySet]));
      const codes = uniq(rules.flatMap((r) => [...r.codeSet]));
      if (ids.length) or.push({ id: { in: ids } });
      if (brands.length) or.push({ brandId: { in: brands } });
      if (cats.length)
        or.push(
          { categoryId: { in: cats } },
          { subcategoryId: { in: cats } },
          { tertiaryCategoryId: { in: cats } },
          { subcategories: { some: { id: { in: cats } } } },
          { tertiaryCategories: { some: { id: { in: cats } } } },
        );
      if (codes.length) or.push({ barcode: { in: codes } }, { sku: { in: codes } }, { shades: { some: { barcode: { in: codes } } } });
      where = { OR: or };
    }

    const targets = (await this.prisma.product.findMany({ where, select: TARGET_SELECT })) as Target[];
    if (!targets.length) return { applied: 0, restored: 0 };

    const [snapshots, items] = await Promise.all([this.snapshotsFor(targets), this.itemsFor(targets, rules)]);
    let applied = 0;
    let restored = 0;
    const newItems: Prisma.ProductOfferItemCreateManyInput[] = [];

    for (const p of targets) {
      try {
        const prev = this.prevOf(p, items);
        const snap = this.snapshotOf(p.barcode, snapshots);
        const regular = snap ? snap.price : prev.prevPrice;
        const base = snap ? Math.max(snap.originalPrice, snap.price) : Math.max(prev.prevOriginalPrice, prev.prevPrice);

        // أفضل عرض مطابق يخفّض السعر فعلاً (على المنتج أو على أحد تدرجاته).
        const candidates: { rule: LiveRule; price: number }[] = [];
        for (const rule of rules) {
          if (!ruleMatches(rule, p)) continue;
          const own = offerPrice(rule, base);
          if (own != null) {
            candidates.push({ rule, price: own });
            continue;
          }
          const shadeHit = p.shades.some((s) => s.price != null && offerPrice(rule, this.shadeBase(s, prev, snapshots)) != null);
          if (shadeHit) candidates.push({ rule, price: Number.MAX_SAFE_INTEGER });
        }
        const best = pickBest(candidates);

        if (best) {
          if (!items.has(`${best.rule.id}:${p.id}`)) {
            newItems.push({
              offerId: best.rule.id,
              productId: p.id,
              prevPrice: prev.prevPrice,
              prevOriginalPrice: prev.prevOriginalPrice,
              prevDiscountPercent: prev.prevDiscountPercent,
              prevIsPromo: prev.prevIsPromo,
              prevShades: prev.prevShades as unknown as Prisma.InputJsonValue,
            });
          }
          if (await this.apply(p, best.rule, prev, snap, regular, base, snapshots)) applied++;
        } else if (p.offerId) {
          if (await this.restore(p, prev, snap, snapshots)) restored++;
        }
      } catch (e) {
        this.logger.warn(`offer price ${p.id}: ${e instanceof Error ? e.message : e}`);
      }
    }

    for (const part of chunks(newItems, 1000)) {
      await this.prisma.productOfferItem.createMany({ data: part, skipDuplicates: true }).catch((e) =>
        this.logger.warn(`offer items: ${e instanceof Error ? e.message : e}`),
      );
    }

    if (applied || restored) {
      this.logger.log(`Product offers: applied=${applied} restored=${restored}`);
      await this.homeFeedCache.invalidateAll().catch(() => undefined);
    }
    return { applied, restored };
  }

  /** يكتب سعر العرض على المنتج وتدرجاته إن اختلف. يعيد true إن تغيّر شيء. */
  private async apply(
    p: Target,
    rule: LiveRule,
    prev: Prev,
    snap: Snapshot | null,
    regular: number,
    base: number,
    snapshots: Map<string, Snapshot>,
  ) {
    let changed = false;
    let maxShadeDiscount = 0;

    for (const s of p.shades) {
      if (s.price == null) continue;
      const sSnap = this.snapshotOf(s.barcode, snapshots);
      const sPrev = prev.prevShades.find((x) => x.id === s.id);
      const sRegular = sSnap ? sSnap.price : (sPrev?.price ?? s.price);
      const sBase = this.shadeBase(s, prev, snapshots);
      const sOffer = offerPrice(rule, sBase);
      const next =
        sOffer != null
          ? (() => {
              const price = Math.min(sRegular, sOffer);
              return { price, originalPrice: sBase, discountPercent: percentOff(price, sBase) };
            })()
          : {
              price: sRegular,
              originalPrice: sSnap ? sSnap.originalPrice : (sPrev?.originalPrice ?? s.originalPrice),
              discountPercent: sSnap ? sSnap.discountPercent : (sPrev?.discountPercent ?? s.discountPercent),
            };
      maxShadeDiscount = Math.max(maxShadeDiscount, next.discountPercent);
      if (s.price !== next.price || s.originalPrice !== next.originalPrice || s.discountPercent !== next.discountPercent) {
        await this.prisma.productShade.update({ where: { id: s.id }, data: next });
        changed = true;
      }
    }

    const own = offerPrice(rule, base);
    const productPrice =
      own != null && regular > 0
        ? (() => {
            // لا نرفع السعر أبداً: إن كان خصم الـ POS أكبر يبقى.
            const price = Math.min(regular, own);
            return { price, originalPrice: base, discountPercent: percentOff(price, base) };
          })()
        : {
            price: regular,
            originalPrice: snap ? snap.originalPrice : prev.prevOriginalPrice,
            discountPercent: snap ? snap.discountPercent : prev.prevDiscountPercent,
          };
    const discountPercent = Math.max(productPrice.discountPercent, maxShadeDiscount);
    const next = { ...productPrice, discountPercent, isPromo: discountPercent > 0, offerId: rule.id };
    if (
      p.price !== next.price ||
      p.originalPrice !== next.originalPrice ||
      p.discountPercent !== next.discountPercent ||
      p.isPromo !== next.isPromo ||
      p.offerId !== next.offerId
    ) {
      await this.prisma.product.update({ where: { id: p.id }, data: next });
      changed = true;
    }
    return changed;
  }

  /** يرجع سعر الـ POS (أو السعر قبل العرض) للمنتج وتدرجاته ويفك ارتباطه بالعرض. */
  private async restore(p: Target, prev: Prev, snap: Snapshot | null, snapshots: Map<string, Snapshot>) {
    for (const s of p.shades) {
      if (s.price == null) continue;
      const sSnap = this.snapshotOf(s.barcode, snapshots);
      const sPrev = prev.prevShades.find((x) => x.id === s.id);
      const back = sSnap
        ? { price: sSnap.price, originalPrice: sSnap.originalPrice, discountPercent: sSnap.discountPercent }
        : sPrev
          ? { price: sPrev.price, originalPrice: sPrev.originalPrice, discountPercent: sPrev.discountPercent }
          : null;
      if (back && (s.price !== back.price || s.originalPrice !== back.originalPrice || s.discountPercent !== back.discountPercent)) {
        await this.prisma.productShade.update({ where: { id: s.id }, data: back });
      }
    }
    const back = snap
      ? { price: snap.price, originalPrice: snap.originalPrice, discountPercent: snap.discountPercent, isPromo: snap.discountPercent > 0 }
      : {
          price: prev.prevPrice,
          originalPrice: prev.prevOriginalPrice,
          discountPercent: prev.prevDiscountPercent,
          isPromo: prev.prevIsPromo,
        };
    await this.prisma.product.update({ where: { id: p.id }, data: { ...back, offerId: null } });
    return true;
  }

  /** السعر قبل العرض: المحفوظ عند تطبيق العرض الحالي، وإلا ما على المنتج الآن (لا عرض عليه). */
  private prevOf(p: Target, items: Map<string, Prev>): Prev {
    const saved = p.offerId ? items.get(`${p.offerId}:${p.id}`) : undefined;
    if (saved) {
      // تدرج أُضيف بعد بدء العرض: سعره الحالي هو سعره العادي.
      const known = new Set(saved.prevShades.map((s) => s.id));
      const extra = p.shades.filter((s) => !known.has(s.id)).map((s) => this.shadeOf(s));
      return extra.length ? { ...saved, prevShades: [...saved.prevShades, ...extra] } : saved;
    }
    if (p.offerId) {
      // عرض بلا سجل محفوظ: السعر الأصلي المكتوب هو العادي.
      const regular = Math.max(p.originalPrice, p.price);
      return {
        prevPrice: regular,
        prevOriginalPrice: 0,
        prevDiscountPercent: 0,
        prevIsPromo: false,
        prevShades: p.shades.map((s) => ({
          id: s.id,
          price: s.price == null ? null : Math.max(s.originalPrice, s.price),
          originalPrice: 0,
          discountPercent: 0,
        })),
      };
    }
    return {
      prevPrice: p.price,
      prevOriginalPrice: p.originalPrice,
      prevDiscountPercent: p.discountPercent,
      prevIsPromo: p.isPromo,
      prevShades: p.shades.map((s) => this.shadeOf(s)),
    };
  }

  private shadeOf(s: ShadePrice): ShadePrice {
    return { id: s.id, price: s.price, originalPrice: s.originalPrice, discountPercent: s.discountPercent };
  }

  private shadeBase(s: ShadePrice & { barcode: string | null }, prev: Prev, snapshots: Map<string, Snapshot>) {
    const sSnap = this.snapshotOf(s.barcode, snapshots);
    if (sSnap) return Math.max(sSnap.originalPrice, sSnap.price);
    const sPrev = prev.prevShades.find((x) => x.id === s.id) ?? s;
    return Math.max(sPrev.originalPrice ?? 0, sPrev.price ?? 0);
  }

  /** سجلات «السعر قبل العرض» للمنتجات المعنية (للعرض الحالي على كل منتج). */
  private async itemsFor(targets: Target[], rules: LiveRule[]) {
    const map = new Map<string, Prev>();
    const offerIds = uniq([...rules.map((r) => r.id), ...targets.map((t) => t.offerId ?? "")]);
    if (!offerIds.length) return map;
    for (const part of chunks(targets.map((t) => t.id))) {
      const rows = await this.prisma.productOfferItem.findMany({
        where: { productId: { in: part }, offerId: { in: offerIds } },
        select: {
          offerId: true,
          productId: true,
          prevPrice: true,
          prevOriginalPrice: true,
          prevDiscountPercent: true,
          prevIsPromo: true,
          prevShades: true,
        },
      });
      for (const r of rows) {
        map.set(`${r.offerId}:${r.productId}`, {
          prevPrice: r.prevPrice,
          prevOriginalPrice: r.prevOriginalPrice,
          prevDiscountPercent: r.prevDiscountPercent,
          prevIsPromo: r.prevIsPromo,
          prevShades: Array.isArray(r.prevShades) ? (r.prevShades as unknown as ShadePrice[]) : [],
        });
      }
    }
    return map;
  }

  private async snapshotsFor(products: { barcode: string | null; shades?: { barcode: string | null }[] }[]) {
    const codes = [
      ...new Set(products.flatMap((p) => [p.barcode, ...(p.shades ?? []).map((s) => s.barcode)]).flatMap((c) => barcodeLookupCandidates(c))),
    ];
    const map = new Map<string, Snapshot>();
    for (const part of chunks(codes)) {
      const rows = await this.prisma.inventorySyncSnapshot.findMany({
        where: { OR: [{ barcode: { in: part } }, { productNum: { in: part } }] },
        select: { barcode: true, productNum: true, price: true, originalPrice: true, discountPercent: true },
      });
      for (const r of rows) {
        for (const code of [r.barcode, r.productNum]) for (const key of barcodeLookupCandidates(code)) if (!map.has(key)) map.set(key, r);
      }
    }
    return map;
  }

  private snapshotOf(barcode: string | null, map: Map<string, Snapshot>) {
    for (const key of barcodeLookupCandidates(barcode)) {
      const s = map.get(key);
      if (s && s.price > 0) return s;
    }
    return null;
  }

  // ---------- المعاينة ----------

  /** يقيّم عرضاً على كل المنتجات: الأعداد، وأسعار العينة، والتعارض مع العروض السارية الأخرى. */
  private async evaluate(raw: OfferRule & { id: string }, selfId?: string) {
    const children = await this.categoryChildren();
    const rule = compileRule(raw, children);
    const index = await this.loadIndex(raw.barcodes.length > 0);
    const matchedIds = index.filter((p) => ruleMatches(rule, p)).map((p) => p.id);

    const others = (await this.liveRules()).filter((r) => r.id !== selfId);
    const targets: Target[] = [];
    for (const part of chunks(matchedIds)) {
      targets.push(...((await this.prisma.product.findMany({ where: { id: { in: part } }, select: TARGET_SELECT })) as Target[]));
    }
    const [snapshots, items, extra] = await Promise.all([
      this.snapshotsFor(targets),
      this.itemsFor(targets, others),
      this.labelsMap(matchedIds),
    ]);

    let active = 0;
    let inStock = 0;
    let discounted = 0;
    let conflicts = 0;
    let percentSum = 0;
    const rows = targets.map((p) => {
      const info = extra.get(p.id);
      const prev = this.prevOf(p, items);
      const snap = this.snapshotOf(p.barcode, snapshots);
      const regular = snap ? snap.price : prev.prevPrice;
      const base = snap ? Math.max(snap.originalPrice, snap.price) : Math.max(prev.prevOriginalPrice, prev.prevPrice);
      const own = offerPrice(rule, base);
      const final = own != null && regular > 0 ? Math.min(regular, own) : regular;
      const pct = percentOff(final, base);
      // عرض آخر سارٍ يغلب هذا على المنتج؟
      const rivals = others.filter((r) => ruleMatches(r, p));
      const rival = pickBest(
        rivals.map((r) => ({ rule: r, price: offerPrice(r, base) ?? Number.MAX_SAFE_INTEGER })).filter((c) => c.price !== Number.MAX_SAFE_INTEGER),
      );
      const loses =
        !!rival && own != null && (rival.rule.priority > rule.priority || (rival.rule.priority === rule.priority && rival.price < own));
      if (info?.isActive) active++;
      if (info?.isActive && (info?.stock ?? 0) > 0) inStock++;
      // خصم الكاشير أكبر من العرض: يبقى سعر الكاشير ولا يتغيّر شيء.
      const posBetter = own != null && regular > 0 && regular <= own;
      if (own != null && !loses && !posBetter) {
        discounted++;
        percentSum += pct;
      }
      if (rival) conflicts++;
      return {
        id: p.id,
        name: info?.name ?? p.sku,
        brand: info?.brand ?? null,
        barcode: p.barcode,
        image: info?.image ?? null,
        isActive: info?.isActive ?? false,
        stock: info?.stock ?? 0,
        shadesCount: p.shades.filter((s) => s.price != null).length,
        basePrice: base,
        regularPrice: regular,
        offerPrice: own != null ? final : null,
        percent: own != null ? pct : 0,
        nowPrice: p.price,
        posBetter,
        applied: !!selfId && p.offerId === selfId,
        rival: rival ? { id: rival.rule.id, name: rival.rule.name, wins: loses } : null,
      };
    });
    rows.sort((a, b) => Number(b.isActive) - Number(a.isActive) || Number(b.stock > 0) - Number(a.stock > 0) || b.stock - a.stock);

    let missingBarcodes: string[] = [];
    if (raw.barcodes.length) {
      const found = new Set<string>();
      for (const p of targets) for (const code of [p.barcode, p.sku, ...p.shades.map((s) => s.barcode)]) for (const k of barcodeLookupCandidates(code)) found.add(k);
      missingBarcodes = raw.barcodes.filter((b) => !barcodeLookupCandidates(b).some((k) => found.has(k)));
    }

    return {
      summary: {
        matched: targets.length,
        active,
        inStock,
        discounted,
        conflicts,
        avgPercent: discounted ? Math.round(percentSum / discounted) : 0,
      },
      missingBarcodes,
      products: rows.slice(0, 1500),
      truncated: rows.length > 1500,
    };
  }

  /** فهرس خفيف لكل المنتجات للمطابقة السريعة (القائمة والمعاينة). */
  private async loadIndex(withShadeCodes = true) {
    return this.prisma.product.findMany({
      select: {
        id: true,
        brandId: true,
        barcode: true,
        sku: true,
        isActive: true,
        categoryId: true,
        subcategoryId: true,
        tertiaryCategoryId: true,
        subcategories: { select: { id: true } },
        tertiaryCategories: { select: { id: true } },
        ...(withShadeCodes ? { shades: { select: { barcode: true } } } : {}),
      },
    });
  }

  private async categoryChildren() {
    const cats = await this.prisma.category.findMany({ select: { id: true, parentId: true } });
    const map = new Map<string, string[]>();
    for (const c of cats) {
      if (!c.parentId) continue;
      const list = map.get(c.parentId) ?? [];
      list.push(c.id);
      map.set(c.parentId, list);
    }
    return map;
  }

  private readonly labelSelect = {
    id: true,
    name: true,
    nameAr: true,
    barcode: true,
    isActive: true,
    stock: true,
    price: true,
    originalPrice: true,
    brand: { select: { name: true } },
    images: { take: 1, orderBy: { position: "asc" as const }, select: { media: true } },
  } satisfies Prisma.ProductSelect;

  private toLabel(r: Prisma.ProductGetPayload<{ select: ProductOffersService["labelSelect"] }>) {
    return {
      id: r.id,
      name: r.nameAr || r.name,
      brand: r.brand?.name ?? null,
      barcode: r.barcode,
      isActive: r.isActive,
      stock: r.stock,
      price: r.price,
      originalPrice: r.originalPrice,
      image: mediaRecordToUrl(r.images[0]?.media as never) ?? null,
    };
  }

  private async productLabels(ids: string[]) {
    if (!ids.length) return [];
    const rows = await this.prisma.product.findMany({ where: { id: { in: ids } }, select: this.labelSelect });
    const byId = new Map(rows.map((r) => [r.id, this.toLabel(r)]));
    return ids.map((id) => byId.get(id)).filter(Boolean);
  }

  private async labelsMap(ids: string[]) {
    const map = new Map<string, ReturnType<ProductOffersService["toLabel"]>>();
    for (const part of chunks(ids)) {
      const rows = await this.prisma.product.findMany({ where: { id: { in: part } }, select: this.labelSelect });
      for (const r of rows) map.set(r.id, this.toLabel(r));
    }
    return map;
  }

  // ---------- مساعدات ----------

  private ruleOf(o: {
    id: string;
    discountType: string;
    discountValue: number;
    discountPercent: number;
    maxDiscount: number | null;
    roundTo: number;
    priority: number;
    minBasePrice: number;
    allProducts: boolean;
    brandIds: string[];
    categoryIds: string[];
    productIds: string[];
    barcodes: string[];
    excludeProductIds: string[];
    excludeBrandIds: string[];
  }): OfferRule {
    return {
      id: o.id,
      discountType: o.discountType,
      // عروض قديمة قبل الترقية: discountValue = 0 والنسبة في discountPercent.
      discountValue: o.discountValue || (o.discountType === "PERCENT" ? o.discountPercent : 0),
      maxDiscount: o.maxDiscount,
      roundTo: o.roundTo,
      priority: o.priority,
      minBasePrice: o.minBasePrice,
      allProducts: o.allProducts,
      brandIds: o.brandIds,
      categoryIds: o.categoryIds,
      productIds: o.productIds,
      barcodes: o.barcodes,
      excludeProductIds: o.excludeProductIds,
      excludeBrandIds: o.excludeBrandIds,
    };
  }

  private statusOf(o: { isActive: boolean; startsAt: Date; endsAt: Date }, now: Date) {
    if (!o.isActive) return "paused";
    if (o.startsAt > now) return "scheduled";
    if (o.endsAt <= now) return "ended";
    return "live";
  }

  private clean(input: ProductOfferInput, creating: boolean) {
    const name = input.name?.trim();
    if (!name) throw new BadRequestException("اسم العرض مطلوب");

    let discountType = (input.discountType ?? "").toUpperCase();
    let discountValue = Math.round(Number(input.discountValue));
    if (!discountType && input.discountPercent != null) {
      discountType = "PERCENT";
      discountValue = Math.round(Number(input.discountPercent));
    }
    if (!discountType) discountType = "PERCENT";
    if (!(OFFER_DISCOUNT_TYPES as readonly string[]).includes(discountType)) throw new BadRequestException("نوع الخصم غير معروف");
    if (!Number.isFinite(discountValue) || discountValue < 1) throw new BadRequestException("قيمة الخصم مطلوبة");
    if (discountType === "PERCENT" && discountValue > 95) throw new BadRequestException("نسبة الخصم بين 1 و95");

    const startsAt = input.startsAt ? new Date(input.startsAt) : null;
    const endsAt = input.endsAt ? new Date(input.endsAt) : null;
    if (!startsAt || Number.isNaN(startsAt.getTime()) || !endsAt || Number.isNaN(endsAt.getTime()))
      throw new BadRequestException("تاريخ البداية والنهاية مطلوبان");
    if (endsAt <= startsAt) throw new BadRequestException("النهاية يجب أن تكون بعد البداية");

    const num = (v: unknown, def: number) => (v == null || v === "" || !Number.isFinite(Number(v)) ? def : Math.max(0, Math.round(Number(v))));
    const barcodes = [...new Set((input.barcodes ?? []).map((b) => normalizeBarcode(String(b))).filter(Boolean))] as string[];
    const allProducts = !!input.allProducts;
    const brandIds = uniq(input.brandIds);
    const categoryIds = uniq(input.categoryIds);
    const productIds = uniq(input.productIds);
    if (creating && !allProducts && !brandIds.length && !categoryIds.length && !productIds.length && !barcodes.length)
      throw new BadRequestException("اختاري نطاق العرض: كل المتجر أو براند أو قسم أو منتجات");

    return {
      name,
      label: input.label?.trim() || null,
      notes: (input.notes ?? "").trim(),
      discountType,
      discountValue,
      discountPercent: discountType === "PERCENT" ? discountValue : 0,
      maxDiscount: input.maxDiscount == null || Number(input.maxDiscount) <= 0 ? null : Math.round(Number(input.maxDiscount)),
      roundTo: num(input.roundTo, 250),
      priority: Math.round(Number(input.priority) || 0),
      minBasePrice: num(input.minBasePrice, 0),
      startsAt,
      endsAt,
      isActive: input.isActive ?? true,
      allProducts,
      brandIds,
      categoryIds,
      productIds,
      barcodes,
      excludeProductIds: uniq(input.excludeProductIds),
      excludeBrandIds: uniq(input.excludeBrandIds),
    };
  }
}
