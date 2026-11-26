"use client";

import { useQuery } from "@tanstack/react-query";
import { Alert, Descriptions, Drawer, Space, Spin, Statistic, Table, Tag, Typography, Row, Col } from "antd";
import { queries } from "@/lib/queries";

const DELIVERY: Record<string, { color: string; label: string }> = {
  SENT: { color: "success", label: "وصل لـ Google" },
  FAILED: { color: "error", label: "فشل (يُعاد)" },
  INVALID: { color: "default", label: "جهاز ميت — عُطّل" },
};

const ERROR_HINTS: Record<string, string> = {
  "messaging/registration-token-not-registered": "حُذف التطبيق من الجهاز أو تغيّر التوكن",
  "messaging/invalid-registration-token": "توكن غير صالح",
  "messaging/mismatched-credential": "التوكن من مشروع Firebase آخر",
  "messaging/third-party-auth-error": "مفتاح APNs (آيفون) غير مرفوع في Firebase",
  "messaging/quota-exceeded": "تجاوز الحصة — أعيدي المحاولة لاحقاً",
  "messaging/server-unavailable": "خوادم Google مشغولة — أعيدي المحاولة",
  "messaging/internal-error": "خطأ مؤقت عند Google — أعيدي المحاولة",
  "messaging/invalid-argument": "خطأ في محتوى الرسالة (صورة أو رابط)",
};

export function NotificationDetailDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { data, isLoading } = useQuery({
    queryKey: ["notification-detail", id],
    queryFn: () => queries.notificationDetail(id!),
    enabled: !!id,
  });
  const n = data?.notification;
  const count = (s: string) => data?.byStatus?.find((x: any) => x.status === s)?.count ?? 0;

  return (
    <Drawer open={!!id} onClose={onClose} width={720} title="تفاصيل الإرسال" destroyOnClose>
      {isLoading || !n ? (
        <Spin />
      ) : (
        <Space direction="vertical" size={16} style={{ width: "100%" }}>
          <Descriptions size="small" column={1} bordered>
            <Descriptions.Item label="العنوان">{n.title}</Descriptions.Item>
            <Descriptions.Item label="النص">{n.body}</Descriptions.Item>
            <Descriptions.Item label="الجمهور">
              {n.audienceLabel ?? (n.targetType === "USER" ? n.user?.name || n.user?.phone || "عميل" : "الجميع")}
            </Descriptions.Item>
            {n.orderNoticeKind && <Descriptions.Item label="نوع إشعار الطلب">{n.orderNoticeKind}</Descriptions.Item>}
            {n.scheduledAt && <Descriptions.Item label="مجدول">{new Date(n.scheduledAt).toLocaleString("ar-IQ")}</Descriptions.Item>}
            <Descriptions.Item label="أُرسل">{n.sentAt ? new Date(n.sentAt).toLocaleString("ar-IQ") : "—"}</Descriptions.Item>
          </Descriptions>

          <Row gutter={12}>
            <Col span={6}><Statistic title="أجهزة مستهدفة" value={n.targetCount} /></Col>
            <Col span={6}><Statistic title="وصل" value={count("SENT")} valueStyle={{ color: "#3f8600" }} /></Col>
            <Col span={6}><Statistic title="فشل" value={count("FAILED")} valueStyle={{ color: count("FAILED") ? "#cf1322" : undefined }} /></Col>
            <Col span={6}><Statistic title="أجهزة ميتة" value={count("INVALID")} /></Col>
          </Row>
          <Typography.Text type="secondary">فُتح من {data.opened} {n.userId ? "" : "عميل"} (لمس الإشعار وهو مسجّل الدخول)</Typography.Text>

          {n.lastError && <Alert type={n.pushStatus === "SENT" ? "info" : "warning"} showIcon message="آخر خطأ" description={n.lastError} />}

          {data.byError?.length > 0 && (
            <div>
              <Typography.Title level={5}>الأخطاء</Typography.Title>
              <Space direction="vertical">
                {data.byError.map((e: any) => (
                  <span key={e.code ?? "?"}>
                    <Tag>{e.count}×</Tag> <code>{e.code}</code> — {ERROR_HINTS[e.code] ?? ""}
                  </span>
                ))}
              </Space>
            </div>
          )}

          <div>
            <Typography.Title level={5}>الأجهزة {data.deliveries.length >= 200 ? "(أول 200)" : ""}</Typography.Title>
            <Table
              rowKey="id"
              size="small"
              dataSource={data.deliveries}
              pagination={{ pageSize: 20 }}
              locale={{ emptyText: n.pushStatus === "SKIPPED" ? "لم يُرسل لأي جهاز" : "لا سجل أجهزة (إشعار قديم)" }}
              columns={[
                { title: "العميل", render: (_: unknown, r: any) => r.user?.name || r.user?.phone || (r.userId ? "حساب" : "زائر") },
                { title: "الجهاز", render: (_: unknown, r: any) => `${r.platform === "ios" ? "آيفون" : "أندرويد"} …${r.tokenTail}` },
                {
                  title: "النتيجة",
                  render: (_: unknown, r: any) => {
                    const m = DELIVERY[r.status] ?? { color: "default", label: r.status };
                    return <Tag color={m.color}>{m.label}</Tag>;
                  },
                },
                { title: "الخطأ", render: (_: unknown, r: any) => (r.errorCode ? <code style={{ fontSize: 11 }}>{r.errorCode}</code> : "—") },
                { title: "محاولات", dataIndex: "attempts", width: 70 },
              ]}
            />
          </div>
        </Space>
      )}
    </Drawer>
  );
}
