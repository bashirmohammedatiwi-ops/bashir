import { barcodeLookupCandidates } from "../../common/barcode.util";

/** نوع الخصم: نسبة من السعر الأصلي، أو مبلغ يُطرح منه، أو سعر نهائي ثابت. */
export const OFFER_DISCOUNT_TYPES = ["PERCENT", "AMOUNT", "FIXED_PRICE"] as const;
export type OfferDiscountType = (typeof OFFER_DISCOUNT_TYPES)[number];

export type OfferRule = {
  id: string;
  discountType: string;
  discountValue: number;
  maxDiscount: number | null;
  roundTo: number;
  priority: number;
  minBasePrice: number;
  allProducts: boolean;
  brandIds: string[];
  /** الأقسام المختارة + كل ما تحتها (يُوسَّع قبل المطابقة). */
  categoryIds: string[];
  productIds: string[];
  barcodes: string[];
  excludeProductIds: string[];
  excludeBrandIds: string[];
};

/** المنتج كما تحتاجه المطابقة. */
export type MatchableProduct = {
  id: string;
  brandId: string;
  barcode: string | null;
  sku: string;
  categoryId: string | null;
  subcategoryId: string | null;
  tertiaryCategoryId: string | null;
  subcategories?: { id: string }[];
  tertiaryCategories?: { id: string }[];
  shades?: { barcode: string | null }[];
};

/** عرض جاهز للمطابقة السريعة على آلاف المنتجات. */
export type CompiledRule = OfferRule & {
  brandSet: Set<string>;
  categorySet: Set<string>;
  productSet: Set<string>;
  codeSet: Set<string>;
  excludeProductSet: Set<string>;
  excludeBrandSet: Set<string>;
};

export function compileRule<T extends OfferRule>(rule: T, categoryChildren?: Map<string, string[]>): T & CompiledRule {
  const categorySet = new Set<string>();
  const stack = [...rule.categoryIds];
  while (stack.length) {
    const id = stack.pop()!;
    if (categorySet.has(id)) continue;
    categorySet.add(id);
    for (const child of categoryChildren?.get(id) ?? []) stack.push(child);
  }
  return {
    ...rule,
    brandSet: new Set(rule.brandIds),
    categorySet,
    productSet: new Set(rule.productIds),
    codeSet: new Set(rule.barcodes.flatMap((b) => barcodeLookupCandidates(b))),
    excludeProductSet: new Set(rule.excludeProductIds),
    excludeBrandSet: new Set(rule.excludeBrandIds),
  };
}

/** هل يشمل العرض هذا المنتج؟ الاستثناء يغلب دائماً. */
export function ruleMatches(rule: CompiledRule, p: MatchableProduct): boolean {
  if (rule.excludeProductSet.has(p.id) || rule.excludeBrandSet.has(p.brandId)) return false;
  if (rule.allProducts) return true;
  if (rule.productSet.has(p.id) || rule.brandSet.has(p.brandId)) return true;
  if (rule.categorySet.size) {
    const cats = [
      p.categoryId,
      p.subcategoryId,
      p.tertiaryCategoryId,
      ...(p.subcategories ?? []).map((c) => c.id),
      ...(p.tertiaryCategories ?? []).map((c) => c.id),
    ];
    if (cats.some((c) => c && rule.categorySet.has(c))) return true;
  }
  if (rule.codeSet.size) {
    const codes = [p.barcode, p.sku, ...(p.shades ?? []).map((s) => s.barcode)];
    for (const code of codes) for (const key of barcodeLookupCandidates(code)) if (rule.codeSet.has(key)) return true;
  }
  return false;
}

/**
 * سعر العرض محسوباً من السعر الأصلي (قبل أي خصم). null = العرض لا ينطبق على هذا السعر
 * (أقل من الحد الأدنى، أو لا يخفّض السعر، أو يجعله صفراً).
 */
export function offerPrice(rule: Pick<OfferRule, "discountType" | "discountValue" | "maxDiscount" | "roundTo" | "minBasePrice">, base: number): number | null {
  if (!(base > 0)) return null;
  if (rule.minBasePrice > 0 && base < rule.minBasePrice) return null;
  const v = rule.discountValue;
  let price: number;
  if (rule.discountType === "AMOUNT") price = base - v;
  else if (rule.discountType === "FIXED_PRICE") price = v;
  else {
    let off = (base * v) / 100;
    if (rule.maxDiscount != null && rule.maxDiscount > 0) off = Math.min(off, rule.maxDiscount);
    price = base - off;
  }
  if (rule.roundTo > 0) price = Math.round(price / rule.roundTo) * rule.roundTo;
  price = Math.round(price);
  if (price <= 0 || price >= base) return null;
  return price;
}

/** من بين العروض المطابقة: الأعلى أولوية، ثم الأرخص للزبونة. */
export function pickBest<R extends Pick<OfferRule, "priority">>(candidates: { rule: R; price: number }[]) {
  let best: { rule: R; price: number } | null = null;
  for (const c of candidates) {
    if (!best || c.rule.priority > best.rule.priority || (c.rule.priority === best.rule.priority && c.price < best.price)) best = c;
  }
  return best;
}

/** نسبة الخصم المعروضة للزبونة. */
export function percentOff(price: number, base: number) {
  if (!(base > 0) || price >= base) return 0;
  return Math.max(1, Math.round((1 - price / base) * 100));
}
