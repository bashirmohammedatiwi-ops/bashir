"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Alert,
  Button,
  Card,
  Col,
  DatePicker,
  Dropdown,
  Image,
  Input,
  Modal,
  Popconfirm,
  Row,
  Segmented,
  Select,
  Space,
  Statistic,
  Table,
  Tabs,
  Tag,
  Tooltip,
  message,
} from "antd";
import dayjs from "dayjs";
import { useState } from "react";
import { DevicesPanel } from "@/components/notifications/DevicesPanel";
import { NotificationComposeModal } from "@/components/notifications/NotificationComposeModal";
import { NotificationDetailDrawer } from "@/components/notifications/NotificationDetailDrawer";
import { OrderTemplatesPanel } from "@/components/notifications/OrderTemplatesPanel";
import { PageHeader } from "@/components/PageHeader";
import { apiErrorMessage } from "@/lib/apiError";
import { mediaUrl } from "@/lib/mediaUrl";
import { mutations, queries } from "@/lib/queries";

const TYPES: Record<string, string> = {
  OFFER: "عرض",
  ORDER: "طلب",
  NEW_ARRIVAL: "وصول جديد",
  REMINDER: "تذكير",
  RESTOCK: "عاد بالمخزون",
  LOW_STOCK: "ينفد",
};

const LINK_LABELS: Record<string, string> = {
  PRODUCT: "منتج",
  CATEGORY: "قسم",
  BRAND: "براند",
  PACKAGE: "باقة",
  OFFERS: "العروض",
  ORDER: "طلب",
  EXTERNAL_URL: "رابط",
  NONE: "—",
};

const PUSH_STATUS: Record<string, { color: string; label: string }> = {
  PENDING: { color: "default", label: "قيد الانتظار" },
  SENDING: { color: "processing", label: "يُرسل الآن" },
  SCHEDULED: { color: "purple", label: "مجدول" },
  CANCELLED: { color: "default", label: "أُلغي" },
  SENT: { color: "success", label: "وصل" },
  PARTIAL: { color: "warning", label: "جزئي" },
  FAILED: { color: "error", label: "فشل" },
  SKIPPED: { color: "default", label: "داخل التطبيق فقط" },
};

const SCOPES = [
  { value: "campaigns", label: "الحملات" },
  { value: "orders", label: "إشعارات الطلبات" },
  { value: "alerts", label: "تنبيهات التوفّر" },
  { value: "tests", label: "التجارب" },
  { value: "all", label: "الكل" },
];

function HistoryTable({ onCopy }: { onCopy: (row: any) => void }) {
  const qc = useQueryClient();
  const [scope, setScope] = useState("campaigns");
  const [status, setStatus] = useState<string | undefined>();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [rescheduleRow, setRescheduleRow] = useState<any>(null);
  const [rescheduleAt, setRescheduleAt] = useState<dayjs.Dayjs | null>(null);

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ["notifications", scope, status, search, page],
    queryFn: () => queries.notifications({ page, limit: 25, scope, status, search: search || undefined }),
    refetchInterval: (q) => (((q.state.data as any)?.data ?? []).some((r: any) => r.pushStatus === "SENDING") ? 3000 : false),
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["notifications"] });
    qc.invalidateQueries({ queryKey: ["notification-stats"] });
  };
  const onErr = (e: unknown) => message.error(apiErrorMessage(e));

  const retry = useMutation({
    mutationFn: mutations.retryFailedNotification,
    onSuccess: (r: any) => {
      message.success(`أُعيدت المحاولة — وصل الآن ${r.sentCount}، فشل ${r.failedCount}`);
      refresh();
    },
    onError: onErr,
  });
  const cancel = useMutation({ mutationFn: mutations.cancelScheduledNotification, onSuccess: () => (message.success("أُلغيت الجدولة"), refresh()), onError: onErr });
  const sendNow = useMutation({ mutationFn: mutations.sendNotificationNow, onSuccess: (r: any) => (message.success(`أُرسل — ${r.sentCount} جهاز`), refresh()), onError: onErr });
  const reschedule = useMutation({
    mutationFn: mutations.rescheduleNotification,
    onSuccess: () => {
      message.success("عُدّل موعد الإرسال");
      setRescheduleRow(null);
      refresh();
    },
    onError: onErr,
  });
  const remove = useMutation({ mutationFn: mutations.deleteNotification, onSuccess: () => (message.success("حُذف"), refresh()), onError: onErr });

  const items = data?.data ?? [];
  const total = data?.meta?.total ?? 0;

  return (
    <>
      <Space wrap style={{ marginBottom: 12 }}>
        <Segmented options={SCOPES} value={scope} onChange={(v) => (setScope(String(v)), setPage(1))} />
        <Select
          allowClear
          placeholder="الحالة"
          style={{ width: 160 }}
          value={status}
          onChange={(v) => (setStatus(v), setPage(1))}
          options={Object.entries(PUSH_STATUS).map(([value, m]) => ({ value, label: m.label }))}
        />
        <Input.Search
          allowClear
          placeholder="بحث بالعنوان أو العميل أو رقم الطلب"
          style={{ width: 280 }}
          onSearch={(v) => (setSearch(v.trim()), setPage(1))}
        />
      </Space>

      <Card styles={{ body: { padding: 0 } }}>
        <Table
          rowKey="id"
          loading={isLoading || (isFetching && !items.length)}
          dataSource={items}
          scroll={{ x: 1100 }}
          pagination={{ current: page, pageSize: 25, total, onChange: setPage, showSizeChanger: false }}
          onRow={(r) => ({ onDoubleClick: () => setDetailId(r.id) })}
          columns={[
            {
              title: "",
              dataIndex: "imageUrl",
              width: 60,
              render: (v) =>
                v ? <Image src={mediaUrl(v) ?? v} alt="" width={42} height={42} style={{ objectFit: "cover", borderRadius: 8 }} /> : null,
            },
            {
              title: "الإشعار",
              render: (_: unknown, r: any) => (
                <div style={{ maxWidth: 340 }}>
                  <div style={{ fontWeight: 600 }}>
                    {r.title} {r.isTest && <Tag color="cyan">تجربة</Tag>}
                  </div>
                  <div style={{ color: "#777", fontSize: 12, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.body}</div>
                  <Space size={4} style={{ marginTop: 2 }}>
                    <Tag style={{ fontSize: 11 }}>{TYPES[r.type] ?? r.type}</Tag>
                    {r.linkType && r.linkType !== "NONE" && (
                      <Tag style={{ fontSize: 11 }} color="green">
                        {LINK_LABELS[r.linkType] ?? r.linkType}: {r.linkLabel ?? r.linkSlug}
                      </Tag>
                    )}
                  </Space>
                </div>
              ),
            },
            {
              title: "الجمهور",
              width: 200,
              render: (_: unknown, r: any) =>
                r.audienceLabel ?? (r.targetType === "USER" ? r.user?.name || r.user?.phone || "عميل" : "الجميع"),
            },
            {
              title: "النتيجة",
              width: 210,
              render: (_: unknown, r: any) => {
                const m = PUSH_STATUS[r.pushStatus] ?? { color: "default", label: r.pushStatus };
                return (
                  <Space direction="vertical" size={0}>
                    <Space size={4}>
                      <Tag color={m.color}>{m.label}</Tag>
                      {r.pushStatus === "SCHEDULED" && r.scheduledAt && <small>{dayjs(r.scheduledAt).format("MM/DD HH:mm")}</small>}
                    </Space>
                    {r.targetCount > 0 && (
                      <small style={{ color: "#666" }}>
                        {r.sentCount}✓ من {r.targetCount}
                        {r.failedCount > 0 && <span style={{ color: "#cf1322" }}> · {r.failedCount} فشل</span>}
                        {r.invalidCount > 0 && <span> · {r.invalidCount} ميت</span>}
                        {(r._count?.reads ?? 0) > 0 && <span> · فُتح {r._count.reads}</span>}
                      </small>
                    )}
                    {r.lastError && r.pushStatus !== "SENT" && (
                      <Tooltip title={r.lastError}>
                        <small style={{ color: "#a8071a", maxWidth: 200, display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {r.lastError}
                        </small>
                      </Tooltip>
                    )}
                  </Space>
                );
              },
            },
            {
              title: "الوقت",
              dataIndex: "createdAt",
              width: 140,
              render: (v, r: any) => new Date(r.sentAt ?? v).toLocaleString("ar-IQ"),
            },
            {
              title: "",
              width: 200,
              fixed: "right",
              render: (_: unknown, r: any) => (
                <Space size={4}>
                  <Button size="small" onClick={() => setDetailId(r.id)}>
                    التفاصيل
                  </Button>
                  {r.pushStatus === "SCHEDULED" ? (
                    <Popconfirm title="إرسال الآن؟" onConfirm={() => sendNow.mutate(r.id)}>
                      <Button size="small" type="primary">
                        أرسل الآن
                      </Button>
                    </Popconfirm>
                  ) : (r.failedCount > 0 || r.pushStatus === "FAILED") && !r.isTest ? (
                    <Popconfirm title={`إعادة المحاولة لـ ${r.failedCount || "كل"} الأجهزة الفاشلة فقط؟`} onConfirm={() => retry.mutate(r.id)}>
                      <Button size="small" danger loading={retry.isPending && retry.variables === r.id}>
                        إعادة الفاشل
                      </Button>
                    </Popconfirm>
                  ) : null}
                  <Dropdown
                    menu={{
                      items: [
                        { key: "copy", label: "نسخ كإشعار جديد" },
                        ...(r.pushStatus === "SCHEDULED"
                          ? [
                              { key: "reschedule", label: "تغيير الموعد" },
                              { key: "cancel", label: "إلغاء الجدولة" },
                            ]
                          : []),
                        ...(r.pushStatus === "CANCELLED" ? [{ key: "reschedule", label: "جدولة من جديد" }] : []),
                        { key: "delete", label: "حذف", danger: true },
                      ],
                      onClick: ({ key }) => {
                        if (key === "copy") onCopy(r);
                        if (key === "cancel") cancel.mutate(r.id);
                        if (key === "reschedule") {
                          setRescheduleRow(r);
                          setRescheduleAt(r.scheduledAt ? dayjs(r.scheduledAt) : dayjs().add(1, "hour"));
                        }
                        if (key === "delete")
                          Modal.confirm({
                            title: "حذف الإشعار؟",
                            content: "يُحذف من السجل ومن قائمة الإشعارات داخل التطبيق.",
                            okText: "حذف",
                            okButtonProps: { danger: true },
                            cancelText: "إلغاء",
                            onOk: () => remove.mutateAsync(r.id),
                          });
                      },
                    }}
                  >
                    <Button size="small">⋯</Button>
                  </Dropdown>
                </Space>
              ),
            },
          ]}
        />
      </Card>

      <NotificationDetailDrawer id={detailId} onClose={() => setDetailId(null)} />

      <Modal
        open={!!rescheduleRow}
        title="موعد الإرسال"
        onCancel={() => setRescheduleRow(null)}
        okText="حفظ"
        cancelText="إلغاء"
        confirmLoading={reschedule.isPending}
        onOk={() => rescheduleAt && reschedule.mutate({ id: rescheduleRow.id, scheduledAt: rescheduleAt.toISOString() })}
      >
        <DatePicker showTime={{ format: "HH:mm" }} format="YYYY/MM/DD HH:mm" value={rescheduleAt} onChange={setRescheduleAt} style={{ width: "100%" }} />
      </Modal>
    </>
  );
}

export default function NotificationsPage() {
  const [open, setOpen] = useState(false);
  const [initial, setInitial] = useState<any>(null);
  const [tab, setTab] = useState("history");

  const { data: stats } = useQuery({
    queryKey: ["notification-stats"],
    queryFn: queries.notificationStats,
    refetchInterval: 60_000,
  });

  const d = stats?.devices ?? {};
  const o7 = stats?.orders7d ?? {};

  return (
    <>
      <PageHeader
        title="الإشعارات"
        subtitle="حملات Push مستهدفة، جدولة، سجل وإحصاء لكل إرسال، وقوالب إشعارات الطلبات"
        extra={
          <Space>
            {stats && (
              <Tag color={stats.fcmEnabled && stats.fcm?.credentialsOk ? "success" : "error"}>
                {stats.fcmEnabled ? (stats.fcm?.credentialsOk ? "Firebase سليم" : "اعتماد Firebase مرفوض") : "Firebase غير مفعّل"}
              </Tag>
            )}
            <Button
              type="primary"
              onClick={() => {
                setInitial(null);
                setOpen(true);
              }}
            >
              + إشعار جديد
            </Button>
          </Space>
        }
      />

      {stats && !stats.fcmEnabled && (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 16 }}
          message="Firebase غير مفعّل على السيرفر — لا يصل أي Push"
          description={stats.fcm?.initError}
        />
      )}
      {stats?.fcmEnabled && stats.fcm && !stats.fcm.credentialsOk && (
        <Alert type="error" showIcon style={{ marginBottom: 16 }} message="Google يرفض اعتماد Firebase" description={stats.fcm.credentialsError} />
      )}

      <Row gutter={12} style={{ marginBottom: 16 }}>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic title="أجهزة فعّالة" value={d.active ?? 0} suffix={<small style={{ fontSize: 12 }}>أندرويد {d.android ?? 0} · آيفون {d.ios ?? 0}</small>} />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic title="عملاء لهم جهاز" value={d.customersWithDevice ?? 0} />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic
              title="إشعارات الطلبات (7 أيام) وصلت"
              value={o7.sent ?? 0}
              suffix={<small style={{ fontSize: 12 }}>/ {o7.total ?? 0}</small>}
            />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic title="مجدولة" value={stats?.scheduled ?? 0} />
          </Card>
        </Col>
      </Row>

      <Tabs
        activeKey={tab}
        onChange={setTab}
        items={[
          {
            key: "history",
            label: "السجل",
            children: (
              <HistoryTable
                onCopy={(row) => {
                  setInitial(row);
                  setOpen(true);
                }}
              />
            ),
          },
          { key: "orders", label: "إشعارات الطلبات", children: <OrderTemplatesPanel /> },
          { key: "devices", label: "الأجهزة والفحص", children: <DevicesPanel stats={stats} /> },
        ]}
      />

      <NotificationComposeModal open={open} onClose={() => setOpen(false)} initial={initial} />
    </>
  );
}
