export type OfferStatus = "live" | "scheduled" | "ended" | "paused";
export type DiscountType = "PERCENT" | "AMOUNT" | "FIXED_PRICE";

export type OfferRow = {
  id: string;
  name: string;
  label: string | null;
  notes: string;
  discountType: DiscountType;
  discountValue: number;
  discountPercent: number;
  maxDiscount: number | null;
  roundTo: number;
  priority: number;
  minBasePrice: number;
  startsAt: string;
  endsAt: string;
  isActive: boolean;
  allProducts: boolean;
  brandIds: string[];
  categoryIds: string[];
  productIds: string[];
  barcodes: string[];
  excludeProductIds: string[];
  excludeBrandIds: string[];
  status: OfferStatus;
  matchedProducts: number;
  activeProducts: number;
  appliedProducts: number;
};

export type ProductLabel = {
  id: string;
  name: string;
  brand: string | null;
  barcode: string | null;
  isActive: boolean;
  stock: number;
  price: number;
  originalPrice: number;
  image: string | null;
};

export type EvalRow = {
  id: string;
  name: string;
  brand: string | null;
  barcode: string | null;
  image: string | null;
  isActive: boolean;
  stock: number;
  shadesCount: number;
  basePrice: number;
  regularPrice: number;
  offerPrice: number | null;
  percent: number;
  /** خصم الكاشير أكبر من العرض فيبقى سعره. */
  posBetter: boolean;
  nowPrice: number;
  applied: boolean;
  rival: { id: string; name: string; wins: boolean } | null;
};

export type Evaluation = {
  summary: { matched: number; active: number; inStock: number; discounted: number; conflicts: number; avgPercent: number };
  missingBarcodes: string[];
  products: EvalRow[];
  truncated: boolean;
};

export type OfferDetail = OfferRow & Evaluation & { pickedProducts: ProductLabel[]; excludedProducts: ProductLabel[] };

export const STATUS: Record<OfferStatus, { color: string; label: string }> = {
  live: { color: "green", label: "ساري الآن" },
  scheduled: { color: "blue", label: "مجدول" },
  ended: { color: "red", label: "منتهٍ" },
  paused: { color: "default", label: "موقوف" },
};

export const fmt = (n?: number | null) => (n ?? 0).toLocaleString("en-US");

export function discountText(o: Pick<OfferRow, "discountType" | "discountValue" | "discountPercent" | "maxDiscount">) {
  const v = o.discountValue || o.discountPercent;
  if (o.discountType === "AMOUNT") return `خصم ${fmt(v)} د.ع`;
  if (o.discountType === "FIXED_PRICE") return `السعر ${fmt(v)} د.ع`;
  return `${v}%${o.maxDiscount ? ` (حتى ${fmt(o.maxDiscount)})` : ""}`;
}

/** باركود في كل سطر، أو مفصولة بفواصل/مسافات (لصق عمود من Excel يعمل). */
export const parseBarcodes = (text: string) => [...new Set(text.split(/[\s,;،]+/).map((s) => s.trim()).filter(Boolean))];
