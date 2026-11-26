"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Card, Col, Descriptions, Row, Space, Statistic, Table, Tag, Typography, message } from "antd";
import { apiErrorMessage } from "@/lib/apiError";
import { mutations, queries } from "@/lib/queries";

export function DevicesPanel({ stats }: { stats: any }) {
  const qc = useQueryClient();
  const { data: testDevices, isLoading } = useQuery({ queryKey: ["notification-test-devices"], queryFn: queries.notificationTestDevices });

  const validate = useMutation({
    mutationFn: mutations.validateNotificationDevices,
    onSuccess: (r: any) => {
      message.success(`فُحص ${r.checked} جهاز: ${r.valid} صالح، ${r.invalid} ميت عُطّل${r.failed ? `، ${r.failed} تعذّر فحصه` : ""}`);
      qc.invalidateQueries({ queryKey: ["notification-stats"] });
    },
    onError: (e) => message.error(apiErrorMessage(e)),
  });

  const check = useMutation({
    mutationFn: mutations.checkNotificationCredentials,
    onSuccess: (r: any) => {
      if (r.ok) message.success(`اعتماد Firebase سليم (${r.projectId})`);
      else message.error(r.error ?? "الاعتماد مرفوض");
      qc.invalidateQueries({ queryKey: ["notification-stats"] });
    },
    onError: (e) => message.error(apiErrorMessage(e)),
  });

  const d = stats?.devices ?? {};
  const buyers = stats?.appBuyers30d ?? {};
  const o7 = stats?.orders7d ?? {};
  const coverage = buyers.buyers ? Math.round((buyers.withDevice / buyers.buyers) * 100) : 0;

  return (
    <Space direction="vertical" size={16} style={{ width: "100%" }}>
      <Card
        size="small"
        title="Firebase (FCM)"
        extra={
          <Button size="small" onClick={() => check.mutate()} loading={check.isPending}>
            فحص الاعتماد الآن
          </Button>
        }
      >
        <Descriptions size="small" column={{ xs: 1, md: 3 }}>
          <Descriptions.Item label="الحالة">
            {stats?.fcm?.enabled ? <Tag color="success">مفعّل</Tag> : <Tag color="error">غير مفعّل</Tag>}
          </Descriptions.Item>
          <Descriptions.Item label="المشروع">{stats?.fcm?.projectId ?? "—"}</Descriptions.Item>
          <Descriptions.Item label="الاعتماد">
            {stats?.fcm?.credentialsOk ? <Tag color="success">سليم</Tag> : <Tag color="error">{stats?.fcm?.credentialsError ?? "مرفوض"}</Tag>}
          </Descriptions.Item>
        </Descriptions>
      </Card>

      <Row gutter={12}>
        <Col xs={12} md={4}>
          <Card size="small"><Statistic title="أجهزة فعّالة" value={d.active ?? 0} /></Card>
        </Col>
        <Col xs={12} md={4}>
          <Card size="small"><Statistic title="أندرويد" value={d.android ?? 0} /></Card>
        </Col>
        <Col xs={12} md={4}>
          <Card size="small"><Statistic title="آيفون" value={d.ios ?? 0} valueStyle={{ color: (d.ios ?? 0) < 5 ? "#cf1322" : undefined }} /></Card>
        </Col>
        <Col xs={12} md={4}>
          <Card size="small"><Statistic title="مربوطة بحساب" value={d.linked ?? 0} /></Card>
        </Col>
        <Col xs={12} md={4}>
          <Card size="small"><Statistic title="زوار" value={d.guests ?? 0} /></Card>
        </Col>
        <Col xs={12} md={4}>
          <Card size="small"><Statistic title="معطّلة (ميتة)" value={d.inactive ?? 0} /></Card>
        </Col>
      </Row>

      <Card size="small" title="هل تصل إشعارات الطلبات؟">
        <Row gutter={12}>
          <Col xs={24} md={8}>
            <Statistic
              title="زبونات طلبن من التطبيق (30 يوم) ولهن جهاز مسجّل"
              value={buyers.withDevice ?? 0}
              suffix={`/ ${buyers.buyers ?? 0} (${coverage}%)`}
            />
          </Col>
          <Col xs={24} md={16}>
            <Space wrap>
              <Tag color="success">آخر 7 أيام — وصل: {o7.sent ?? 0}</Tag>
              <Tag color="warning">جزئي: {o7.partial ?? 0}</Tag>
              <Tag color="error">فشل: {o7.failed ?? 0}</Tag>
              <Tag>بلا جهاز (داخل التطبيق فقط): {o7.noDevice ?? 0}</Tag>
            </Space>
          </Col>
        </Row>
        {(d.ios ?? 0) < 5 && (
          <Alert
            style={{ marginTop: 12 }}
            type="error"
            showIcon
            message="أجهزة الآيفون لا تُسجَّل"
            description="أغلب زبونات التطبيق على آيفون، لكن لا يكاد يُسجَّل جهاز آيفون واحد — نسخة iOS الحالية لا تحصل على توكن الإشعارات (يحتاج إصلاحاً في التطبيق نفسه ونسخة جديدة على App Store). السيرفر جاهز ويرسل لأي جهاز يُسجَّل."
          />
        )}
      </Card>

      <Card
        size="small"
        title="فحص الأجهزة"
        extra={
          <Button type="primary" onClick={() => validate.mutate()} loading={validate.isPending}>
            فحص كل الأجهزة الآن
          </Button>
        }
      >
        <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
          إرسال «تحقق فقط» لكل جهاز: Google يفحص التوكن ولا يصل أي إشعار للهواتف. الأجهزة التي حُذف منها التطبيق تُعطّل تلقائياً
          (ويجري هذا الفحص تلقائياً كل يوم).
        </Typography.Paragraph>
      </Card>

      <Card size="small" title="أجهزة الإدارة للتجربة">
        <Typography.Paragraph type="secondary">
          الإرسال التجريبي يصل لهذه الأجهزة فقط. لإضافة جهازك: افتحي تطبيق المتجر على هاتفك وسجّلي الدخول بحساب الإدارة أو الموظف.
        </Typography.Paragraph>
        <Table
          rowKey="id"
          size="small"
          loading={isLoading}
          dataSource={Array.isArray(testDevices) ? testDevices : []}
          pagination={false}
          locale={{ emptyText: "لا أجهزة إدارة مسجّلة بعد" }}
          columns={[
            { title: "الحساب", render: (_: unknown, r: any) => <span>{r.user?.name || r.user?.email} {r.mine && <Tag color="blue">أنتِ</Tag>}</span> },
            { title: "الدور", render: (_: unknown, r: any) => r.user?.role },
            { title: "الجهاز", render: (_: unknown, r: any) => `${r.platform === "ios" ? "آيفون" : "أندرويد"} …${r.tokenTail}` },
            { title: "آخر استخدام", dataIndex: "lastUsedAt", render: (v: string) => new Date(v).toLocaleString("ar-IQ") },
          ]}
        />
      </Card>
    </Space>
  );
}
