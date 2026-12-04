import type { HomeFeed, HomeSection, World } from "./types";

/**
 * ترتيب الرئيسية كما في التطبيق (mobile-app/lib/features/home/home_section_renderer.dart):
 * الرأس، ثم رفوف الزيارة الحالية (السلة، الكوبونات، «اطلبيها مرة ثانية»)، ثم العرض السريع التلقائي،
 * ثم أقسام منشئ الرئيسية بترتيبها، تتخلّلها الرفوف الشخصية (رفّ بعد كل قسم افتراضياً)، والباقي في الآخر.
 */
export type ShelfKind =
  | "cart"
  | "coupons"
  | "buyAgain"
  | "continueShopping"
  | "needs"
  | "routine"
  | "wishlist"
  | "brands"
  | "budget"
  | "promise"
  | "gift";

export type HomeSlot =
  | { kind: "cms"; key: string; section: HomeSection; firstAfterHero: boolean; spotlight: boolean }
  | { kind: "flashSale"; key: string; section: HomeSection }
  | { kind: "shelf"; key: string; shelf: ShelfKind };

export type HomeShelvesConfig = { hide?: string[]; startAfter?: number; every?: number };

const LEAD: ShelfKind[] = ["cart", "coupons", "buyAgain"];
const INTERLEAVED: ShelfKind[] = ["continueShopping", "needs", "routine", "wishlist", "brands", "budget", "promise", "gift"];

/** عالم الهدايا (نفس قاعدة التطبيق StoreWorld.isGift). */
export const isGiftWorld = (w: Pick<World, "slug" | "nameAr">) => w.slug === "gift-moments" || w.nameAr.includes("هدايا") || w.nameAr.includes("تُهدى");

/** هل في القسم محتوى ظاهر؟ */
export function isSectionVisible(s: HomeSection): boolean {
  if (s.type === "PROMO_STRIP") return !!s.promoStrip?.text;
  if (s.type === "SECTION_GROUP") return !!s.children?.length;
  return !!(s.banners?.length || s.categories?.length || s.products?.length || s.brands?.length || s.packages?.length || s.skinConcerns?.length || s.items?.length);
}

/**
 * نفس قاعدة التطبيق shouldShowHomeSection:
 * - شريط العبارة البسيط (PROMO_STRIP بنمط strip) لا يُعرض في الرئيسية؛ الأخبار والشريط المتحرك يُعرضان.
 * - شبكة أقسام كل أقسامها في شريط أقسام الرأس تكرار له — تُخفى.
 * - مجموعة كل أبنائها مخفيون لا تظهر.
 */
export function shouldShowSection(s: HomeSection, heroIds: Set<string> | null): boolean {
  if (!isSectionVisible(s)) return false;
  if (s.type === "PROMO_STRIP" && (s.promoStrip?.variant ?? "strip") === "strip") return false;
  if ((s.type === "CATEGORY_GRID" || s.type === "CATEGORY_TILES") && heroIds?.size && (s.categories ?? []).every((c) => heroIds.has(c.id))) return false;
  if (s.type === "SECTION_GROUP") return (s.children ?? []).some((c) => shouldShowSection(c, heroIds));
  return true;
}

/** أقسام شريط الرأس: من قسم HERO_BANNER إن حدّد أقساماً، وإلا أقسام العالم. */
export function heroCategories(feed: Pick<HomeFeed, "sections" | "categories">) {
  const hero = [...feed.sections].sort((a, b) => a.position - b.position).find((s) => s.type === "HERO_BANNER");
  return hero?.categories?.length ? hero.categories : feed.categories;
}

/** بنرات الرأس: من قسم HERO_BANNER إن كان فيه بنرات، وإلا بنرات العالم. */
export function heroBanners(feed: Pick<HomeFeed, "sections" | "banners">) {
  const hero = [...feed.sections].sort((a, b) => a.position - b.position).find((s) => s.type === "HERO_BANNER");
  return hero?.banners?.length ? hero.banners : feed.banners;
}

function heroCategoryIds(feed: Pick<HomeFeed, "sections" | "categories">): Set<string> | null {
  const cats = heroCategories(feed);
  if (!cats.length) return null;
  return new Set([...feed.categories.map((c) => c.id), ...cats.map((c) => c.id)]);
}

/** عرض سريع تلقائي من feed.flashSale حين لا يضيف المشرف قسماً له (وما زال سارياً). */
function autoFlashSale(feed: HomeFeed, now: Date): HomeSection | null {
  const f = feed.flashSale;
  if (!f?.products?.length || !f.endsAt || new Date(f.endsAt) <= now) return null;
  if (feed.sections.some((s) => s.type === "FLASH_SALE")) return null;
  return { id: "auto-flash-sale", type: "FLASH_SALE", position: -1, products: f.products, endsAt: f.endsAt };
}

/** أول قائمة منتجات بتخطيط افتراضي في العالم تُعرض «واجهة عرض» (منتج بطل + بقية المختارات). */
function isSpotlightCandidate(s: HomeSection) {
  if (s.type !== "PRODUCT_LIST" || !s.products?.length) return false;
  const layout = (s.layout ?? "").trim();
  return layout === "" || layout === "spotlight";
}

export function resolveHomeSlots(feed: HomeFeed & { world?: (World & { homeShelves?: HomeShelvesConfig | null }) | null }, opts: { personal: boolean; now?: Date }): HomeSlot[] {
  const slots: HomeSlot[] = [];
  const heroIds = heroCategoryIds(feed);
  const config = feed.world?.homeShelves ?? null;
  const hidden = new Set(config?.hide ?? []);
  const shown = (k: ShelfKind) => !hidden.has(k);
  const startAfter = Math.max(0, config?.startAfter ?? 1);
  const every = Math.max(1, config?.every ?? 1);
  const shelf = (k: ShelfKind): HomeSlot => ({ kind: "shelf", key: `home-${k}`, shelf: k });

  if (opts.personal) slots.push(...LEAD.filter(shown).map(shelf));

  const flash = autoFlashSale(feed, opts.now ?? new Date());
  if (flash) slots.push({ kind: "flashSale", key: flash.id, section: flash });

  const later = opts.personal ? INTERLEAVED.filter(shown) : [];
  const interleave = (count: number) => {
    if (!later.length || count < startAfter || (count - startAfter) % every !== 0) return;
    slots.push(shelf(later.shift()!));
  };

  const cms = [...feed.sections].sort((a, b) => a.position - b.position).filter((s) => s.type !== "HERO_BANNER" && shouldShowSection(s, heroIds));
  const spotlightId = opts.personal ? cms.find(isSpotlightCandidate)?.id : undefined;
  let count = 0;
  interleave(count);
  for (const s of cms) {
    slots.push({ kind: "cms", key: s.id, section: s, firstAfterHero: count === 0 && !flash, spotlight: s.id === spotlightId });
    interleave(++count);
  }
  slots.push(...later.map(shelf));
  return slots;
}
