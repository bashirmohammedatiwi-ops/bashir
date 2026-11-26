"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Card, Col, Input, Row, Space, Spin, Switch, Tag, Tooltip, Typography, message } from "antd";
import { useEffect, useMemo, useState } from "react";
import { apiErrorMessage } from "@/lib/apiError";
import { mutations, queries } from "@/lib/queries";
import { PhonePreview } from "./NotificationComposeModal";

type Tpl = {
  kind: string;
  label: string;
  trigger: string;
  vars: string[];
  oncePerOrder: boolean;
  enabled: boolean;
  title: string;
  body: string;
  defaults: { enabled: boolean; title: string; body: string };
};

const VAR_LABELS: Record<string, string> = {
  orderNumber: "رقم الطلب",
  customerName: "اسم الزبونة الأول",
  total: "مبلغ الطلب",
  missing: "الأصناف الناقصة",
  extras: "الأصناف المضافة",
  oldTotal: "المبلغ السابق",
  newTotal: "المبلغ الجديد",
  amount: "المبلغ المسترجع",
  tracking: "رقم التتبع",
  cod: "المبلغ عند الاستلام",
  driver: "اسم المندوب",
  note: "ملاحظة المندوب",
  points: "النقاط المضافة",
};

const SAMPLE: Record<string, string> = {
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

/** نفس منطق السيرفر: {متغير} يُستبدل، و[[...]] يُحذف إن كان فيه متغير فارغ. */
function render(tpl: string, vars: Record<string, string>) {
  const val = (n: string) => (vars[n] ?? "").trim();
  return tpl
    .replace(/\[\[([\s\S]*?)\]\]/g, (_m, inner: string) => {
      const names = [...inner.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
      return names.some((n) => !val(n)) ? "" : inner;
    })
    .replace(/\{(\w+)\}/g, (_m, n: string) => val(n))
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

export function OrderTemplatesPanel() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["notification-order-templates"], queryFn: queries.notificationOrderTemplates });
  const [draft, setDraft] = useState<Record<string, Tpl>>({});
  const [selected, setSelected] = useState<string>("SHIPPED");
  const [emptyVars, setEmptyVars] = useState(false);

  useEffect(() => {
    if (!Array.isArray(data)) return;
    setDraft(Object.fromEntries(data.map((t: Tpl) => [t.kind, t])));
  }, [data]);

  const save = useMutation({
    mutationFn: mutations.saveNotificationOrderTemplates,
    onSuccess: () => {
      message.success("حُفظت القوالب — تُستخدم من الإشعار التالي");
      qc.invalidateQueries({ queryKey: ["notification-order-templates"] });
    },
    onError: (e) => message.error(apiErrorMessage(e)),
  });

  const dirty = useMemo(() => {
    if (!Array.isArray(data)) return false;
    return data.some((t: Tpl) => {
      const d = draft[t.kind];
      return d && (d.enabled !== t.enabled || d.title !== t.title || d.body !== t.body);
    });
  }, [data, draft]);

  if (isLoading || !Array.isArray(data)) return <Spin />;

  const list: Tpl[] = data.map((t: Tpl) => draft[t.kind] ?? t);
  const cur = draft[selected] ?? list[0];
  const set = (kind: string, patch: Partial<Tpl>) => setDraft((d) => ({ ...d, [kind]: { ...d[kind], ...patch } }));
  const sampleVars = emptyVars
    ? Object.fromEntries(Object.keys(SAMPLE).map((k) => [k, ["orderNumber", "customerName", "total", "newTotal", "oldTotal"].includes(k) ? SAMPLE[k] : ""]))
    : SAMPLE;

  return (
    <>
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
        message="إشعار واحد لصاحبة الطلب فقط، على أجهزتها هي"
        description={
          <span>
            اكتبي {"{متغير}"} لإدراج قيمة، و<code>[[ ... ]]</code> لمقطع يُحذف تلقائياً إن كانت قيمته فارغة (مثل رقم التتبع حين يُشحن
            الطلب يدوياً). المراحل الثابتة تُرسل مرة واحدة لكل طلب، والمتكررة (مع المندوب، تعذّر التوصيل…) لا تتكرر خلال 10 دقائق.
          </span>
        }
      />
      <Row gutter={16}>
        <Col xs={24} md={9}>
          <Card size="small" styles={{ body: { padding: 0 } }}>
            {list.map((t) => (
              <div
                key={t.kind}
                onClick={() => setSelected(t.kind)}
                style={{
                  padding: "10px 14px",
                  cursor: "pointer",
                  borderBottom: "1px solid #f0f0f0",
                  background: selected === t.kind ? "#E6F6F2" : undefined,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>
                    {t.label}{" "}
                    {!t.enabled && <Tag style={{ marginInlineStart: 4 }}>متوقف</Tag>}
                  </div>
                  <Typography.Text type="secondary" ellipsis style={{ fontSize: 12, display: "block" }}>
                    {render(t.title, SAMPLE)}
                  </Typography.Text>
                </div>
                <Switch
                  size="small"
                  checked={t.enabled}
                  onClick={(_c, e) => e.stopPropagation()}
                  onChange={(v) => set(t.kind, { enabled: v })}
                />
              </div>
            ))}
          </Card>
        </Col>
        <Col xs={24} md={15}>
          {cur && (
            <Card
              size="small"
              title={
                <Space>
                  {cur.label}
                  <Tag color={cur.oncePerOrder ? "blue" : "purple"}>{cur.oncePerOrder ? "مرة لكل طلب" : "قد يتكرر"}</Tag>
                </Space>
              }
              extra={
                <Space>
                  <span>مفعّل</span>
                  <Switch checked={cur.enabled} onChange={(v) => set(cur.kind, { enabled: v })} />
                </Space>
              }
            >
              <Typography.Paragraph type="secondary">يُرسل: {cur.trigger}</Typography.Paragraph>
              <div style={{ marginBottom: 8 }}>
                <Typography.Text strong>العنوان</Typography.Text>
                <Input value={cur.title} maxLength={120} showCount onChange={(e) => set(cur.kind, { title: e.target.value })} />
              </div>
              <div style={{ marginBottom: 8 }}>
                <Typography.Text strong>النص</Typography.Text>
                <Input.TextArea
                  value={cur.body}
                  rows={3}
                  maxLength={500}
                  showCount
                  onChange={(e) => set(cur.kind, { body: e.target.value })}
                />
              </div>
              <Space wrap style={{ marginBottom: 12 }}>
                {cur.vars.map((v) => (
                  <Tooltip key={v} title={`إدراج ${VAR_LABELS[v] ?? v}`}>
                    <Tag style={{ cursor: "pointer" }} onClick={() => set(cur.kind, { body: `${cur.body}{${v}}` })}>
                      {`{${v}}`} {VAR_LABELS[v] ?? ""}
                    </Tag>
                  </Tooltip>
                ))}
              </Space>
              <Row gutter={12} align="middle" style={{ marginBottom: 12 }}>
                <Col flex="auto">
                  <Typography.Text type="secondary">معاينة بقيم تجريبية</Typography.Text>
                </Col>
                <Col>
                  <Space>
                    <span style={{ fontSize: 12 }}>بلا تتبع/مندوب/نقاط</span>
                    <Switch size="small" checked={emptyVars} onChange={setEmptyVars} />
                  </Space>
                </Col>
              </Row>
              <PhonePreview title={render(cur.title, sampleVars)} body={render(cur.body, sampleVars)} linkType="ORDER" linkLabel="صفحة الطلب" />
              <Space style={{ marginTop: 12 }}>
                <Button
                  onClick={() => set(cur.kind, { title: cur.defaults.title, body: cur.defaults.body, enabled: cur.defaults.enabled })}
                >
                  استعادة النص الافتراضي
                </Button>
              </Space>
            </Card>
          )}
        </Col>
      </Row>
      <div style={{ position: "sticky", bottom: 0, background: "#fff", padding: "12px 0", marginTop: 12, textAlign: "left" }}>
        <Space>
          <Button disabled={!dirty} onClick={() => setDraft(Object.fromEntries(data.map((t: Tpl) => [t.kind, t])))}>
            تراجع
          </Button>
          <Button
            type="primary"
            disabled={!dirty}
            loading={save.isPending}
            onClick={() =>
              save.mutate(Object.fromEntries(list.map((t) => [t.kind, { enabled: t.enabled, title: t.title, body: t.body }])))
            }
          >
            حفظ القوالب
          </Button>
        </Space>
      </div>
    </>
  );
}
