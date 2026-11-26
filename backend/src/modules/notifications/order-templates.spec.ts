import assert from "node:assert/strict";
import { DEFAULT_ORDER_TEMPLATES, mergeTemplates, renderTemplate } from "./order-templates";

const shipped = DEFAULT_ORDER_TEMPLATES.SHIPPED.body;
assert.equal(
  renderTemplate(shipped, { orderNumber: "DH-1", tracking: "HX-9", cod: "45,000 د.ع" }),
  "شُحن طلبك DH-1 مع هاي إكسبريس — رقم التتبع HX-9 — المبلغ عند الاستلام 45,000 د.ع",
);
// شحن يدوي بلا رقم تتبع ولا مبلغ: المقاطع الاختيارية تُحذف.
assert.equal(renderTemplate(shipped, { orderNumber: "DH-1", tracking: "", cod: "" }), "شُحن طلبك DH-1");
assert.equal(
  renderTemplate(DEFAULT_ORDER_TEMPLATES.DELIVERED.body, { points: "" }),
  "شكراً لثقتك بديما الحياة 💜 قيّمي منتجاتك من صفحة الطلب",
);
assert.equal(
  renderTemplate(DEFAULT_ORDER_TEMPLATES.ADJUSTED.body, { missing: "أحمر شفاه", extras: "", newTotal: "40", oldTotal: "50" }),
  "عذراً، نفد من طلبك: أحمر شفاه. أصبح المبلغ 40 بدل 50",
);
const merged = mergeTemplates({ SHIPPED: { enabled: false, title: " ", body: "x {orderNumber}" }, BOGUS: {} });
assert.equal(merged.SHIPPED.enabled, false);
assert.equal(merged.SHIPPED.title, DEFAULT_ORDER_TEMPLATES.SHIPPED.title);
assert.equal(merged.SHIPPED.body, "x {orderNumber}");
assert.equal(merged.DELIVERED.enabled, true);
console.log("order-templates: ok");
