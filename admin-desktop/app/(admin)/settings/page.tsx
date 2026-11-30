"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Card, Divider, Form, Input, InputNumber, Select, Space, Switch, Tabs, message } from "antd";
import { useEffect } from "react";
import { PageHeader } from "@/components/PageHeader";
import { mutations, queries } from "@/lib/queries";

import SmartSelect from "@/components/SmartSelect";
import { LaunchPopupFields } from "@/components/LaunchPopupFields";
interface Settings {
  storeName: string;
  currency: string;
  whatsapp: string;
  supportPhone: string;
  taxPercent: number;
  shippingFee: number;
  freeShippingThreshold: number;
  giftWrapFee?: number;
  cashOnDelivery: boolean;
  cardPaymentEnabled?: boolean;
  emailOrders: string;
  flashSaleEndsAt: string | null;
  firstOrderBonusPoints: number;
  pickupEnabled?: boolean;
  pickupAddress?: string;
  pickupHours?: string;
  loyaltyTiers?: Record<string, number>;
  redeem100PointsValue?: number;
  pointsPer1000Iqd?: number;
  lowStockThreshold?: number;
  stockAlertPushEnabled?: boolean;
  stockAlertCooldownHours?: number;
  hideEmptyBrands?: boolean;
  hideEmptyCategories?: boolean;
  hideEmptySubcategories?: boolean;
  hideEmptyTertiary?: boolean;
  hideOutOfStock?: boolean;
  showBuyAgain?: boolean;
  priorityBrandIds?: string[];
  priorityCategoryIds?: string[];
  hideProductsWithoutImages?: boolean;
  // طلبات التطبيق: التجهيز بالمسح والشحن عبر هاي إكسبريس
  orderStockReservation?: boolean;
  codRoundingStep?: number;
  pickApprovalShortagePercent?: number;
  pickApprovalExtraAmount?: number;
  /** 0 في النموذج = بدون نوع (يُحفظ null). */
  hiExpressOrderTypeId?: number | null;
  hiExpressSendHiddenValue?: boolean;
  launchPopup?: {
    enabled?: boolean;
    title?: string;
    imageId?: string | null;
    linkType?: string | null;
    linkValue?: string | null;
    link?: string | null;
    startsAt?: string | null;
    endsAt?: string | null;
    frequency?: "once" | "daily" | "always";
  };
}

export default function SettingsPage() {
  const [form] = Form.useForm<Settings>();
  const qc = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ["settings"],
    queryFn: queries.settings,
  });

  const { data: brands } = useQuery({ queryKey: ["brands"], queryFn: () => queries.brands() });
  const { data: categories } = useQuery({ queryKey: ["categories"], queryFn: queries.categories });
  const brandOptions = ((brands as { id: string; name: string }[] | undefined) ?? []).map((b) => ({ value: b.id, label: b.name }));
  const rootOptions = ((categories as { id: string; name: string; parentId?: string | null }[] | undefined) ?? [])
    .filter((c) => !c.parentId)
    .map((c) => ({ value: c.id, label: c.name }));
  // روابط إعلان الفتح (نفس قوائم البنرات)
  const { data: subcategories } = useQuery({ queryKey: ["subcategories-all"], queryFn: () => queries.subcategories() });
  const { data: tertiary } = useQuery({ queryKey: ["tertiary-all"], queryFn: () => queries.tertiarySections() });
  const { data: products } = useQuery({ queryKey: ["products-lite-banners"], queryFn: () => queries.products({ limit: 200 }) });
  const linkEntities = {
    products: (products as { data?: unknown[] } | undefined)?.data ?? [],
    categories: (categories as unknown[] | undefined) ?? [],
    subcategories: (subcategories as unknown[] | undefined) ?? [],
    tertiary: (tertiary as unknown[] | undefined) ?? [],
    brands: (brands as unknown[] | undefined) ?? [],
    packages: [],
    skinConcerns: [],
  } as Parameters<typeof LaunchPopupFields>[0]["entities"];

  useEffect(() => {
    if (data) form.setFieldsValue({ ...data, hiExpressOrderTypeId: (data as Settings).hiExpressOrderTypeId ?? 0 });
  }, [data, form]);

  const save = useMutation({
    mutationFn: (v: Settings) =>
      mutations.updateSettings(
        v.hiExpressOrderTypeId === undefined
          ? v
          : { ...v, hiExpressOrderTypeId: Number(v.hiExpressOrderTypeId) > 0 ? Number(v.hiExpressOrderTypeId) : null },
      ),
    onSuccess: () => {
      message.success("تم حفظ الإعدادات");
      qc.invalidateQueries({ queryKey: ["settings"] });
    },
  });

  return (
    <>
      <Space direction="vertical" size={12} style={{ width: "100%" }}>
        <PageHeader title="الإعدادات" subtitle="إعدادات المتجر من السيرفر" />
        <Card loading={isLoading}>
          <Form form={form} layout="vertical" onFinish={(v) => save.mutate(v)}>
            <Tabs
              items={[
                {
                  key: "store",
                  label: "المتجر",
                  children: (
                    <>
                      <Space.Compact block>
                        <Form.Item name="storeName" label="اسم المتجر" style={{ flex: 1 }}>
                          <Input />
                        </Form.Item>
                        <Form.Item name="currency" label="العملة" style={{ flex: 1, marginInlineStart: 8 }}>
                          <Input />
                        </Form.Item>
                      </Space.Compact>
                      <Form.Item name="whatsapp" label="واتساب">
                        <Input />
                      </Form.Item>
                      <Form.Item name="supportPhone" label="هاتف الدعم">
                        <Input />
                      </Form.Item>
                      <Form.Item name="emailOrders" label="بريد الطلبات">
                        <Input type="email" />
                      </Form.Item>
                    </>
                  ),
                },
                {
                  key: "shipping",
                  label: "الشحن والدفع",
                  children: (
                    <>
                      <Space.Compact block>
                        <Form.Item name="shippingFee" label="رسوم الشحن الافتراضية" style={{ flex: 1 }}>
                          <InputNumber style={{ width: "100%" }} min={0} />
                        </Form.Item>
                        <Form.Item name="freeShippingThreshold" label="شحن مجاني عند (0 = بلا شحن مجاني)" style={{ flex: 1, marginInlineStart: 8 }}>
                          <InputNumber style={{ width: "100%" }} min={0} />
                        </Form.Item>
                      </Space.Compact>
                      <Form.Item
                        name="giftWrapFee"
                        label="رسوم تغليف الهدية"
                        extra="تُضاف للطلب عند اختيار «هذا الطلب هدية» — 0 = مجاناً"
                      >
                        <InputNumber style={{ width: "100%" }} min={0} step={500} addonAfter="د.ع" />
                      </Form.Item>
                      <Form.Item name="taxPercent" label="نسبة الضريبة %">
                        <InputNumber style={{ width: "100%" }} min={0} max={100} />
                      </Form.Item>
                      <Form.Item name="cashOnDelivery" label="الدفع عند الاستلام" valuePropName="checked">
                        <Switch />
                      </Form.Item>
                      <Form.Item
                        name="cardPaymentEnabled"
                        label="الدفع بالبطاقة (كي كارد)"
                        valuePropName="checked"
                        tooltip="يظهر في التطبيق فقط عند ضبط بيانات بوابة كي كارد على السيرفر"
                      >
                        <Switch />
                      </Form.Item>
                      <Form.Item name="pickupEnabled" label="استلام من الفرع" valuePropName="checked">
                        <Switch />
                      </Form.Item>
                      <Form.Item name="pickupAddress" label="عنوان الفرع">
                        <Input />
                      </Form.Item>
                      <Form.Item name="pickupHours" label="ساعات الاستلام">
                        <Input placeholder="10:00 – 22:00" />
                      </Form.Item>
                    </>
                  ),
                },
                {
                  key: "orders",
                  label: "الطلبات والشحن",
                  children: (
                    <>
                      <Divider titlePlacement="start">المخزون</Divider>
                      <Alert
                        type="warning"
                        showIcon
                        style={{ marginBottom: 12 }}
                        message="فعّليه فقط بعد تشغيل كاشير الطلبات في المحل"
                        description="عند التفعيل تُحجز كميات الطلبات المفتوحة غير المفوترة من مخزون الموقع مع كل رفعة مخزون من الكاشير. إن فُعّل قبل أن يفوتر الكاشير طلبات التطبيق تبقى الكميات محجوزة وتظهر المنتجات ناقصة أو نافدة في التطبيق."
                      />
                      <Form.Item
                        name="orderStockReservation"
                        label="حجز كميات الطلبات المفتوحة من مخزون الموقع"
                        valuePropName="checked"
                      >
                        <Switch />
                      </Form.Item>

                      <Divider titlePlacement="start">المبالغ والتجهيز</Divider>
                      <Form.Item
                        name="codRoundingStep"
                        label="تقريب مبلغ الدفع عند الاستلام (للأسفل)"
                        extra="يُقرَّب ما تحصّله شركة التوصيل لأسفل إلى مضاعفات هذا الرقم — هاي إكسبريس تقرّب لأقرب 250. 1 = بلا تقريب."
                      >
                        <InputNumber style={{ width: "100%" }} min={1} max={5000} step={250} addonAfter="د.ع" />
                      </Form.Item>
                      <Space.Compact block>
                        <Form.Item
                          name="pickApprovalShortagePercent"
                          label="نسبة النقص التي تحتاج موافقة المدير"
                          style={{ flex: 1 }}
                          extra="نقص أكبر من هذه النسبة من قيمة الأصناف لا يُنهى تجهيزه إلا بموافقة مدير"
                        >
                          <InputNumber style={{ width: "100%" }} min={0} max={100} addonAfter="%" />
                        </Form.Item>
                        <Form.Item
                          name="pickApprovalExtraAmount"
                          label="مبلغ الإضافات المدفوعة الذي يحتاج موافقة"
                          style={{ flex: 1, marginInlineStart: 8 }}
                          extra="إضافات مدفوعة أكبر من هذا المبلغ تحتاج موافقة مدير"
                        >
                          <InputNumber style={{ width: "100%" }} min={0} step={5000} addonAfter="د.ع" />
                        </Form.Item>
                      </Space.Compact>

                      <Divider titlePlacement="start">هاي إكسبريس</Divider>
                      <Form.Item
                        name="hiExpressOrderTypeId"
                        label="نوع الشحنة الافتراضي"
                        tooltip="يُرسل مع كل شحنة جديدة لهاي إكسبريس"
                      >
                        <Select
                          options={[
                            { value: 0, label: "بدون نوع خاص" },
                            { value: 1, label: "قابل للكسر" },
                            { value: 2, label: "توصيل مبرد" },
                            { value: 3, label: "ممنوع الفتح" },
                            { value: 4, label: "معاملة خاصة" },
                          ]}
                        />
                      </Form.Item>
                      <Form.Item
                        name="hiExpressSendHiddenValue"
                        label="إرسال قيمة الطلب المدفوع مسبقاً كقيمة مخفية"
                        tooltip="للطلبات المدفوعة مسبقاً بالكامل (لا مبلغ تحصيل): تُرسل قيمتها لهاي إكسبريس كقيمة مخفية لا يطالب بها المندوب"
                        valuePropName="checked"
                      >
                        <Switch />
                      </Form.Item>
                    </>
                  ),
                },
                {
                  key: "inventory",
                  label: "المخزون",
                  children: (
                    <>
                      <Form.Item
                        name="lowStockThreshold"
                        label="حدّ الكمية المنخفضة (باركود / منتج)"
                        tooltip="يُستخدم لتنبيه «ينفد قريباً»"
                      >
                        <InputNumber style={{ width: "100%" }} min={1} max={100} />
                      </Form.Item>
                      <Form.Item
                        name="stockAlertCooldownHours"
                        label="فترة منع تكرار التنبيه (ساعات)"
                      >
                        <InputNumber style={{ width: "100%" }} min={1} max={168} />
                      </Form.Item>
                      <Form.Item
                        name="stockAlertPushEnabled"
                        label="إرسال Push تلقائي عند تغيّر المخزون"
                        valuePropName="checked"
                      >
                        <Switch />
                      </Form.Item>
                    </>
                  ),
                },
                {
                  key: "storefront",
                  label: "واجهة المتجر",
                  children: (
                    <>
                      <p style={{ color: "#888", marginBottom: 16 }}>
                        هذه الخيارات تتحكم بما يظهر للزبائن في تطبيق الهاتف فقط — لوحة التحكم
                        تعرض كل شيء دائماً. قد يستغرق ظهور التغيير دقائق بسبب الكاش.
                      </p>
                      <Form.Item
                        name="hideEmptyBrands"
                        label="إظهار البراندات التي تحتوي منتجات فقط"
                        tooltip="يخفي أي براند لا يملك منتجات نشطة من التطبيق"
                        valuePropName="checked"
                      >
                        <Switch />
                      </Form.Item>
                      <Form.Item
                        name="hideEmptyCategories"
                        label="إظهار الأقسام الرئيسية التي تحتوي منتجات فقط"
                        tooltip="يخفي القسم الرئيسي إن لم يكن فيه أي منتج (هو أو فروعه)"
                        valuePropName="checked"
                      >
                        <Switch />
                      </Form.Item>
                      <Form.Item
                        name="hideEmptySubcategories"
                        label="إظهار الأقسام الفرعية التي تحتوي منتجات فقط"
                        valuePropName="checked"
                      >
                        <Switch />
                      </Form.Item>
                      <Form.Item
                        name="hideEmptyTertiary"
                        label="إظهار الأقسام الثانوية التي تحتوي منتجات فقط"
                        valuePropName="checked"
                      >
                        <Switch />
                      </Form.Item>
                      <Form.Item
                        name="hideOutOfStock"
                        label="إخفاء المنتجات التي مخزونها 0"
                        tooltip="المنتجات النافدة تختفي من التطبيق وتعود تلقائياً عند توفر المخزون"
                        valuePropName="checked"
                      >
                        <Switch />
                      </Form.Item>
                      <Form.Item
                        name="showBuyAgain"
                        label="إظهار «اطلبيها مرة ثانية» في التطبيق"
                        tooltip="رف مشتريات الزبونة السابقة في الرئيسية وصفحة الحساب — الإيقاف يخفيه من كل العوالم فوراً"
                        valuePropName="checked"
                      >
                        <Switch />
                      </Form.Item>
                      <Divider>براندات في المقدمة</Divider>
                      <Form.Item
                        name="priorityBrandIds"
                        label="البراندات التي تتصدّر القوائم"
                        tooltip="منتجات هذه البراندات تظهر أولاً في الأقسام المختارة أدناه (مثل الوكالات الحصرية)"
                      >
                        <SmartSelect mode="multiple" allowClear showSearch optionFilterProp="label" options={brandOptions} placeholder="اختاري البراندات" />
                      </Form.Item>
                      <Form.Item
                        name="priorityCategoryIds"
                        label="في هذه الأقسام الرئيسية"
                        tooltip="مثلاً المكياج والأظافر — بقية الأقسام (كالعطور) تبقى بترتيبها المعتاد"
                      >
                        <SmartSelect mode="multiple" allowClear showSearch optionFilterProp="label" options={rootOptions} placeholder="اختاري الأقسام" />
                      </Form.Item>
                      <Form.Item
                        name="hideProductsWithoutImages"
                        label="إخفاء المنتجات بدون صور"
                        tooltip="يخفي المنتجات التي لم تُرفع لها أي صورة بعد"
                        valuePropName="checked"
                      >
                        <Switch />
                      </Form.Item>
                    </>
                  ),
                },
                {
                  key: "loyalty",
                  label: "الولاء والعروض",
                  children: (
                    <>
                      <Form.Item
                        name="loyaltyPointValue"
                        label="قيمة النقطة الواحدة (د.ع)"
                        extra="1 = كل نقطة تساوي دينار (1,000 نقطة = 1,000 د.ع)"
                      >
                        <InputNumber style={{ width: "100%" }} min={0.01} step={1} />
                      </Form.Item>
                      <Form.Item
                        name="loyaltyEarnPercent"
                        label="نسبة الكسب من قيمة الطلب (%)"
                        extra="1% = 10 نقاط لكل 1,000 د.ع — تُضاف بعد كل طلب"
                      >
                        <InputNumber style={{ width: "100%" }} min={0} max={50} step={0.5} />
                      </Form.Item>
                      <Form.Item
                        name="loyaltyRedeemStep"
                        label="الاستخدام بمضاعفات (نقطة)"
                        extra="250 = تستخدم الزبونة 250 أو 500 أو 750… نقطة"
                      >
                        <InputNumber style={{ width: "100%" }} min={1} step={250} />
                      </Form.Item>
                      <Form.Item name="firstOrderBonusPoints" label="مكافأة أول طلب (نقاط)">
                        <InputNumber style={{ width: "100%" }} min={0} />
                      </Form.Item>
                      <Form.Item name="flashSaleEndsAt" label="انتهاء العرض السريع (ISO)">
                        <Input placeholder="2026-12-31T23:59:59.000Z" />
                      </Form.Item>
                    </>
                  ),
                },
                {
                  key: "launch-popup",
                  label: "إعلان عند الفتح",
                  children: <LaunchPopupFields entities={linkEntities} />,
                },
                {
                  key: "app-update",
                  label: "تحديث التطبيق",
                  children: (
                    <>
                      <Alert
                        type="info"
                        showIcon
                        style={{ marginBottom: 16 }}
                        message="كيف يعمل؟"
                        description={
                          <div style={{ lineHeight: 1.9 }}>
                            <div>
                              <b>آخر إصدار</b>: حين ترفعين نسخة جديدة للمتجر وتُنشر، اكتبي رقمها هنا — تظهر للزبونات
                              بطاقة «يوجد تحديث جديد» يمكنهن تأجيلها.
                            </div>
                            <div>
                              <b>أقل إصدار مسموح</b>: كل نسخة أقدم منه تتوقف عن العمل وتعرض شاشة «التحديث مطلوب»
                              بزر يفتح المتجر — استخدميه فقط عند تغيير مهم (دفع، أمان).
                            </div>
                            <div>⚠️ لا ترفعي الأرقام قبل أن تظهر النسخة فعلاً في المتجر، وإلا لن تجد الزبونة ما تحدّثه.</div>
                          </div>
                        }
                      />
                      <Form.Item name="appUpdateEnabled" label="تفعيل تنبيه التحديث" valuePropName="checked">
                        <Switch />
                      </Form.Item>
                      <Form.Item name="appUpdateMessage" label="رسالة التحديث">
                        <Input.TextArea rows={2} maxLength={200} showCount />
                      </Form.Item>
                      <Divider titlePlacement="start">🤖 أندرويد (Google Play)</Divider>
                      <Space.Compact block>
                        <Form.Item name="appLatestAndroid" label="آخر إصدار في المتجر" style={{ flex: 1 }} extra="مثال: 1.0.1">
                          <Input placeholder="1.0.1" dir="ltr" />
                        </Form.Item>
                        <Form.Item
                          name="appMinAndroid"
                          label="أقل إصدار مسموح (إجباري)"
                          style={{ flex: 1, marginInlineStart: 8 }}
                        >
                          <Input placeholder="1.0.0" dir="ltr" />
                        </Form.Item>
                      </Space.Compact>
                      <Form.Item name="appStoreUrlAndroid" label="رابط التطبيق في Google Play">
                        <Input dir="ltr" placeholder="https://play.google.com/store/apps/details?id=com.deemaalhayat.app" />
                      </Form.Item>
                      <Divider titlePlacement="start">🍎 آيفون (App Store)</Divider>
                      <Space.Compact block>
                        <Form.Item name="appLatestIos" label="آخر إصدار في المتجر" style={{ flex: 1 }}>
                          <Input placeholder="1.0.1" dir="ltr" />
                        </Form.Item>
                        <Form.Item name="appMinIos" label="أقل إصدار مسموح (إجباري)" style={{ flex: 1, marginInlineStart: 8 }}>
                          <Input placeholder="1.0.0" dir="ltr" />
                        </Form.Item>
                      </Space.Compact>
                      <Form.Item
                        name="appStoreUrlIos"
                        label="رابط التطبيق في App Store"
                        extra="يظهر في App Store Connect بعد نشر التطبيق — مثل https://apps.apple.com/app/id1234567890. فارغ = لا تنبيه للآيفون."
                      >
                        <Input dir="ltr" placeholder="https://apps.apple.com/app/id..." />
                      </Form.Item>
                    </>
                  ),
                },
              ]}
            />
            <Button type="primary" htmlType="submit" loading={save.isPending} style={{ marginTop: 16 }}>
              حفظ الإعدادات
            </Button>
          </Form>
        </Card>
      </Space>
    </>
  );
}
