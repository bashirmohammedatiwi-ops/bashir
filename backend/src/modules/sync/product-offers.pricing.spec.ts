import assert from "node:assert/strict";
import { compileRule, offerPrice, percentOff, pickBest, ruleMatches, type OfferRule } from "./product-offers.pricing";

const rule = (over: Partial<OfferRule> = {}): OfferRule => ({
  id: "r",
  discountType: "PERCENT",
  discountValue: 30,
  maxDiscount: null,
  roundTo: 250,
  priority: 0,
  minBasePrice: 0,
  allProducts: false,
  brandIds: [],
  categoryIds: [],
  productIds: [],
  barcodes: [],
  excludeProductIds: [],
  excludeBrandIds: [],
  ...over,
});

// نسبة من السعر الأصلي + تقريب لأقرب 250
assert.equal(offerPrice(rule(), 22000), 15500); // 15400 → 15500
assert.equal(offerPrice(rule({ roundTo: 0 }), 22000), 15400);
// سقف الخصم
assert.equal(offerPrice(rule({ discountValue: 50, maxDiscount: 5000 }), 40000), 35000);
// مبلغ ثابت
assert.equal(offerPrice(rule({ discountType: "AMOUNT", discountValue: 3000 }), 15000), 12000);
assert.equal(offerPrice(rule({ discountType: "AMOUNT", discountValue: 20000 }), 15000), null);
// سعر نهائي
assert.equal(offerPrice(rule({ discountType: "FIXED_PRICE", discountValue: 9900, roundTo: 0 }), 15000), 9900);
assert.equal(offerPrice(rule({ discountType: "FIXED_PRICE", discountValue: 20000 }), 15000), null);
// حد أدنى للسعر الأصلي
assert.equal(offerPrice(rule({ minBasePrice: 10000 }), 8000), null);
assert.equal(offerPrice(rule(), 0), null);
assert.equal(percentOff(15500, 22000), 30);

// المطابقة
const children = new Map([["parent", ["child"]], ["child", ["grand"]]]);
const p = { id: "p1", brandId: "b1", barcode: "6281234567890", sku: "S1", categoryId: "root", subcategoryId: "grand", tertiaryCategoryId: null, shades: [{ barcode: "111" }] };
assert.equal(ruleMatches(compileRule(rule({ categoryIds: ["parent"] }), children), p), true);
assert.equal(ruleMatches(compileRule(rule({ brandIds: ["b1"] })), p), true);
assert.equal(ruleMatches(compileRule(rule({ brandIds: ["b1"], excludeProductIds: ["p1"] })), p), false);
assert.equal(ruleMatches(compileRule(rule({ allProducts: true, excludeBrandIds: ["b1"] })), p), false);
assert.equal(ruleMatches(compileRule(rule({ barcodes: ["111"] })), p), true);
assert.equal(ruleMatches(compileRule(rule({ productIds: ["x"] })), p), false);

// الأولوية ثم الأرخص
const a = { rule: { priority: 0 }, price: 9000 };
const b = { rule: { priority: 0 }, price: 8000 };
const c = { rule: { priority: 5 }, price: 12000 };
assert.equal(pickBest([a, b]), b);
assert.equal(pickBest([a, b, c]), c);
console.log("product-offers pricing: all passed");
