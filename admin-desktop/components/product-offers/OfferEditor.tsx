"use client";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Alert,
  Button,
  Card,
  Col,
  Collapse,
  DatePicker,
  Drawer,
  Form,
  Image,
  Input,
  InputNumber,
  Radio,
  Row,
  Select,
  Space,
  Spin,
  Switch,
  TreeSelect,
  Typography,
  message,
} from "antd";
import dayjs, { type Dayjs } from "dayjs";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { mutations, queries } from "@/lib/queries";
import { OfferEvaluation } from "./OfferEvaluation";
import { type DiscountType, type Evaluation, type OfferDetail, type ProductLabel, fmt, parseBarcodes } from "./types";

const { RangePicker } = DatePicker;
const { Text } = Typography;

type FormValues = {
  name: string;
  label?: string;
  notes?: string;
  discountType: DiscountType;
  discountValue: number;
  maxDiscount?: number | null;
  roundTo: number;
  priority: number;
  minBasePrice?: number | null;
  range: [Dayjs, Dayjs];
  isActive: boolean;
  allProducts: boolean;
  brandIds: string[];
  categoryIds: string[];
  productIds: string[];
  barcodesText: string;
  excludeProductIds: string[];
  excludeBrandIds: string[];
};

const errorText = (e: any) => {
  const m = e?.response?.data?.message ?? e?.message ?? "تعذّر الحفظ";
  return Array.isArray(m) ? m.join("، ") : String(m);
};

const toBody = (v: FormValues) => ({
  name: (v.name ?? "").trim(),
  label: v.label?.trim() || null,
  notes: v.notes ?? "",
  discountType: v.discountType,
  discountValue: v.discountValue,
  maxDiscount: v.discountType === "PERCENT" && v.maxDiscount ? v.maxDiscount : null,
  roundTo: v.roundTo ?? 0,
  priority: v.priority ?? 0,
  minBasePrice: v.minBasePrice ?? 0,
  startsAt: v.range?.[0]?.toISOString(),
  endsAt: v.range?.[1]?.toISOString(),
  isActive: v.isActive,
  allProducts: v.allProducts,
  brandIds: v.allProducts ? [] : v.brandIds ?? [],
  categoryIds: v.allProducts ? [] : v.categoryIds ?? [],
  productIds: v.allProducts ? [] : v.productIds ?? [],
  barcodes: v.allProducts ? [] : parseBarcodes(v.barcodesText ?? ""),
  excludeProductIds: v.excludeProductIds ?? [],
  excludeBrandIds: v.excludeBrandIds ?? [],
});

/** اختيار منتجات بالبحث (اسم أو باركود) مع صورة وسعر. */
function ProductPicker({
  value,
  onChange,
  known,
  placeholder,
}: {
  value?: string[];
  onChange?: (v: string[]) => void;
  known: Map<string, ProductLabel>;
  placeholder: string;
}) {
  const [term, setTerm] = useState("");
  const [debounced, setDebounced] = useState("");
  const [, force] = useState(0);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(term.trim()), 300);
    return () => clearTimeout(t);
  }, [term]);
  const search = useQuery<ProductLabel[]>({
    queryKey: ["offer-product-search", debounced],
    queryFn: () => queries.offerProductSearch(debounced),
    enabled: debounced.length >= 2,
  });
  useEffect(() => {
    if (!search.data?.length) return;
    for (const p of search.data) known.set(p.id, p);
    force((n) => n + 1);
  }, [search.data, known]);

  const ids = new Set([...(value ?? []), ...(search.data ?? []).map((p) => p.id)]);
  const options = [...ids].map((id) => {
    const p = known.get(id);
    return {
      value: id,
      label: p ? p.name : id,
      p,
    };
  });

  return (
    <Select
      mode="multiple"
      showSearch
      filterOption={false}
      onSearch={setTerm}
      searchValue={term}
      value={value}
      onChange={(v) => {
        onChange?.(v);
        setTerm("");
      }}
      placeholder={placeholder}
      notFoundContent={search.isFetching ? <Spin size="small" /> : debounced.length >= 2 ? "لا نتائج" : "اكتبي اسم المنتج أو الباركود"}
      options={options}
      optionRender={(o) => {
        const p = (o.data as any).p as ProductLabel | undefined;
        if (!p) return o.label;
        return (
          <Space size={8}>
            {p.image ? (
              <Image src={p.image} width={32} height={32} preview={false} style={{ objectFit: "contain", borderRadius: 4 }} />
            ) : (
              <div style={{ width: 32, height: 32, background: "#f3f3f3", borderRadius: 4 }} />
            )}
            <div style={{ lineHeight: 1.25 }}>
              <div>{p.name}</div>
              <Text type="secondary" style={{ fontSize: 12 }}>
                {p.brand ?? ""} · {fmt(Math.max(p.originalPrice, p.price))} د.ع{p.isActive ? "" : " · موقوف"}
              </Text>
            </div>
          </Space>
        );
      }}
      style={{ width: "100%" }}
      maxTagCount="responsive"
    />
  );
}

const DURATIONS: { label: string; range: () => [Dayjs, Dayjs] }[] = [
  { label: "اليوم", range: () => [dayjs(), dayjs().endOf("day")] },
  { label: "3 أيام", range: () => [dayjs(), dayjs().add(2, "day").endOf("day")] },
  { label: "أسبوع", range: () => [dayjs(), dayjs().add(6, "day").endOf("day")] },
  { label: "حتى نهاية الشهر", range: () => [dayjs(), dayjs().endOf("month")] },
  { label: "شهر", range: () => [dayjs(), dayjs().add(1, "month").endOf("day")] },
];

export function OfferEditor({
  open,
  offerId,
  onClose,
  onSaved,
}: {
  open: boolean;
  /** null = عرض جديد */
  offerId: string | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form] = Form.useForm<FormValues>();
  const known = useRef(new Map<string, ProductLabel>()).current;
  const [evaluation, setEvaluation] = useState<Evaluation | null>(null);
  const [tick, setTick] = useState(0);

  const detail = useQuery<OfferDetail>({
    queryKey: ["product-offer", offerId],
    queryFn: () => queries.productOffer(offerId!),
    enabled: open && !!offerId,
  });
  const brands = useQuery<any>({ queryKey: ["brands-all-offers"], queryFn: () => queries.brands(), enabled: open, staleTime: 300_000 });
  const cats = useQuery<any>({ queryKey: ["categories-full"], queryFn: queries.categoriesFull, enabled: open, staleTime: 300_000 });

  const brandOptions = useMemo(() => {
    const list: any[] = Array.isArray(brands.data) ? brands.data : (brands.data?.items ?? brands.data?.data ?? []);
    return list.map((b) => ({ value: b.id, label: b.nameAr || b.name }));
  }, [brands.data]);
  const treeData = useMemo(() => {
    const map = (c: any): any => ({ title: c.nameAr || c.name, value: c.id, key: c.id, children: (c.children ?? []).map(map) });
    const list: any[] = Array.isArray(cats.data) ? cats.data : (cats.data?.items ?? []);
    return list.map(map);
  }, [cats.data]);

  // تعبئة النموذج
  useEffect(() => {
    if (!open) return;
    setEvaluation(null);
    if (!offerId) {
      form.resetFields();
      form.setFieldsValue({
        name: "",
        discountType: "PERCENT",
        discountValue: 20,
        roundTo: 250,
        priority: 0,
        range: [dayjs(), dayjs().add(6, "day").endOf("day")],
        isActive: true,
        allProducts: false,
        brandIds: [],
        categoryIds: [],
        productIds: [],
        barcodesText: "",
        excludeProductIds: [],
        excludeBrandIds: [],
      });
      setTick((n) => n + 1);
      return;
    }
    const d = detail.data;
    if (!d) return;
    for (const p of [...(d.pickedProducts ?? []), ...(d.excludedProducts ?? [])]) known.set(p.id, p);
    form.setFieldsValue({
      name: d.name,
      label: d.label ?? "",
      notes: d.notes ?? "",
      discountType: d.discountType,
      discountValue: d.discountValue || d.discountPercent,
      maxDiscount: d.maxDiscount,
      roundTo: d.roundTo,
      priority: d.priority,
      minBasePrice: d.minBasePrice || null,
      range: [dayjs(d.startsAt), dayjs(d.endsAt)],
      isActive: d.isActive,
      allProducts: d.allProducts,
      brandIds: d.brandIds,
      categoryIds: d.categoryIds,
      productIds: d.productIds,
      barcodesText: d.barcodes.join("\n"),
      excludeProductIds: d.excludeProductIds,
      excludeBrandIds: d.excludeBrandIds,
    });
    setEvaluation({ summary: d.summary, missingBarcodes: d.missingBarcodes, products: d.products, truncated: d.truncated });
  }, [open, offerId, detail.data, form, known]);

  // المعاينة الحيّة
  const preview = useMutation({
    mutationFn: (body: any) => mutations.previewProductOffer(body),
    onSuccess: (data: Evaluation) => setEvaluation(data),
  });
  const runPreview = preview.mutate;
  useEffect(() => {
    if (!open || tick === 0) return;
    const t = setTimeout(() => {
      const v = form.getFieldsValue(true) as FormValues;
      if (!v.discountType || !v.discountValue || !v.range?.[0] || !v.range?.[1]) return;
      runPreview({ ...toBody(v), name: v.name || "معاينة", offerId: offerId ?? undefined });
    }, 650);
    return () => clearTimeout(t);
  }, [tick, open, offerId, form, runPreview]);

  const save = useMutation({
    mutationFn: (v: FormValues) => {
      const body = toBody(v);
      return offerId ? mutations.updateProductOffer(offerId, body) : mutations.createProductOffer(body);
    },
    onSuccess: () => {
      message.success(offerId ? "حُدّث العرض وطُبّقت الأسعار" : "أُضيف العرض وطُبّقت الأسعار");
      onSaved();
    },
    onError: (e) => message.error(errorText(e)),
  });

  const discountType = Form.useWatch("discountType", form);
  const allProducts = Form.useWatch("allProducts", form);
  const barcodesText = Form.useWatch("barcodesText", form) ?? "";
  const discountValue = Form.useWatch("discountValue", form);
  const label = Form.useWatch("label", form);
  const name = Form.useWatch("name", form);
  const barcodeCount = useMemo(() => parseBarcodes(barcodesText).length, [barcodesText]);

  const onValuesChange = useCallback(() => setTick((n) => n + 1), []);

  const valueAddon = discountType === "PERCENT" ? "%" : "د.ع";
  const badgeText = label?.trim() || "";

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width="min(1280px, 100vw)"
      title={offerId ? "تعديل العرض" : "عرض جديد"}
      destroyOnHidden
      extra={
        <Space>
          <Button onClick={onClose}>إلغاء</Button>
          <Button type="primary" loading={save.isPending} onClick={() => form.submit()}>
            حفظ وتطبيق
          </Button>
        </Space>
      }
    >
      {offerId && detail.isLoading ? (
        <Spin />
      ) : (
        <Row gutter={20}>
          <Col xs={24} lg={11}>
            <Form form={form} layout="vertical" onFinish={(v) => save.mutate(v)} onValuesChange={onValuesChange} requiredMark={false}>
              <Card size="small" title="1 · العرض" style={{ marginBottom: 12 }}>
                <Form.Item name="name" label="اسم العرض (للإدارة)" rules={[{ required: true, message: "اكتبي اسم العرض" }]}>
                  <Input placeholder="الجمعة البيضاء — العناية 25%" />
                </Form.Item>
                <Row gutter={12}>
                  <Col span={14}>
                    <Form.Item name="label" label="شارة للزبونة (اختياري)" extra="تظهر على المنتج مع عدّاد انتهاء العرض">
                      <Input maxLength={40} placeholder="الجمعة البيضاء" />
                    </Form.Item>
                  </Col>
                  <Col span={10}>
                    <Form.Item name="isActive" label="مفعّل" valuePropName="checked">
                      <Switch />
                    </Form.Item>
                  </Col>
                </Row>
              </Card>

              <Card size="small" title="2 · الخصم" style={{ marginBottom: 12 }}>
                <Form.Item name="discountType" label="نوع الخصم">
                  <Radio.Group optionType="button" buttonStyle="solid">
                    <Radio.Button value="PERCENT">نسبة %</Radio.Button>
                    <Radio.Button value="AMOUNT">مبلغ يُطرح</Radio.Button>
                    <Radio.Button value="FIXED_PRICE">سعر ثابت</Radio.Button>
                  </Radio.Group>
                </Form.Item>
                <Text type="secondary" style={{ display: "block", marginTop: -12, marginBottom: 12, fontSize: 12 }}>
                  {discountType === "AMOUNT"
                    ? "يُطرح المبلغ من السعر الأصلي لكل منتج وكل تدرج."
                    : discountType === "FIXED_PRICE"
                      ? "كل منتج في النطاق يُباع بهذا السعر (إن كان أقل من سعره الأصلي)."
                      : "النسبة تُحسب من السعر الأصلي (قبل أي خصم من الكاشير)، لا فوقه."}
                </Text>
                <Row gutter={12}>
                  <Col span={12}>
                    <Form.Item
                      name="discountValue"
                      label={discountType === "PERCENT" ? "النسبة" : discountType === "AMOUNT" ? "المبلغ" : "السعر النهائي"}
                      rules={[{ required: true, message: "مطلوب" }]}
                    >
                      <InputNumber
                        min={1}
                        max={discountType === "PERCENT" ? 95 : undefined}
                        addonAfter={valueAddon}
                        style={{ width: "100%" }}
                        formatter={(v) => `${v ?? ""}`.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}
                        parser={(v) => Number(`${v ?? ""}`.replace(/,/g, "")) as any}
                      />
                    </Form.Item>
                  </Col>
                  <Col span={12}>
                    {discountType === "PERCENT" ? (
                      <Form.Item name="maxDiscount" label="سقف الخصم للقطعة (اختياري)">
                        <InputNumber min={0} step={1000} addonAfter="د.ع" style={{ width: "100%" }} placeholder="بلا سقف" />
                      </Form.Item>
                    ) : null}
                  </Col>
                </Row>
                {discountType === "PERCENT" && (
                  <Space wrap size={6} style={{ marginTop: -8, marginBottom: 12 }}>
                    {[10, 15, 20, 25, 30, 40, 50].map((n) => (
                      <Button
                        key={n}
                        size="small"
                        type={discountValue === n ? "primary" : "default"}
                        onClick={() => {
                          form.setFieldValue("discountValue", n);
                          onValuesChange();
                        }}
                      >
                        {n}%
                      </Button>
                    ))}
                  </Space>
                )}
                <Row gutter={12}>
                  <Col span={12}>
                    <Form.Item name="roundTo" label="تقريب السعر">
                      <Select
                        options={[
                          { value: 0, label: "بلا تقريب" },
                          { value: 250, label: "لأقرب 250" },
                          { value: 500, label: "لأقرب 500" },
                          { value: 1000, label: "لأقرب 1,000" },
                        ]}
                      />
                    </Form.Item>
                  </Col>
                  <Col span={12}>
                    <Form.Item name="minBasePrice" label="فقط للمنتجات التي سعرها من" extra="اختياري">
                      <InputNumber min={0} step={1000} addonAfter="د.ع" style={{ width: "100%" }} placeholder="أي سعر" />
                    </Form.Item>
                  </Col>
                </Row>
              </Card>

              <Card size="small" title="3 · على ماذا؟" style={{ marginBottom: 12 }}>
                <Form.Item name="allProducts" valuePropName="checked" style={{ marginBottom: 12 }}>
                  <Switch checkedChildren="كل المتجر" unCheckedChildren="نطاق محدد" />
                </Form.Item>
                {!allProducts && (
                  <>
                    <Text type="secondary" style={{ display: "block", marginBottom: 10, fontSize: 12 }}>
                      اختاري واحداً أو أكثر — العرض يشمل كل منتج يطابق أياً منها.
                    </Text>
                    <Form.Item name="brandIds" label="براندات كاملة">
                      <Select
                        mode="multiple"
                        showSearch
                        optionFilterProp="label"
                        options={brandOptions}
                        loading={brands.isLoading}
                        placeholder="ابحثي عن براند"
                        maxTagCount="responsive"
                      />
                    </Form.Item>
                    <Form.Item name="categoryIds" label="أقسام كاملة" extra="القسم يشمل كل أقسامه الفرعية">
                      <TreeSelect
                        treeData={treeData}
                        treeCheckable
                        showCheckedStrategy={TreeSelect.SHOW_PARENT}
                        treeNodeFilterProp="title"
                        showSearch
                        placeholder="اختاري قسماً"
                        loading={cats.isLoading}
                        maxTagCount="responsive"
                        style={{ width: "100%" }}
                      />
                    </Form.Item>
                    <Form.Item name="productIds" label="منتجات محددة">
                      <ProductPicker known={known} placeholder="ابحثي بالاسم أو الباركود" />
                    </Form.Item>
                    <Collapse
                      size="small"
                      items={[
                        {
                          key: "codes",
                          label: `لصق باركودات${barcodeCount ? ` (${barcodeCount})` : ""}`,
                          children: (
                            <Form.Item name="barcodesText" extra="باركود في كل سطر — يمكن لصق عمود من Excel. باركود التدرج يشمل منتجه." style={{ margin: 0 }}>
                              <Input.TextArea rows={6} dir="ltr" style={{ fontFamily: "monospace" }} />
                            </Form.Item>
                          ),
                        },
                      ]}
                    />
                  </>
                )}
                <Collapse
                  size="small"
                  style={{ marginTop: 12 }}
                  items={[
                    {
                      key: "ex",
                      label: "استثناءات",
                      children: (
                        <>
                          <Form.Item name="excludeBrandIds" label="استثناء براندات">
                            <Select mode="multiple" showSearch optionFilterProp="label" options={brandOptions} maxTagCount="responsive" />
                          </Form.Item>
                          <Form.Item name="excludeProductIds" label="استثناء منتجات" style={{ marginBottom: 0 }}>
                            <ProductPicker known={known} placeholder="منتجات لا يشملها العرض" />
                          </Form.Item>
                        </>
                      ),
                    },
                  ]}
                />
              </Card>

              <Card size="small" title="4 · المدة" style={{ marginBottom: 12 }}>
                <Space wrap size={6} style={{ marginBottom: 10 }}>
                  {DURATIONS.map((d) => (
                    <Button
                      key={d.label}
                      size="small"
                      onClick={() => {
                        form.setFieldValue("range", d.range());
                        onValuesChange();
                      }}
                    >
                      {d.label}
                    </Button>
                  ))}
                </Space>
                <Form.Item name="range" rules={[{ required: true, message: "حدّدي المدة" }]} style={{ marginBottom: 0 }}>
                  <RangePicker showTime={{ format: "HH:mm" }} format="YYYY/MM/DD HH:mm" style={{ width: "100%" }} />
                </Form.Item>
              </Card>

              <Collapse
                size="small"
                items={[
                  {
                    key: "adv",
                    label: "متقدم",
                    children: (
                      <>
                        <Form.Item
                          name="priority"
                          label="الأولوية عند التداخل"
                          extra="إن شمل عرضان نفس المنتج: الأعلى أولوية يُطبَّق، وعند التساوي الأرخص للزبونة."
                        >
                          <InputNumber min={-100} max={100} style={{ width: 140 }} />
                        </Form.Item>
                        <Form.Item name="notes" label="ملاحظات داخلية" style={{ marginBottom: 0 }}>
                          <Input.TextArea rows={2} />
                        </Form.Item>
                      </>
                    ),
                  },
                ]}
              />
            </Form>
          </Col>

          <Col xs={24} lg={13}>
            <div style={{ position: "sticky", top: 0 }}>
              <Card
                size="small"
                title={
                  <Space>
                    معاينة حيّة
                    {preview.isPending && <Spin size="small" />}
                  </Space>
                }
                extra={
                  <Space size={6}>
                    {badgeText ? (
                      <span style={{ background: "#c41d7f", color: "#fff", borderRadius: 999, padding: "2px 10px", fontSize: 12 }}>{badgeText}</span>
                    ) : null}
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      {name || ""}
                    </Text>
                  </Space>
                }
              >
                <Alert
                  type="info"
                  showIcon
                  style={{ marginBottom: 12 }}
                  message="العرض للتطبيق والمتجر فقط — لا يغيّر أسعار الكاشير، ويرجع السعر وحده عند انتهاء المدة أو إيقاف العرض. إن كان خصم الكاشير أكبر يبقى خصم الكاشير."
                />
                {preview.isError && <Alert type="error" showIcon style={{ marginBottom: 12 }} message={errorText(preview.error)} />}
                <OfferEvaluation data={evaluation} loading={preview.isPending && !evaluation} compact />
              </Card>
            </div>
          </Col>
        </Row>
      )}
    </Drawer>
  );
}
