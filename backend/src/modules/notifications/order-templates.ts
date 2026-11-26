/**
 * قوالب إشعارات الطلبات (عربي) لكل مرحلة، مع مفتاح تشغيل/إيقاف — تُعدّل من لوحة التحكم.
 *
 * الصيغة: {متغير} يُستبدل بقيمته، و[[ ... ]] مقطع اختياري يُحذف كله إن كان أحد متغيراته فارغاً
 * (مثل رقم التتبع حين يُشحن الطلب يدوياً بلا شركة توصيل).
 */

export type OrderNoticeKind =
  | "PLACED"
  | "CONFIRMED"
  | "PICKING"
  | "ADJUSTED"
  | "REFUNDED"
  | "READY_FOR_PICKUP"
  | "SHIPPED"
  | "OUT_FOR_DELIVERY"
  | "DELIVERY_ISSUE"
  | "DELIVERED"
  | "RETURNED"
  | "CANCELLED";

export type OrderTemplate = { enabled: boolean; title: string; body: string };
export type OrderTemplates = Record<OrderNoticeKind, OrderTemplate>;

export type OrderTemplateMeta = {
  kind: OrderNoticeKind;
  label: string;
  /** متى يُرسل — يظهر للإدارة تحت القالب. */
  trigger: string;
  vars: string[];
  /** مرة واحدة لكل طلب (لا تكرار حتى لو تكرر الحدث). */
  oncePerOrder: boolean;
};

export const ORDER_TEMPLATE_SETTING_KEY = "orderNotificationTemplates";

const COMMON_VARS = ["orderNumber", "customerName", "total"];

export const ORDER_TEMPLATE_META: OrderTemplateMeta[] = [
  { kind: "PLACED", label: "استلام الطلب", trigger: "عند إنشاء طلب جديد بالدفع عند الاستلام", vars: COMMON_VARS, oncePerOrder: true },
  { kind: "CONFIRMED", label: "تأكيد الطلب", trigger: "حين تغيّر الإدارة الحالة إلى «مؤكد»", vars: COMMON_VARS, oncePerOrder: true },
  { kind: "PICKING", label: "قيد التجهيز", trigger: "أول مسح في تجهيز الطلب، أو تغيير الحالة إلى «قيد التجهيز»", vars: COMMON_VARS, oncePerOrder: true },
  { kind: "ADJUSTED", label: "تعديل الطلب", trigger: "نقص أو إضافة أصناف بعد التجهيز", vars: [...COMMON_VARS, "missing", "extras", "oldTotal", "newTotal"], oncePerOrder: false },
  { kind: "REFUNDED", label: "استرجاع مبلغ", trigger: "استرجاع مبلغ إلى البطاقة، أو تغيير الحالة إلى «مسترجع»", vars: [...COMMON_VARS, "amount"], oncePerOrder: false },
  { kind: "READY_FOR_PICKUP", label: "جاهز للاستلام", trigger: "طلب استلام من المحل انتهى تجهيزه", vars: COMMON_VARS, oncePerOrder: true },
  { kind: "SHIPPED", label: "تم الشحن", trigger: "تسليم الطلب لهاي إكسبريس، أو تغيير الحالة إلى «تم الشحن»", vars: [...COMMON_VARS, "tracking", "cod"], oncePerOrder: true },
  { kind: "OUT_FOR_DELIVERY", label: "مع المندوب", trigger: "هاي إكسبريس: الطلب خرج مع المندوب", vars: [...COMMON_VARS, "driver"], oncePerOrder: false },
  { kind: "DELIVERY_ISSUE", label: "تعذّر التوصيل مؤقتاً", trigger: "هاي إكسبريس: محاولة توصيل لم تنجح", vars: [...COMMON_VARS, "note"], oncePerOrder: false },
  { kind: "DELIVERED", label: "تم التسليم", trigger: "تسليم الطلب (هاي إكسبريس أو الكاشير أو تغيير الحالة)", vars: [...COMMON_VARS, "points"], oncePerOrder: true },
  { kind: "RETURNED", label: "مرتجع", trigger: "أعادت شركة التوصيل الطلب للمحل", vars: COMMON_VARS, oncePerOrder: true },
  { kind: "CANCELLED", label: "إلغاء الطلب", trigger: "حين تلغي الإدارة الطلب (لا يُرسل إن ألغته الزبونة بنفسها)", vars: COMMON_VARS, oncePerOrder: true },
];

export const DEFAULT_ORDER_TEMPLATES: OrderTemplates = {
  PLACED: {
    enabled: false,
    title: "استلمنا طلبك",
    body: "شكراً لطلبك من ديما الحياة 💜 رقم طلبك {orderNumber} وسنبدأ تجهيزه قريباً",
  },
  CONFIRMED: {
    enabled: true,
    title: "تم تأكيد طلبك",
    body: "أكّدنا طلبك {orderNumber} وسنبدأ تجهيزه قريباً",
  },
  PICKING: { enabled: true, title: "طلبك قيد التجهيز", body: "بدأنا تجهيز طلبك {orderNumber}" },
  ADJUSTED: {
    enabled: true,
    title: "تعديل على طلبك",
    body: "[[عذراً، نفد من طلبك: {missing}. ]][[أضفنا: {extras}. ]]أصبح المبلغ {newTotal} بدل {oldTotal}",
  },
  REFUNDED: {
    enabled: true,
    title: "استرجاع مبلغ",
    body: "أعدنا {amount} إلى بطاقتك عن الطلب {orderNumber}",
  },
  READY_FOR_PICKUP: { enabled: true, title: "طلبك جاهز للاستلام", body: "طلبك {orderNumber} جاهز للاستلام من المحل" },
  SHIPPED: {
    enabled: true,
    title: "تم شحن طلبك",
    body: "شُحن طلبك {orderNumber}[[ مع هاي إكسبريس — رقم التتبع {tracking}]][[ — المبلغ عند الاستلام {cod}]]",
  },
  OUT_FOR_DELIVERY: {
    enabled: true,
    title: "طلبك مع المندوب",
    body: "طلبك {orderNumber} مع المندوب[[ {driver}]] وفي الطريق إليكِ — يرجى إبقاء هاتفك متاحاً",
  },
  DELIVERY_ISSUE: {
    enabled: true,
    title: "لم نتمكن من التوصيل",
    body: "حاول المندوب توصيل طلبك {orderNumber}[[ ({note})]] — تواصلي معنا لإعادة التوصيل",
  },
  DELIVERED: {
    enabled: true,
    title: "تم تسليم طلبك",
    body: "شكراً لثقتك بديما الحياة 💜[[ أضفنا {points} نقطة إلى رصيدك.]] قيّمي منتجاتك من صفحة الطلب",
  },
  RETURNED: {
    enabled: true,
    title: "تعذّر تسليم طلبك",
    body: "تعذّر تسليم طلبك {orderNumber} وأُلغي. أعدنا النقاط والكوبون إلى حسابك",
  },
  CANCELLED: {
    enabled: true,
    title: "أُلغي طلبك",
    body: "أُلغي طلبك {orderNumber}. إن كان لديكِ أي سؤال تواصلي معنا وسنساعدكِ",
  },
};

export const ORDER_NOTICE_KINDS = ORDER_TEMPLATE_META.map((m) => m.kind);

export function isOrderNoticeKind(k: string): k is OrderNoticeKind {
  return (ORDER_NOTICE_KINDS as string[]).includes(k);
}

/** يدمج المحفوظ مع الافتراضي — نوع جديد يُضاف لاحقاً يأخذ قالبه الافتراضي. */
export function mergeTemplates(saved: unknown): OrderTemplates {
  const out = { ...DEFAULT_ORDER_TEMPLATES } as OrderTemplates;
  if (!saved || typeof saved !== "object") return out;
  for (const kind of ORDER_NOTICE_KINDS) {
    const row = (saved as Record<string, unknown>)[kind];
    if (!row || typeof row !== "object") continue;
    const r = row as Partial<OrderTemplate>;
    out[kind] = {
      enabled: typeof r.enabled === "boolean" ? r.enabled : DEFAULT_ORDER_TEMPLATES[kind].enabled,
      title: typeof r.title === "string" && r.title.trim() ? r.title.trim() : DEFAULT_ORDER_TEMPLATES[kind].title,
      body: typeof r.body === "string" && r.body.trim() ? r.body.trim() : DEFAULT_ORDER_TEMPLATES[kind].body,
    };
  }
  return out;
}

/** يستبدل {متغير} ويحذف مقاطع [[...]] التي فيها متغير فارغ. */
export function renderTemplate(tpl: string, vars: Record<string, string | number | null | undefined>): string {
  const val = (name: string) => {
    const v = vars[name];
    if (v == null) return "";
    return String(v).trim();
  };
  let out = tpl.replace(/\[\[([\s\S]*?)\]\]/g, (_m, inner: string) => {
    const names = [...inner.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
    if (names.some((n) => !val(n))) return "";
    return inner;
  });
  out = out.replace(/\{(\w+)\}/g, (_m, name: string) => val(name));
  return out.replace(/[ \t]{2,}/g, " ").trim();
}

/** قيم تجريبية لمعاينة القالب في لوحة التحكم. */
export const SAMPLE_VARS: Record<string, string> = {
  orderNumber: "DH-10482",
  customerName: "سارة",
  total: "45,000 د.ع",
  missing: "أحمر شفاه 05",
  extras: "عينة عطر",
  oldTotal: "52,000 د.ع",
  newTotal: "45,000 د.ع",
  amount: "7,000 د.ع",
  tracking: "HX-778120",
  cod: "45,000 د.ع",
  driver: "علي",
  note: "الهاتف مغلق",
  points: "45",
};
