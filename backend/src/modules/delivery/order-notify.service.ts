import { Injectable, Logger, OnModuleInit, Optional } from "@nestjs/common";
import { NotificationType, OrderStatus, PaymentMethod } from "@prisma/client";
import { PrismaService } from "../../common/prisma.service";
import { NotificationsService } from "../notifications/notifications.service";
import { OrderNoticeKind, ORDER_TEMPLATE_META, renderTemplate } from "../notifications/order-templates";
import { OrderEvents, OrderStatusChangedEvent } from "../orders/order-events";

const money = (n: number) => `${Math.round(n).toLocaleString("en-US")} د.ع`;

export type OrderNotice =
  | { kind: "PLACED" }
  | { kind: "CONFIRMED" }
  | { kind: "PICKING" }
  | { kind: "ADJUSTED"; missing: string[]; extras: string[]; oldTotal: number; newTotal: number }
  | { kind: "REFUNDED"; amount: number }
  | { kind: "SHIPPED"; tracking?: string | null; cod?: number | null }
  | { kind: "OUT_FOR_DELIVERY"; driver?: string | null }
  | { kind: "DELIVERY_ISSUE"; note?: string | null }
  | { kind: "DELIVERED"; points?: number }
  | { kind: "RETURNED" }
  | { kind: "READY_FOR_PICKUP" }
  | { kind: "CANCELLED" };

/** الأحداث التي تتكرر طبيعياً (محاولة توصيل ثانية…) — تُمنع فقط إن تكررت خلال هذه المدة. */
const REPEAT_WINDOW_MS = 10 * 60_000;

/**
 * إشعارات الزبونة لكل مرحلة (في التطبيق + Push) — إشعار واحد لصاحبة الطلب فقط، على أجهزتها هي.
 * النصوص ومفتاح كل مرحلة من «قوالب إشعارات الطلبات» في لوحة التحكم.
 * لا يُرسل النوع نفسه مرتين لنفس الطلب (المراحل الثابتة مرة واحدة، والمتكررة مرة كل 10 دقائق).
 * فشل الإشعار لا يوقف تجهيز الطلب ولا شحنه — يُسجَّل في السجل ولا يُرمى.
 */
@Injectable()
export class OrderNotifyService implements OnModuleInit {
  private readonly logger = new Logger(OrderNotifyService.name);
  /** قفل داخل العملية: حدثان متزامنان لنفس الطلب والنوع لا يرسلان إشعارين. */
  private readonly inFlight = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    @Optional() private readonly events?: OrderEvents,
  ) {}

  onModuleInit() {
    this.events?.onStatusChanged((e) => this.onStatusChanged(e));
  }

  /** تغيير الحالة من الإدارة → نوع الإشعار المقابل. */
  private async onStatusChanged(e: OrderStatusChangedEvent) {
    try {
      switch (e.status) {
        case "PLACED": {
          const o = await this.prisma.order.findUnique({ where: { id: e.orderId }, select: { paymentMethod: true } });
          // البطاقة: الطلب لم يُدفع بعد (قد يُلغى بانتهاء مهلة الدفع).
          if (o && o.paymentMethod !== PaymentMethod.CARD) await this.send(e.orderId, { kind: "PLACED" });
          return;
        }
        case OrderStatus.CONFIRMED:
          return this.send(e.orderId, { kind: "CONFIRMED" });
        case OrderStatus.PROCESSING:
          return this.send(e.orderId, { kind: "PICKING" });
        case OrderStatus.SHIPPED: {
          const sh = await this.prisma.shipment.findFirst({
            where: { orderId: e.orderId },
            orderBy: { createdAt: "desc" },
            select: { trackingNumber: true },
          }).catch(() => null);
          const o = await this.prisma.order.findUnique({ where: { id: e.orderId }, select: { codAmount: true } });
          return this.send(e.orderId, { kind: "SHIPPED", tracking: sh?.trackingNumber ?? null, cod: o?.codAmount ?? null });
        }
        case OrderStatus.DELIVERED: {
          const o = await this.prisma.order.findUnique({ where: { id: e.orderId }, select: { loyaltyEarned: true } });
          return this.send(e.orderId, { kind: "DELIVERED", points: o?.loyaltyEarned || undefined });
        }
        case OrderStatus.CANCELLED:
          return this.send(e.orderId, { kind: "CANCELLED" });
        case OrderStatus.REFUNDED: {
          const o = await this.prisma.order.findUnique({ where: { id: e.orderId }, select: { total: true, finalTotal: true } });
          return this.send(e.orderId, { kind: "REFUNDED", amount: o?.finalTotal ?? o?.total ?? 0 });
        }
        default:
          return;
      }
    } catch (err) {
      this.logger.warn(`status notice ${e.status} failed for ${e.orderId}: ${(err as Error).message}`);
    }
  }

  private vars(orderNumber: string, n: OrderNotice, extra: { customerName?: string | null; total?: number | null }) {
    const v: Record<string, string | number | null | undefined> = {
      orderNumber,
      customerName: extra.customerName?.trim().split(/\s+/)[0] ?? "",
      total: extra.total != null ? money(extra.total) : "",
    };
    switch (n.kind) {
      case "ADJUSTED":
        v.missing = n.missing.length ? `${n.missing.slice(0, 3).join("، ")}${n.missing.length > 3 ? "…" : ""}` : "";
        v.extras = n.extras.length ? `${n.extras.slice(0, 3).join("، ")}${n.extras.length > 3 ? "…" : ""}` : "";
        v.oldTotal = money(n.oldTotal);
        v.newTotal = money(n.newTotal);
        break;
      case "REFUNDED":
        v.amount = money(n.amount);
        break;
      case "SHIPPED":
        v.tracking = n.tracking ?? "";
        v.cod = n.cod && n.cod > 0 ? money(n.cod) : "";
        break;
      case "OUT_FOR_DELIVERY":
        v.driver = n.driver ?? "";
        break;
      case "DELIVERY_ISSUE":
        v.note = n.note ?? "";
        break;
      case "DELIVERED":
        v.points = n.points && n.points > 0 ? n.points : "";
        break;
    }
    return v;
  }

  /** نص الإشعار كما سيصل (للمعاينة والاختبار). */
  async text(orderNumber: string, n: OrderNotice, extra: { customerName?: string | null; total?: number | null } = {}) {
    const templates = await this.notifications.orderTemplates();
    const tpl = templates[n.kind as OrderNoticeKind];
    const vars = this.vars(orderNumber, n, extra);
    return { enabled: tpl.enabled, title: renderTemplate(tpl.title, vars), body: renderTemplate(tpl.body, vars) };
  }

  /** هل أُرسل هذا النوع لهذا الطلب من قبل (مرة للطلب، أو خلال آخر 10 دقائق للمتكرر)؟ */
  private async alreadySent(orderId: string, kind: OrderNoticeKind) {
    const meta = ORDER_TEMPLATE_META.find((m) => m.kind === kind);
    const since = meta?.oncePerOrder ? undefined : new Date(Date.now() - REPEAT_WINDOW_MS);
    const prev = await this.prisma.orderEvent.findFirst({
      where: {
        orderId,
        type: "CUSTOMER_NOTIFIED",
        data: { path: ["kind"], equals: kind },
        ...(since ? { createdAt: { gte: since } } : {}),
      },
      select: { id: true },
    });
    return !!prev;
  }

  async send(orderId: string, notice: OrderNotice) {
    const kind = notice.kind as OrderNoticeKind;
    const lockKey = `${orderId}:${kind}`;
    if (this.inFlight.has(lockKey)) return;
    this.inFlight.add(lockKey);
    try {
      const o = await this.prisma.order.findUnique({
        where: { id: orderId },
        select: { userId: true, orderNumber: true, total: true, finalTotal: true, user: { select: { name: true } } },
      });
      if (!o) return;
      if (await this.alreadySent(orderId, kind)) {
        this.logger.log(`order notice ${kind} for ${o.orderNumber} skipped — already sent`);
        return;
      }
      const { enabled, title, body } = await this.text(o.orderNumber, notice, {
        customerName: o.user?.name,
        total: o.finalTotal ?? o.total,
      });
      if (!enabled) {
        await this.prisma.orderEvent.create({
          data: { orderId, type: "CUSTOMER_NOTICE_DISABLED", actorType: "SYSTEM", data: { kind } },
        });
        return;
      }
      const n = await this.notifications.create({
        userId: o.userId,
        type: NotificationType.ORDER,
        title,
        body,
        data: { orderId },
        orderNoticeKind: kind,
      });
      await this.prisma.orderEvent.create({
        data: {
          orderId,
          type: "CUSTOMER_NOTIFIED",
          actorType: "SYSTEM",
          data: { kind, title, notificationId: n?.id ?? null, push: n?.pushStatus ?? null, devices: n?.targetCount ?? 0 },
        },
      });
    } catch (e) {
      this.logger.warn(`order notice ${kind} failed for ${orderId}: ${(e as Error).message}`);
    } finally {
      this.inFlight.delete(lockKey);
    }
  }
}
