"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Card,
  Drawer,
  Input,
  Popconfirm,
  Progress,
  Segmented,
  Space,
  Spin,
  Statistic,
  Switch,
  Table,
  Tag,
  Tooltip,
  Typography,
  message,
} from "antd";
import dayjs from "dayjs";
import { useEffect, useMemo, useState } from "react";
import { mutations, queries } from "@/lib/queries";
import { OfferEditor } from "@/components/product-offers/OfferEditor";
import { OfferEvaluation } from "@/components/product-offers/OfferEvaluation";
import { type OfferDetail, type OfferRow, type OfferStatus, STATUS, discountText, fmt } from "@/components/product-offers/types";

const { Text } = Typography;

type Filter = "all" | OfferStatus;

const errorText = (e: any) => {
  const m = e?.response?.data?.message ?? e?.message ?? "تعذّر الحفظ";
  return Array.isArray(m) ? m.join("، ") : String(m);
};

function remaining(endsAt: string, now: number) {
  const ms = dayjs(endsAt).valueOf() - now;
  if (ms <= 0) return "انتهى";
  const d = Math.floor(ms / 86_400_000);
  const h = Math.floor((ms % 86_400_000) / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  if (d > 0) return `${d} يوم ${h} ساعة`;
  if (h > 0) return `${h} ساعة ${m} دقيقة`;
  return `${m} دقيقة`;
}

function ScopeChips({ r }: { r: OfferRow }) {
  if (r.allProducts)
    return (
      <Space size={4} wrap>
        <Tag color="purple">كل المتجر</Tag>
        {r.excludeBrandIds.length + r.excludeProductIds.length > 0 && (
          <Tag>استثناء {r.excludeBrandIds.length + r.excludeProductIds.length}</Tag>
        )}
      </Space>
    );
  return (
    <Space size={4} wrap>
      {r.brandIds.length > 0 && <Tag color="geekblue">{r.brandIds.length} براند</Tag>}
      {r.categoryIds.length > 0 && <Tag color="cyan">{r.categoryIds.length} قسم</Tag>}
      {r.productIds.length > 0 && <Tag color="gold">{r.productIds.length} منتج</Tag>}
      {r.barcodes.length > 0 && <Tag>{r.barcodes.length} باركود</Tag>}
      {r.excludeBrandIds.length + r.excludeProductIds.length > 0 && <Tag>استثناء {r.excludeBrandIds.length + r.excludeProductIds.length}</Tag>}
    </Space>
  );
}

export default function ProductOffersPage() {
  const qc = useQueryClient();
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [editor, setEditor] = useState<{ open: boolean; id: string | null }>({ open: false, id: null });
  const [detailId, setDetailId] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const list = useQuery<OfferRow[]>({ queryKey: ["product-offers"], queryFn: queries.productOffers });
  const detail = useQuery<OfferDetail>({
    queryKey: ["product-offer", detailId],
    queryFn: () => queries.productOffer(detailId!),
    enabled: !!detailId,
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["product-offers"] });
    qc.invalidateQueries({ queryKey: ["product-offer"] });
  };

  const toggle = useMutation({
    mutationFn: (r: OfferRow) => mutations.updateProductOffer(r.id, { isActive: !r.isActive }),
    onSuccess: (_, r) => {
      message.success(r.isActive ? "أُوقف العرض ورجعت الأسعار" : "فُعّل العرض");
      refresh();
    },
    onError: (e) => message.error(errorText(e)),
  });
  const remove = useMutation({
    mutationFn: (id: string) => mutations.deleteProductOffer(id),
    onSuccess: () => {
      message.success("حُذف العرض ورجعت الأسعار");
      refresh();
    },
    onError: (e) => message.error(errorText(e)),
  });
  const duplicate = useMutation({
    mutationFn: (id: string) => mutations.duplicateProductOffer(id),
    onSuccess: (o: any) => {
      message.success("نُسخ العرض (موقوف) — عدّلي المدة ثم فعّليه");
      refresh();
      if (o?.id) setEditor({ open: true, id: o.id });
    },
    onError: (e) => message.error(errorText(e)),
  });
  const reconcile = useMutation({
    mutationFn: () => mutations.reconcileProductOffers(),
    onSuccess: (r: any) => {
      message.success(`طُبّقت العروض: ${r?.applied ?? 0} منتج تحدّث، ${r?.restored ?? 0} رجع سعره`);
      refresh();
    },
    onError: (e) => message.error(errorText(e)),
  });

  const rows = list.data ?? [];
  const stats = useMemo(() => {
    const live = rows.filter((r) => r.status === "live");
    return {
      live: live.length,
      scheduled: rows.filter((r) => r.status === "scheduled").length,
      applied: live.reduce((s, r) => s + r.appliedProducts, 0),
      endingSoon: live.filter((r) => dayjs(r.endsAt).valueOf() - now < 86_400_000).length,
    };
  }, [rows, now]);

  const shown = useMemo(() => {
    const q = search.trim();
    return rows
      .filter((r) => filter === "all" || r.status === filter)
      .filter((r) => !q || r.name.includes(q) || (r.label ?? "").includes(q))
      .sort((a, b) => {
        const order: Record<OfferStatus, number> = { live: 0, scheduled: 1, paused: 2, ended: 3 };
        return order[a.status] - order[b.status] || dayjs(b.startsAt).valueOf() - dayjs(a.startsAt).valueOf();
      });
  }, [rows, filter, search]);

  const count = (s: OfferStatus) => rows.filter((r) => r.status === s).length;

  return (
    <Space direction="vertical" size={16} style={{ width: "100%" }}>
      <Card>
        <Space style={{ width: "100%", justifyContent: "space-between" }} wrap align="start">
          <div>
            <Typography.Title level={4} style={{ margin: 0 }}>
              عروض الخصم
            </Typography.Title>
            <Text type="secondary">
              خصم مؤقت للتطبيق والمتجر فقط (لا يصل للكاشير): على كل المتجر أو براند أو قسم أو منتجات محددة — نسبة أو مبلغ من السعر
              الأصلي أو سعر ثابت. يرجع السعر وحده عند انتهاء المدة.
            </Text>
          </div>
          <Space>
            <Tooltip title="العروض تُطبّق تلقائياً كل دقيقتين وبعد كل رفع من الكاشير — هذا يطبّقها الآن">
              <Button loading={reconcile.isPending} onClick={() => reconcile.mutate()}>
                تطبيق الآن
              </Button>
            </Tooltip>
            <Button type="primary" size="large" onClick={() => setEditor({ open: true, id: null })}>
              + عرض جديد
            </Button>
          </Space>
        </Space>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12, marginTop: 16 }}>
          <Statistic title="عروض سارية الآن" value={stats.live} valueStyle={{ color: "#389e0d" }} />
          <Statistic title="منتجات مخفّضة الآن" value={stats.applied} valueStyle={{ color: "#c41d7f" }} />
          <Statistic title="مجدولة" value={stats.scheduled} />
          <Statistic title="تنتهي خلال 24 ساعة" value={stats.endingSoon} valueStyle={{ color: stats.endingSoon ? "#d46b08" : undefined }} />
        </div>
      </Card>

      <Card>
        <Space style={{ width: "100%", justifyContent: "space-between", marginBottom: 12 }} wrap>
          <Segmented<Filter>
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: `الكل (${rows.length})` },
              { value: "live", label: `ساري (${count("live")})` },
              { value: "scheduled", label: `مجدول (${count("scheduled")})` },
              { value: "paused", label: `موقوف (${count("paused")})` },
              { value: "ended", label: `منتهٍ (${count("ended")})` },
            ]}
          />
          <Input.Search allowClear placeholder="بحث باسم العرض" value={search} onChange={(e) => setSearch(e.target.value)} style={{ width: 240 }} />
        </Space>
        <Table<OfferRow>
          rowKey="id"
          loading={list.isLoading}
          dataSource={shown}
          pagination={{ pageSize: 30, hideOnSinglePage: true }}
          scroll={{ x: 1100 }}
          columns={[
            {
              title: "العرض",
              render: (_, r) => (
                <div style={{ lineHeight: 1.4 }}>
                  <a onClick={() => setDetailId(r.id)} style={{ fontWeight: 600 }}>
                    {r.name}
                  </a>
                  {r.label ? (
                    <div>
                      <Tag color="magenta" style={{ marginTop: 4 }}>
                        {r.label}
                      </Tag>
                    </div>
                  ) : null}
                </div>
              ),
            },
            {
              title: "الخصم",
              width: 150,
              render: (_, r) => (
                <Tag color="magenta" style={{ fontSize: 13, padding: "2px 8px" }}>
                  {discountText(r)}
                </Tag>
              ),
            },
            { title: "النطاق", width: 190, render: (_, r) => <ScopeChips r={r} /> },
            {
              title: "المدة",
              width: 230,
              render: (_, r) => {
                const start = dayjs(r.startsAt).valueOf();
                const end = dayjs(r.endsAt).valueOf();
                const pct = Math.min(100, Math.max(0, Math.round(((now - start) / Math.max(1, end - start)) * 100)));
                return (
                  <div style={{ lineHeight: 1.35 }}>
                    <Text style={{ fontSize: 12 }}>
                      {dayjs(r.startsAt).format("MM/DD HH:mm")} ← {dayjs(r.endsAt).format("MM/DD HH:mm")}
                    </Text>
                    {r.status === "live" && (
                      <>
                        <Progress percent={pct} size="small" showInfo={false} strokeColor="#c41d7f" />
                        <Text type="secondary" style={{ fontSize: 12 }}>
                          باقي {remaining(r.endsAt, now)}
                        </Text>
                      </>
                    )}
                    {r.status === "scheduled" && (
                      <div>
                        <Text type="secondary" style={{ fontSize: 12 }}>
                          يبدأ بعد {remaining(r.startsAt, now)}
                        </Text>
                      </div>
                    )}
                  </div>
                );
              },
            },
            { title: "الحالة", width: 100, render: (_, r) => <Tag color={STATUS[r.status].color}>{STATUS[r.status].label}</Tag> },
            {
              title: "المنتجات",
              width: 160,
              render: (_, r) => (
                <div style={{ lineHeight: 1.4, fontSize: 12 }}>
                  <div>
                    {fmt(r.matchedProducts)} منتج · {fmt(r.activeProducts)} مفعّل
                  </div>
                  {r.status === "live" && <Text style={{ color: "#c41d7f", fontSize: 12 }}>مخفَّض الآن: {fmt(r.appliedProducts)}</Text>}
                </div>
              ),
            },
            {
              title: "",
              width: 250,
              render: (_, r) => (
                <Space size={6}>
                  <Tooltip title={r.isActive ? "إيقاف" : "تفعيل"}>
                    <Switch
                      size="small"
                      checked={r.isActive}
                      loading={toggle.isPending && toggle.variables?.id === r.id}
                      onChange={() => toggle.mutate(r)}
                    />
                  </Tooltip>
                  <Button size="small" onClick={() => setEditor({ open: true, id: r.id })}>
                    تعديل
                  </Button>
                  <Button size="small" loading={duplicate.isPending && duplicate.variables === r.id} onClick={() => duplicate.mutate(r.id)}>
                    نسخ
                  </Button>
                  <Popconfirm title="حذف العرض وإرجاع أسعار منتجاته؟" okText="حذف" cancelText="إلغاء" onConfirm={() => remove.mutate(r.id)}>
                    <Button size="small" danger>
                      حذف
                    </Button>
                  </Popconfirm>
                </Space>
              ),
            },
          ]}
        />
      </Card>

      <OfferEditor
        open={editor.open}
        offerId={editor.id}
        onClose={() => setEditor({ open: false, id: null })}
        onSaved={() => {
          setEditor({ open: false, id: null });
          refresh();
        }}
      />

      <Drawer
        open={!!detailId}
        onClose={() => setDetailId(null)}
        width="min(960px, 100vw)"
        title={detail.data?.name ?? "العرض"}
        extra={
          detailId ? (
            <Button
              type="primary"
              onClick={() => {
                const id = detailId;
                setDetailId(null);
                setEditor({ open: true, id });
              }}
            >
              تعديل
            </Button>
          ) : null
        }
      >
        {detail.isLoading ? (
          <Spin />
        ) : detail.data ? (
          <Space direction="vertical" size={12} style={{ width: "100%" }}>
            <Space wrap>
              <Tag color="magenta">{discountText(detail.data)}</Tag>
              <Tag color={STATUS[detail.data.status].color}>{STATUS[detail.data.status].label}</Tag>
              {detail.data.label ? <Tag color="pink">شارة: {detail.data.label}</Tag> : null}
              <ScopeChips r={detail.data} />
              <Text type="secondary">
                {dayjs(detail.data.startsAt).format("YYYY/MM/DD HH:mm")} ← {dayjs(detail.data.endsAt).format("YYYY/MM/DD HH:mm")}
              </Text>
            </Space>
            {detail.data.notes ? <Text type="secondary">{detail.data.notes}</Text> : null}
            <OfferEvaluation data={detail.data} />
          </Space>
        ) : null}
      </Drawer>
    </Space>
  );
}
