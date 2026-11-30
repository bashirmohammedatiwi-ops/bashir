"use client";
import { Alert, Empty, Image, Segmented, Space, Statistic, Table, Tag, Tooltip, Typography } from "antd";
import { useMemo, useState } from "react";
import { type EvalRow, type Evaluation, fmt } from "./types";

const { Text } = Typography;

type Filter = "all" | "active" | "discounted" | "conflict" | "none";

/** ملخص العرض وجدول منتجاته: السعر الأصلي ← سعر العرض، والتعارض مع العروض الأخرى. */
export function OfferEvaluation({ data, loading, compact }: { data?: Evaluation | null; loading?: boolean; compact?: boolean }) {
  const [filter, setFilter] = useState<Filter>("all");
  const rows = useMemo(() => {
    const list = data?.products ?? [];
    switch (filter) {
      case "active":
        return list.filter((r) => r.isActive);
      case "discounted":
        return list.filter((r) => r.offerPrice != null && !r.rival?.wins && !r.posBetter);
      case "conflict":
        return list.filter((r) => r.rival);
      case "none":
        return list.filter((r) => r.offerPrice == null || r.posBetter);
      default:
        return list;
    }
  }, [data, filter]);

  if (!data && !loading) return <Empty description="اختاري نطاق العرض لتظهر المنتجات" />;
  const s = data?.summary;

  return (
    <Space direction="vertical" size={12} style={{ width: "100%" }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))", gap: 10 }}>
        <Statistic loading={loading} title="يشمل" value={s?.matched ?? 0} suffix="منتج" />
        <Statistic loading={loading} title="مفعّل في المتجر" value={s?.active ?? 0} />
        <Statistic loading={loading} title="متوفر" value={s?.inStock ?? 0} />
        <Statistic loading={loading} title="سيُخفَّض" value={s?.discounted ?? 0} valueStyle={{ color: "#c41d7f" }} />
        <Statistic loading={loading} title="متوسط الخصم" value={s?.avgPercent ?? 0} suffix="%" />
        <Statistic
          loading={loading}
          title="عليه عرض آخر"
          value={s?.conflicts ?? 0}
          valueStyle={{ color: s?.conflicts ? "#d46b08" : undefined }}
        />
      </div>

      {!!data?.missingBarcodes?.length && (
        <Alert
          type="warning"
          showIcon
          message={`${data.missingBarcodes.length} باركود غير موجود في المتجر — يُطبَّق عليه العرض تلقائياً إن أُضيف المنتج خلال المدة`}
          description={<Text copyable style={{ direction: "ltr", display: "block" }}>{data.missingBarcodes.join("  ")}</Text>}
        />
      )}

      <Segmented<Filter>
        value={filter}
        onChange={setFilter}
        options={[
          { value: "all", label: "الكل" },
          { value: "active", label: "المفعّل" },
          { value: "discounted", label: "المخفَّض" },
          { value: "conflict", label: "المتعارض" },
          { value: "none", label: "بلا تغيير" },
        ]}
      />

      <Table<EvalRow>
        rowKey="id"
        size="small"
        loading={loading}
        dataSource={rows}
        pagination={{ pageSize: compact ? 20 : 50, hideOnSinglePage: true, showSizeChanger: false }}
        scroll={{ x: 640 }}
        columns={[
          {
            title: "المنتج",
            render: (_, r) => (
              <Space size={8}>
                {r.image ? (
                  <Image src={r.image} width={36} height={36} style={{ objectFit: "contain", borderRadius: 6, background: "#fafafa" }} preview={false} />
                ) : (
                  <div style={{ width: 36, height: 36, borderRadius: 6, background: "#f3f3f3" }} />
                )}
                <div style={{ lineHeight: 1.3 }}>
                  <div>{r.name}</div>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    {r.brand ?? ""}
                    {r.shadesCount ? ` · ${r.shadesCount} تدرج` : ""}
                  </Text>
                </div>
              </Space>
            ),
          },
          {
            title: "الحالة",
            width: 105,
            render: (_, r) => (r.isActive ? <Tag color="green">مفعّل · {r.stock}</Tag> : <Tag>موقوف · {r.stock}</Tag>),
          },
          { title: "السعر الأصلي", width: 105, render: (_, r) => fmt(r.basePrice) },
          {
            title: "سعر العرض",
            width: 150,
            render: (_, r) =>
              r.offerPrice == null ? (
                <Tooltip title="العرض لا يخفّض سعر هذا المنتج (السعر صفر أو أقل من الحد الأدنى أو الخصم أكبر من السعر)">
                  <Text type="secondary">لا ينطبق</Text>
                </Tooltip>
              ) : (
                <Space size={4}>
                  <Text strong style={{ color: r.rival?.wins ? undefined : "#c41d7f" }} delete={!!r.rival?.wins}>
                    {fmt(r.offerPrice)}
                  </Text>
                  <Tag color="magenta" style={{ marginInlineEnd: 0 }}>
                    −{r.percent}%
                  </Tag>
                </Space>
              ),
          },
          {
            title: "",
            width: 150,
            render: (_, r) =>
              r.rival ? (
                <Tooltip title={r.rival.wins ? "العرض الآخر أقوى (أولوية أعلى أو سعر أرخص) فيبقى هو المطبّق" : "هذا العرض أقوى فيحل محل الآخر"}>
                  <Tag color={r.rival.wins ? "orange" : "gold"}>
                    {r.rival.wins ? "يغلبه" : "يغلب"}: {r.rival.name}
                  </Tag>
                </Tooltip>
              ) : r.posBetter ? (
                <Tooltip title="سعر الكاشير الحالي أرخص من سعر العرض، فيبقى كما هو">
                  <Tag>خصم الكاشير أكبر</Tag>
                </Tooltip>
              ) : r.applied ? (
                <Tag color="magenta">مطبّق الآن</Tag>
              ) : null,
          },
        ]}
      />
      {data?.truncated && <Text type="secondary">يُعرض أول 1500 منتج فقط — العرض يُطبّق على الكل.</Text>}
    </Space>
  );
}
