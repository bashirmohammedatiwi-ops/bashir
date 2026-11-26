import { Injectable } from "@nestjs/common";
import { EventEmitter } from "events";

export interface OrderCancelledEvent {
  orderId: string;
  actorId?: string;
}

/**
 * تغيّر حالة الطلب من الإدارة (لوحة التحكم، تطبيق المدير) أو إنشاء طلب جديد —
 * إشعار الزبونة يُبنى منه. مسارات هاي إكسبريس والكاشير ترسل إشعاراتها بنفسها فلا تمر من هنا.
 */
export interface OrderStatusChangedEvent {
  orderId: string;
  /** حالة الطلب الجديدة، أو PLACED لطلب أُنشئ الآن. */
  status: string;
  previousStatus?: string;
  actorId?: string;
}

/**
 * أحداث الطلبات لوحدات أخرى (مثل الدفع الإلكتروني) دون اعتماد دائري بين الوحدات.
 */
@Injectable()
export class OrderEvents extends EventEmitter {
  emitCancelled(e: OrderCancelledEvent) {
    this.emit("cancelled", e);
  }

  onCancelled(fn: (e: OrderCancelledEvent) => void | Promise<void>) {
    this.on("cancelled", fn);
  }

  emitStatusChanged(e: OrderStatusChangedEvent) {
    this.emit("statusChanged", e);
  }

  onStatusChanged(fn: (e: OrderStatusChangedEvent) => void | Promise<void>) {
    this.on("statusChanged", fn);
  }
}
