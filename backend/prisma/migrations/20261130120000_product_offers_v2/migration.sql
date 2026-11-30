-- عروض لوحة التحكم v2: نوع الخصم (نسبة/مبلغ/سعر ثابت) ونطاق (كل المتجر/براند/قسم/منتجات) واستثناءات.
ALTER TABLE "ProductOffer" ALTER COLUMN "discountPercent" SET DEFAULT 0;
ALTER TABLE "ProductOffer" ADD COLUMN "discountType" TEXT NOT NULL DEFAULT 'PERCENT';
ALTER TABLE "ProductOffer" ADD COLUMN "discountValue" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "ProductOffer" ADD COLUMN "maxDiscount" INTEGER;
ALTER TABLE "ProductOffer" ADD COLUMN "roundTo" INTEGER NOT NULL DEFAULT 250;
ALTER TABLE "ProductOffer" ADD COLUMN "priority" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "ProductOffer" ADD COLUMN "label" TEXT;
ALTER TABLE "ProductOffer" ADD COLUMN "notes" TEXT NOT NULL DEFAULT '';
ALTER TABLE "ProductOffer" ADD COLUMN "allProducts" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ProductOffer" ADD COLUMN "brandIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "ProductOffer" ADD COLUMN "categoryIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "ProductOffer" ADD COLUMN "productIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "ProductOffer" ADD COLUMN "excludeProductIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "ProductOffer" ADD COLUMN "excludeBrandIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "ProductOffer" ADD COLUMN "minBasePrice" INTEGER NOT NULL DEFAULT 0;
-- العروض القديمة: نسبة بلا تقريب (كما كانت تُحسب).
UPDATE "ProductOffer" SET "discountValue" = "discountPercent", "roundTo" = 0;

ALTER TABLE "ProductOfferItem" ADD COLUMN "prevShades" JSONB;
