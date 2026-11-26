"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Col,
  DatePicker,
  Divider,
  Form,
  Input,
  InputNumber,
  Modal,
  Radio,
  Row,
  Select,
  Space,
  Spin,
  Switch,
  Tag,
  Typography,
  message,
} from "antd";
import dayjs, { type Dayjs } from "dayjs";
import { useEffect, useMemo, useState } from "react";
import { MediaPicker } from "@/components/MediaPicker";
import SmartSelect from "@/components/SmartSelect";
import { apiErrorMessage } from "@/lib/apiError";
import { mediaPreviewUrl, mediaThumb, mediaUrl } from "@/lib/mediaUrl";
import { mutations, queries } from "@/lib/queries";

const TYPES = [
  { value: "OFFER", label: "عرض" },
  { value: "NEW_ARRIVAL", label: "وصول جديد" },
  { value: "REMINDER", label: "تذكير" },
  { value: "RESTOCK", label: "عاد بالمخزون" },
  { value: "LOW_STOCK", label: "ينفد / منخفض" },
];

const LINK_TYPES = [
  { value: "NONE", label: "بدون رابط (يفتح صفحة الإشعارات)" },
  { value: "PRODUCT", label: "منتج" },
  { value: "BRAND", label: "براند" },
  { value: "CATEGORY", label: "قسم" },
  { value: "WORLD", label: "عالم" },
  { value: "PACKAGE", label: "باقة" },
  { value: "OFFERS", label: "صفحة العروض" },
  { value: "EXTERNAL_URL", label: "رابط (موقعنا يفتح داخل التطبيق)" },
];

const LINK_LABELS: Record<string, string> = {
  PRODUCT: "منتج",
  CATEGORY: "قسم",
  BRAND: "براند",
  PACKAGE: "باقة",
  WORLD: "عالم",
  OFFERS: "العروض",
  EXTERNAL_URL: "رابط",
  NONE: "—",
};

const AUDIENCE_KINDS = [
  { value: "ALL", label: "الجميع", hint: "كل من ثبّت التطبيق (مع الزوار بلا حساب)" },
  { value: "CUSTOMERS", label: "العملاء المسجّلون", hint: "أجهزة مربوطة بحساب" },
  { value: "GUESTS", label: "الزوار بلا حساب", hint: "مثل: «سجّلي واحصلي على خصم»" },
  { value: "USER", label: "عميل/عملاء محددون", hint: "ابحث بالاسم أو الهاتف" },
  { value: "SEGMENT", label: "شريحة", hint: "مدينة، براند، قسم، عالم، نشاط الشراء" },
];

function entityThumb(linkType: string, row: any): string | null {
  if (!row) return null;
  if (linkType === "PRODUCT") return mediaPreviewUrl(row.images?.[0]?.media) ?? mediaThumb(row.images?.[0]?.media, "medium") ?? row.thumb ?? null;
  if (linkType === "CATEGORY") return mediaPreviewUrl(row.image) ?? mediaThumb(row.image, "medium");
  if (linkType === "BRAND") return mediaPreviewUrl(row.logo) ?? mediaThumb(row.logo, "medium");
  if (linkType === "PACKAGE") return mediaPreviewUrl(row.coverImage) ?? mediaThumb(row.coverImage, "medium");
  if (linkType === "WORLD") return mediaPreviewUrl(row.coverImage) ?? mediaThumb(row.coverImage, "medium");
  return null;
}

function asArray(v: any): any[] {
  if (Array.isArray(v)) return v;
  if (Array.isArray(v?.data)) return v.data;
  if (Array.isArray(v?.items)) return v.items;
  return [];
}

/** الأقسام الرئيسية وفروعها في قائمة واحدة. */
function flattenCategories(rows: any[]): any[] {
  const out: any[] = [];
  const walk = (list: any[], prefix = "") => {
    for (const c of list ?? []) {
      out.push({ ...c, label: prefix ? `${prefix} › ${c.name}` : c.name });
      if (Array.isArray(c.children) && c.children.length) walk(c.children, c.name);
    }
  };
  walk(rows);
  return out;
}

export function PhonePreview({
  title,
  body,
  imageUrl,
  linkType,
  linkLabel,
}: {
  title?: string;
  body?: string;
  imageUrl?: string | null;
  linkType?: string;
  linkLabel?: string | null;
}) {
  return (
    <div
      style={{
        borderRadius: 20,
        border: "1px solid #e8e8e8",
        overflow: "hidden",
        background: "#f7f7f8",
        boxShadow: "0 8px 24px rgba(0,0,0,0.08)",
      }}
    >
      <div
        style={{
          padding: "10px 14px",
          background: "#0B8F7A",
          color: "#fff",
          fontSize: 12,
          display: "flex",
          alignItems: "center",
          gap: 8,
        }}
      >
        <span
          style={{
            width: 22,
            height: 22,
            borderRadius: 6,
            background: "#fff",
            color: "#0B8F7A",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            fontWeight: 800,
            fontSize: 11,
          }}
        >
          د
        </span>
        ديما الحياة · الآن
      </div>
      <div style={{ padding: 14, background: "#fff" }} dir="rtl">
        <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 4 }}>{title || "عنوان الإشعار"}</div>
            <div style={{ color: "#555", fontSize: 13, lineHeight: 1.5, whiteSpace: "pre-wrap" }}>
              {body || "نص الإشعار يظهر هنا..."}
            </div>
          </div>
          {imageUrl ? (
            <div
              style={{
                width: 44,
                height: 44,
                borderRadius: 8,
                flexShrink: 0,
                background: `center/cover no-repeat url(${imageUrl})`,
                backgroundColor: "#f0f0f0",
              }}
            />
          ) : null}
        </div>
        {imageUrl ? (
          <div
            style={{
              height: 140,
              borderRadius: 12,
              marginTop: 10,
              background: `center/cover no-repeat url(${imageUrl})`,
              backgroundColor: "#f0f0f0",
            }}
          />
        ) : null}
        {linkType && linkType !== "NONE" ? (
          <div style={{ marginTop: 10 }}>
            <span
              style={{
                display: "inline-block",
                padding: "4px 10px",
                borderRadius: 999,
                background: "#E6F6F2",
                color: "#0B8F7A",
                fontSize: 11,
                fontWeight: 600,
              }}
            >
              عند اللمس يفتح: {LINK_LABELS[linkType] ?? linkType}
              {linkLabel ? ` · ${linkLabel}` : ""}
            </span>
          </div>
        ) : null}
      </div>
    </div>
  );
}

type Props = {
  open: boolean;
  onClose: () => void;
  /** نسخ إشعار سابق (عنوان، نص، رابط، صورة، جمهور). */
  initial?: any;
};

type LinkOption = { value: string; label: string; thumb: string | null };

function useDebounced<T>(value: T, ms = 400) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function NotificationComposeModal({ open, onClose, initial }: Props) {
  const [form] = Form.useForm();
  const qc = useQueryClient();
  const values = Form.useWatch([], form) ?? {};
  const linkType: string = values.linkType ?? "NONE";
  const audienceKind: string = values.audienceKind ?? "ALL";
  const [productSearch, setProductSearch] = useState("");
  const [userSearch, setUserSearch] = useState("");
  const [testDeviceIds, setTestDeviceIds] = useState<string[]>([]);
  const debouncedProductSearch = useDebounced(productSearch);
  const debouncedUserSearch = useDebounced(userSearch);

  useEffect(() => {
    if (!open) return;
    form.resetFields();
    if (initial) {
      const a = initial.audience ?? {};
      form.setFieldsValue({
        type: initial.type && initial.type !== "ORDER" ? initial.type : "OFFER",
        title: initial.title,
        body: initial.body,
        imageUrl: initial.imageUrl ?? undefined,
        autoImage: false,
        linkType: initial.linkType === "EXTERNAL_URL" && initial.externalUrl?.includes("?world=") ? "WORLD" : initial.linkType ?? "NONE",
        linkId: initial.linkType === "EXTERNAL_URL" && initial.externalUrl?.includes("?world=") ? initial.linkId : initial.linkId ?? undefined,
        externalUrl: initial.externalUrl ?? undefined,
        audienceKind: a.kind === "USERS" ? "USER" : a.kind && a.kind !== "TEST" ? a.kind : initial.targetType === "USER" ? "USER" : "ALL",
        userIds: a.userIds ?? (initial.userId ? [initial.userId] : undefined),
        platform: a.platform ?? "all",
        governorates: a.governorates,
        brandIds: a.brandIds,
        categoryIds: a.categoryIds,
        worldIds: a.worldIds,
        includeWishlist: a.includeWishlist,
        orderedWithinDays: a.orderedWithinDays,
        inactiveDays: a.inactiveDays,
        neverOrdered: a.neverOrdered,
        minOrders: a.minOrders,
        registeredWithinDays: a.registeredWithinDays,
      });
    }
  }, [open, initial, form]);

  // ---------------- بيانات الاختيار
  const { data: productsData, isFetching: productsLoading } = useQuery({
    queryKey: ["products", "notify-link", debouncedProductSearch],
    queryFn: () => queries.products({ page: 1, limit: 40, lite: 1, search: debouncedProductSearch || undefined }),
    enabled: open && linkType === "PRODUCT",
  });
  const needCategories = open && (linkType === "CATEGORY" || audienceKind === "SEGMENT");
  const needBrands = open && (linkType === "BRAND" || audienceKind === "SEGMENT");
  const { data: categoriesData } = useQuery({ queryKey: ["categories", "full"], queryFn: queries.categoriesFull, enabled: needCategories });
  const { data: brandsData } = useQuery({ queryKey: ["brands"], queryFn: () => queries.brands(), enabled: needBrands });
  const { data: packagesData } = useQuery({ queryKey: ["packages", "notify-link"], queryFn: queries.packages, enabled: open && linkType === "PACKAGE" });
  const { data: worldsData } = useQuery({ queryKey: ["worlds", "manage"], queryFn: queries.worldsManage, enabled: open && linkType === "WORLD" });
  const { data: audienceOptions } = useQuery({
    queryKey: ["notification-audience-options"],
    queryFn: queries.notificationAudienceOptions,
    enabled: open,
    staleTime: 5 * 60_000,
  });
  const { data: usersData, isFetching: usersLoading } = useQuery({
    queryKey: ["users", "notify-target", debouncedUserSearch],
    queryFn: () => queries.users({ page: 1, limit: 30, role: "CUSTOMER", search: debouncedUserSearch || undefined }),
    enabled: open && audienceKind === "USER",
  });
  const { data: testDevices } = useQuery({
    queryKey: ["notification-test-devices"],
    queryFn: queries.notificationTestDevices,
    enabled: open,
  });

  const categories = useMemo(() => flattenCategories(asArray(categoriesData)), [categoriesData]);
  const brands = useMemo(() => asArray(brandsData), [brandsData]);

  const linkOptions = useMemo<LinkOption[]>(() => {
    let rows: any[] = [];
    if (linkType === "PRODUCT") rows = asArray(productsData);
    if (linkType === "CATEGORY") rows = categories;
    if (linkType === "BRAND") rows = brands;
    if (linkType === "PACKAGE") rows = asArray(packagesData);
    if (linkType === "WORLD") rows = asArray(worldsData);
    return rows.map((row) => ({
      value: String(row.id),
      label: String(row.label ?? row.name ?? row.nameAr ?? row.slug ?? ""),
      thumb: entityThumb(linkType, row),
    }));
  }, [linkType, productsData, categories, brands, packagesData, worldsData]);

  const selectedLink = linkOptions.find((o) => o.value === values.linkId);
  const previewImage = values.imageUrl || (values.autoImage !== false ? selectedLink?.thumb : null);
  const previewLinkLabel =
    linkType === "OFFERS" ? "العروض" : selectedLink?.label ?? (linkType === "EXTERNAL_URL" ? values.externalUrl : null);

  const userOptions = useMemo(
    () =>
      asArray(usersData).map((u: any) => ({
        value: u.id,
        label: [u.name, u.phone || u.email].filter(Boolean).join(" · ") || u.id,
      })),
    [usersData],
  );

  // ---------------- الجمهور
  const audience = useMemo(() => {
    const kind = audienceKind === "USER" ? ((values.userIds?.length ?? 0) > 1 ? "USERS" : "USER") : audienceKind;
    const a: any = { kind };
    if (values.platform && values.platform !== "all") a.platform = values.platform;
    if (audienceKind === "USER") a.userIds = values.userIds ?? [];
    if (audienceKind === "SEGMENT") {
      for (const k of ["governorates", "brandIds", "categoryIds", "worldIds"]) if (values[k]?.length) a[k] = values[k];
      for (const k of ["orderedWithinDays", "inactiveDays", "minOrders", "registeredWithinDays"]) if (values[k]) a[k] = values[k];
      if (values.includeWishlist) a.includeWishlist = true;
      if (values.neverOrdered) a.neverOrdered = true;
    }
    return a;
  }, [audienceKind, values]);
  const audienceKey = JSON.stringify(audience);
  const debouncedAudienceKey = useDebounced(audienceKey, 500);
  const audienceValid = audienceKind !== "USER" || (values.userIds?.length ?? 0) > 0;

  const { data: estimate, isFetching: estimating, error: estimateError } = useQuery({
    queryKey: ["notification-audience-preview", debouncedAudienceKey],
    queryFn: () => mutations.previewNotificationAudience(JSON.parse(debouncedAudienceKey)),
    enabled: open && audienceValid,
  });

  // ---------------- الإرسال
  const buildPayload = (v: any) => {
    const rawImage = (v.imageUrl || previewImage || "").trim();
    let imageUrl = rawImage || undefined;
    if (imageUrl && !/^https?:\/\//i.test(imageUrl)) {
      const abs = mediaPreviewUrl({ originalUrl: imageUrl } as any) || mediaUrl(imageUrl);
      imageUrl = abs || imageUrl;
      if (imageUrl.startsWith("/")) imageUrl = `https://deemaalhayat.com${imageUrl}`;
    }
    const lt = v.linkType ?? "NONE";
    return {
      type: v.type,
      title: v.title?.trim(),
      body: v.body?.trim(),
      linkType: lt,
      linkId: lt !== "NONE" && lt !== "EXTERNAL_URL" && lt !== "OFFERS" ? v.linkId : undefined,
      externalUrl: lt === "EXTERNAL_URL" ? v.externalUrl : undefined,
      imageUrl,
    };
  };

  const done = () => {
    qc.invalidateQueries({ queryKey: ["notifications"] });
    qc.invalidateQueries({ queryKey: ["notification-stats"] });
  };

  const create = useMutation({
    mutationFn: mutations.createNotification,
    onSuccess: (r: any) => {
      const s = r?.pushStatus;
      if (s === "SCHEDULED") message.success(`جُدول الإرسال: ${dayjs(r.scheduledAt).format("YYYY/MM/DD HH:mm")}`);
      else if (s === "SENT") message.success(`أُرسل — وصل ${r.sentCount} جهاز`);
      else if (s === "PARTIAL") message.warning(`أُرسل جزئياً — ${r.sentCount} نجح، ${r.failedCount} فشل (يمكن إعادة المحاولة من السجل)`);
      else if (s === "FAILED") message.error(`فشل الإرسال: ${r.lastError ?? "راجعي السجل"}`);
      else if (s === "SKIPPED") message.warning(r.lastError ?? "حُفظ داخل التطبيق فقط");
      else message.success("تم");
      done();
      onClose();
    },
    onError: (e) => message.error(apiErrorMessage(e)),
  });

  const test = useMutation({
    mutationFn: mutations.testNotification,
    onSuccess: (r: any) => {
      if (r?.pushStatus === "SENT") message.success(`وصل التجريبي إلى ${r.sentCount} جهاز`);
      else message.error(`لم يصل: ${r?.lastError ?? r?.pushStatus}`);
      done();
    },
    onError: (e) => message.error(apiErrorMessage(e)),
  });

  const onTest = async (dryRun = false) => {
    try {
      const v = await form.validateFields(["title", "body", "linkId", "externalUrl"]);
      test.mutate({ ...buildPayload({ ...form.getFieldsValue(true), ...v }), deviceTokenIds: testDeviceIds.length ? testDeviceIds : undefined, dryRun });
    } catch {
      /* الحقول تعرض أخطاءها */
    }
  };

  const onFinish = (v: any) => {
    const scheduledAt: Dayjs | undefined = v.schedule ? v.scheduledAt : undefined;
    if (v.schedule && (!scheduledAt || scheduledAt.isBefore(dayjs().add(1, "minute")))) {
      message.error("اختاري وقت جدولة بعد دقيقة على الأقل من الآن");
      return;
    }
    const payload = {
      ...buildPayload(v),
      audience,
      sendPush: v.sendPush !== false,
      scheduledAt: scheduledAt ? scheduledAt.toISOString() : undefined,
    };
    const devices = estimate?.devices ?? 0;
    const who = estimate?.label ?? "";
    const when = scheduledAt ? `في ${scheduledAt.format("YYYY/MM/DD HH:mm")}` : "الآن";
    Modal.confirm({
      title: scheduledAt ? "تأكيد الجدولة" : "تأكيد الإرسال",
      content: (
        <div>
          <div>الجمهور: {who}</div>
          <div>
            {payload.sendPush ? `Push إلى ${devices} جهاز ${when}` : "داخل التطبيق فقط (بلا Push)"}
            {estimate?.users != null ? ` (${estimate.users} عميل)` : ""}
          </div>
        </div>
      ),
      okText: scheduledAt ? "جدولة" : "إرسال",
      cancelText: "رجوع",
      onOk: () => create.mutateAsync(payload),
    });
  };

  const myDevices = asArray(testDevices).filter((d: any) => d.mine);

  return (
    <Modal
      title={initial ? "إشعار جديد (منسوخ)" : "إشعار جديد"}
      open={open}
      onCancel={onClose}
      width={1080}
      destroyOnClose
      footer={
        <Space wrap style={{ justifyContent: "space-between", width: "100%" }}>
          <Space wrap>
            <Select
              mode="multiple"
              allowClear
              style={{ minWidth: 260 }}
              placeholder={myDevices.length ? "جهازي (افتراضي)" : "اختاري جهاز إدارة للتجربة"}
              value={testDeviceIds}
              onChange={setTestDeviceIds}
              options={asArray(testDevices).map((d: any) => ({
                value: d.id,
                label: `${d.user?.name || d.user?.email || "موظف"} · ${d.platform === "ios" ? "آيفون" : "أندرويد"} …${d.tokenTail}`,
              }))}
              notFoundContent="لا أجهزة إدارة مسجّلة — سجّلي الدخول بحساب الإدارة في تطبيق المتجر على هاتفك"
            />
            <Button onClick={() => onTest(false)} loading={test.isPending}>
              إرسال تجريبي
            </Button>
          </Space>
          <Space>
            <Button onClick={onClose}>إلغاء</Button>
            <Button type="primary" onClick={() => form.submit()} loading={create.isPending} disabled={!audienceValid}>
              {values.schedule ? "جدولة" : "إرسال"}
            </Button>
          </Space>
        </Space>
      }
    >
      <Row gutter={20}>
        <Col xs={24} md={14}>
          <Form
            layout="vertical"
            form={form}
            onFinish={onFinish}
            initialValues={{
              type: "OFFER",
              audienceKind: "ALL",
              platform: "all",
              linkType: "NONE",
              sendPush: true,
              autoImage: true,
              schedule: false,
            }}
          >
            <Typography.Title level={5} style={{ marginTop: 0 }}>
              المحتوى
            </Typography.Title>
            <Row gutter={12}>
              <Col span={8}>
                <Form.Item name="type" label="النوع" rules={[{ required: true }]}>
                  <Select options={TYPES} />
                </Form.Item>
              </Col>
              <Col span={16}>
                <Form.Item name="title" label="العنوان" rules={[{ required: true, whitespace: true, max: 80 }]}>
                  <Input showCount maxLength={80} placeholder="مثال: خصم 30% على L'Oreal" />
                </Form.Item>
              </Col>
            </Row>
            <Form.Item name="body" label="النص" rules={[{ required: true, whitespace: true, max: 240 }]}>
              <Input.TextArea rows={3} showCount maxLength={240} placeholder="النص الذي يظهر على الهاتف" />
            </Form.Item>

            <Row gutter={12}>
              <Col span={10}>
                <Form.Item name="linkType" label="عند اللمس يفتح">
                  <Select
                    options={LINK_TYPES}
                    onChange={() => {
                      form.setFieldValue("linkId", undefined);
                      if (form.getFieldValue("autoImage") !== false) form.setFieldValue("imageUrl", undefined);
                    }}
                  />
                </Form.Item>
              </Col>
              <Col span={14}>
                {linkType !== "NONE" && linkType !== "EXTERNAL_URL" && linkType !== "OFFERS" && (
                  <Form.Item name="linkId" label="اختيار" rules={[{ required: true, message: "اختاري الوجهة" }]}>
                    <SmartSelect
                      showSearch
                      optionFilterProp="label"
                      placeholder="ابحث واختر..."
                      options={linkOptions}
                      {...(linkType === "PRODUCT"
                        ? { filterOption: false, onSearch: setProductSearch, notFoundContent: productsLoading ? <Spin size="small" /> : "لا نتائج" }
                        : {})}
                      optionRender={(opt: any) => (
                        <Space>
                          {opt.data.thumb ? (
                            <img src={opt.data.thumb} alt="" width={28} height={28} style={{ borderRadius: 6, objectFit: "cover" }} />
                          ) : null}
                          <span>{opt.label}</span>
                        </Space>
                      )}
                    />
                  </Form.Item>
                )}
                {linkType === "EXTERNAL_URL" && (
                  <Form.Item
                    name="externalUrl"
                    label="الرابط"
                    rules={[{ required: true, type: "url", message: "رابط كامل يبدأ بـ https://" }]}
                    extra="روابط deemaalhayat.com تفتح داخل التطبيق (منتج، قسم، بحث…). غيرها يفتح المتصفح."
                  >
                    <Input placeholder="https://deemaalhayat.com/..." dir="ltr" />
                  </Form.Item>
                )}
              </Col>
            </Row>

            <Row gutter={12} align="middle">
              <Col span={8}>
                <Form.Item name="autoImage" label="صورة من الوجهة" valuePropName="checked">
                  <Switch checkedChildren="تلقائي" unCheckedChildren="يدوي" />
                </Form.Item>
              </Col>
              <Col span={16}>
                <Form.Item name="imageUrl" label="صورة (اختياري)">
                  <Input placeholder="رابط الصورة أو من المكتبة" allowClear dir="ltr" />
                </Form.Item>
              </Col>
            </Row>
            <Form.Item style={{ marginTop: -8 }}>
              <MediaPicker
                purpose="GENERAL"
                onPickUrl={(url) => {
                  if (url) {
                    form.setFieldValue("imageUrl", url);
                    form.setFieldValue("autoImage", false);
                  }
                }}
              />
            </Form.Item>

            <Divider style={{ margin: "8px 0 12px" }} />
            <Typography.Title level={5} style={{ marginTop: 0 }}>
              الجمهور
            </Typography.Title>
            <Form.Item name="audienceKind">
              <Radio.Group>
                <Space direction="vertical">
                  {AUDIENCE_KINDS.map((k) => (
                    <Radio key={k.value} value={k.value}>
                      <b>{k.label}</b> <Typography.Text type="secondary">— {k.hint}</Typography.Text>
                    </Radio>
                  ))}
                </Space>
              </Radio.Group>
            </Form.Item>

            {audienceKind === "USER" && (
              <Form.Item name="userIds" label="العملاء" rules={[{ required: true, message: "اختاري عميلاً" }]}>
                <Select
                  mode="multiple"
                  showSearch
                  filterOption={false}
                  onSearch={setUserSearch}
                  options={userOptions}
                  placeholder="اكتبي الاسم أو رقم الهاتف"
                  notFoundContent={usersLoading ? <Spin size="small" /> : "لا نتائج"}
                />
              </Form.Item>
            )}

            {audienceKind === "SEGMENT" && (
              <Card size="small" style={{ marginBottom: 12, background: "#fafafa" }}>
                <Typography.Paragraph type="secondary" style={{ marginBottom: 8 }}>
                  الشروط تُجمع معاً (و). اتركي الحقل فارغاً لتجاهله.
                </Typography.Paragraph>
                <Row gutter={12}>
                  <Col span={12}>
                    <Form.Item name="governorates" label="المدينة / المحافظة">
                      <Select
                        mode="multiple"
                        allowClear
                        options={asArray(audienceOptions?.governorates).map((g: any) => ({
                          value: g.name,
                          label: `${g.name} (${g.customers})`,
                        }))}
                      />
                    </Form.Item>
                  </Col>
                  <Col span={12}>
                    <Form.Item name="worldIds" label="عالم (اشترت منه)">
                      <Select
                        mode="multiple"
                        allowClear
                        optionFilterProp="label"
                        options={asArray(audienceOptions?.worlds).map((w: any) => ({ value: w.id, label: w.nameAr }))}
                      />
                    </Form.Item>
                  </Col>
                  <Col span={12}>
                    <Form.Item name="brandIds" label="براند (اشترت منه)">
                      <SmartSelect
                        mode="multiple"
                        allowClear
                        showSearch
                        optionFilterProp="label"
                        options={brands.map((b: any) => ({ value: b.id, label: b.name }))}
                      />
                    </Form.Item>
                  </Col>
                  <Col span={12}>
                    <Form.Item name="categoryIds" label="قسم (اشترت منه، مع فروعه)">
                      <SmartSelect
                        mode="multiple"
                        allowClear
                        showSearch
                        optionFilterProp="label"
                        options={categories.map((c: any) => ({ value: c.id, label: c.label }))}
                      />
                    </Form.Item>
                  </Col>
                </Row>
                <Form.Item name="includeWishlist" valuePropName="checked" style={{ marginTop: -8 }}>
                  <Checkbox>يشمل البراند/القسم/العالم في المفضلة أيضاً (لا الشراء فقط)</Checkbox>
                </Form.Item>
                <Row gutter={12}>
                  <Col span={8}>
                    <Form.Item name="orderedWithinDays" label="طلبت خلال (يوم)">
                      <InputNumber min={1} style={{ width: "100%" }} placeholder="30" />
                    </Form.Item>
                  </Col>
                  <Col span={8}>
                    <Form.Item name="inactiveDays" label="بلا طلب منذ (يوم)">
                      <InputNumber min={1} style={{ width: "100%" }} placeholder="60" />
                    </Form.Item>
                  </Col>
                  <Col span={8}>
                    <Form.Item name="minOrders" label="عدد طلبات على الأقل">
                      <InputNumber min={1} style={{ width: "100%" }} placeholder="3" />
                    </Form.Item>
                  </Col>
                  <Col span={8}>
                    <Form.Item name="registeredWithinDays" label="سجّلت خلال (يوم)">
                      <InputNumber min={1} style={{ width: "100%" }} />
                    </Form.Item>
                  </Col>
                  <Col span={16}>
                    <Form.Item name="neverOrdered" valuePropName="checked" label=" ">
                      <Checkbox>لم تطلب أبداً</Checkbox>
                    </Form.Item>
                  </Col>
                </Row>
              </Card>
            )}

            <Form.Item name="platform" label="الأجهزة">
              <Radio.Group
                optionType="button"
                options={[
                  { value: "all", label: "الكل" },
                  { value: "android", label: "أندرويد" },
                  { value: "ios", label: "آيفون" },
                ]}
              />
            </Form.Item>

            <Divider style={{ margin: "8px 0 12px" }} />
            <Row gutter={12}>
              <Col span={10}>
                <Form.Item name="sendPush" label="Push للهاتف" valuePropName="checked">
                  <Switch checkedChildren="نعم" unCheckedChildren="داخل التطبيق فقط" />
                </Form.Item>
              </Col>
              <Col span={6}>
                <Form.Item name="schedule" label="جدولة" valuePropName="checked">
                  <Switch />
                </Form.Item>
              </Col>
              <Col span={8}>
                {values.schedule && (
                  <Form.Item name="scheduledAt" label="وقت الإرسال (بتوقيتك)" rules={[{ required: true, message: "اختاري الوقت" }]}>
                    <DatePicker
                      showTime={{ format: "HH:mm" }}
                      format="YYYY/MM/DD HH:mm"
                      style={{ width: "100%" }}
                      disabledDate={(d) => d && d.isBefore(dayjs().startOf("day"))}
                    />
                  </Form.Item>
                )}
              </Col>
            </Row>
          </Form>
        </Col>

        <Col xs={24} md={10}>
          <div style={{ position: "sticky", top: 0 }}>
            <Typography.Text type="secondary" style={{ display: "block", marginBottom: 8 }}>
              معاينة على الهاتف
            </Typography.Text>
            <PhonePreview
              title={values.title}
              body={values.body}
              imageUrl={previewImage}
              linkType={linkType}
              linkLabel={previewLinkLabel}
            />

            <Card size="small" style={{ marginTop: 16 }} title="سيصل إلى">
              {!audienceValid ? (
                <Typography.Text type="secondary">اختاري العملاء أولاً</Typography.Text>
              ) : estimating && !estimate ? (
                <Spin size="small" />
              ) : estimateError ? (
                <Alert type="error" showIcon message={apiErrorMessage(estimateError)} />
              ) : estimate ? (
                <Space direction="vertical" size={4} style={{ width: "100%" }}>
                  <Typography.Text>{estimate.label}</Typography.Text>
                  <Space wrap>
                    <Tag color="blue" style={{ fontSize: 14, padding: "2px 10px" }}>
                      {estimate.devices} جهاز {estimating ? "…" : ""}
                    </Tag>
                    <Tag>أندرويد {estimate.android}</Tag>
                    <Tag>آيفون {estimate.ios}</Tag>
                  </Space>
                  {estimate.users != null && (
                    <Typography.Text type="secondary">
                      {estimate.users} عميل — منهم {estimate.usersWithDevice} لديهم جهاز مسجّل (الباقون يرونه داخل التطبيق فقط)
                    </Typography.Text>
                  )}
                  {estimate.devices === 0 && (
                    <Alert type="warning" showIcon message="لا أجهزة لهذا الجمهور — لن يصل Push لأحد" />
                  )}
                </Space>
              ) : null}
            </Card>
          </div>
        </Col>
      </Row>
    </Modal>
  );
}
