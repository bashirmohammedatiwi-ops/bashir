import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import {
  NotificationDeliveryStatus,
  NotificationLinkType,
  NotificationPushStatus,
  NotificationTargetType,
  NotificationType,
  Prisma,
  Role,
} from "@prisma/client";
import { PrismaService } from "../../common/prisma.service";
import { paginate } from "../../common/dto/pagination.dto";
import { mediaRecordToUrl } from "../../common/media-url.util";
import { AudienceDto, SendNotificationDto, TestNotificationDto } from "./dto/notification.dto";
import {
  DEFAULT_ORDER_TEMPLATES,
  isOrderNoticeKind,
  mergeTemplates,
  ORDER_TEMPLATE_META,
  ORDER_TEMPLATE_SETTING_KEY,
  OrderTemplates,
  renderTemplate,
  SAMPLE_VARS,
} from "./order-templates";
import { PushService, TokenResult } from "./push.service";

/** إشعارات النظام التلقائية — لا تُعرض في قائمة التطبيق */
const AUTOMATIC_NOTIFICATION_TYPES: NotificationType[] = [
  NotificationType.ORDER,
  NotificationType.RESTOCK,
  NotificationType.LOW_STOCK,
];

/** حالات لا تظهر فيها في التطبيق بعد (مجدول) أو أبداً (ملغى). */
const HIDDEN_PUSH_STATUSES: NotificationPushStatus[] = [NotificationPushStatus.SCHEDULED, NotificationPushStatus.CANCELLED];

const STAFF_ROLES: Role[] = [Role.SUPER_ADMIN, Role.ADMIN, Role.STAFF];

const STORE_ORIGIN = "https://deemaalhayat.com";

const USER_SELECT = { id: true, name: true, email: true, phone: true } as const;

type LinkMeta = {
  linkType: NotificationLinkType;
  linkId: string | null;
  linkSlug: string | null;
  linkLabel: string | null;
  externalUrl: string | null;
  imageUrl: string | null;
};

type Device = { id: string; token: string; userId: string | null; platform: string };

/** الجمهور المحفوظ مع الإشعار (audience). TEST = أجهزة إدارة محددة. */
type StoredAudience = Omit<Partial<AudienceDto>, "kind"> & { kind: string; tokenIds?: string[]; dryRun?: boolean };

@Injectable()
export class NotificationsService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger("Notifications");
  private schedulerTimer?: NodeJS.Timeout;
  private validateTimer?: NodeJS.Timeout;
  private schedulerRunning = false;
  private templatesCache: { at: number; value: OrderTemplates } | null = null;
  private credentialsCache: { at: number; value: Awaited<ReturnType<PushService["checkCredentials"]>> } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly push: PushService,
  ) {}

  // ------------------------------------------------------------------ المجدول

  onModuleInit() {
    if (process.env.NODE_ENV === "test") return;
    // إرسال انقطع (إعادة تشغيل السيرفر في منتصفه) لا يبقى «يُرسل الآن» للأبد.
    void this.prisma.notification
      .updateMany({
        where: { pushStatus: NotificationPushStatus.SENDING, sentAt: null, createdAt: { lt: new Date(Date.now() - 10 * 60_000) } },
        data: { pushStatus: NotificationPushStatus.FAILED, lastError: "انقطع الإرسال (إعادة تشغيل السيرفر) — أعيدي المحاولة" },
      })
      .catch(() => undefined);
    const tick = () => this.runScheduler().catch((e) => this.log.warn(`scheduler: ${(e as Error).message}`));
    this.schedulerTimer = setInterval(tick, 30_000);
    this.schedulerTimer.unref?.();
    // فحص يومي للأجهزة (تحقق فقط — لا يصل شيء للهواتف): يعطّل التوكنات الميتة.
    const validate = () =>
      this.validateDevices()
        .then((r) => r.invalid && this.log.log(`device check: ${r.invalid} invalid of ${r.checked} deactivated`))
        .catch((e) => this.log.warn(`device check: ${(e as Error).message}`));
    setTimeout(validate, 15 * 60_000).unref?.();
    this.validateTimer = setInterval(validate, 24 * 3_600_000);
    this.validateTimer.unref?.();
  }

  onModuleDestroy() {
    if (this.schedulerTimer) clearInterval(this.schedulerTimer);
    if (this.validateTimer) clearInterval(this.validateTimer);
  }

  private async runScheduler() {
    if (this.schedulerRunning) return;
    this.schedulerRunning = true;
    try {
      const due = await this.prisma.notification.findMany({
        where: { pushStatus: NotificationPushStatus.SCHEDULED, scheduledAt: { lte: new Date() } },
        select: { id: true },
        orderBy: { scheduledAt: "asc" },
        take: 5,
      });
      for (const { id } of due) {
        // الاستلام مشروط بالحالة: لا يُرسل مرتين حتى لو تداخلت دورتان.
        const { count } = await this.prisma.notification.updateMany({
          where: { id, pushStatus: NotificationPushStatus.SCHEDULED },
          // وقت الإشعار في التطبيق = وقت إرساله الفعلي.
          data: { pushStatus: NotificationPushStatus.PENDING, createdAt: new Date() },
        });
        if (!count) continue;
        await this.dispatch(id).catch((e) => this.log.warn(`scheduled ${id} failed: ${(e as Error).message}`));
      }
    } finally {
      this.schedulerRunning = false;
    }
  }

  // ------------------------------------------------------------------ الزبونة

  private visibleWhere(userId: string, userCreatedAt: Date): Prisma.NotificationWhereInput {
    return {
      type: { notIn: AUTOMATIC_NOTIFICATION_TYPES },
      isTest: false,
      pushStatus: { notIn: HIDDEN_PUSH_STATUSES },
      OR: [
        { userId },
        { userId: null, targetType: NotificationTargetType.ALL, createdAt: { gte: userCreatedAt } },
        { targetType: NotificationTargetType.SEGMENT, recipients: { some: { userId } } },
      ],
    };
  }

  async listForUser(userId: string, page = 1, limit = 20) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { createdAt: true },
    });
    if (!user) throw new NotFoundException("User not found");

    const where = this.visibleWhere(userId, user.createdAt);
    const skip = (page - 1) * limit;
    const [total, items] = await this.prisma.$transaction([
      this.prisma.notification.count({ where }),
      this.prisma.notification.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
        select: {
          id: true,
          userId: true,
          type: true,
          title: true,
          body: true,
          data: true,
          linkType: true,
          linkId: true,
          linkSlug: true,
          linkLabel: true,
          imageUrl: true,
          externalUrl: true,
          targetType: true,
          readAt: true,
          sentAt: true,
          createdAt: true,
        },
      }),
    ]);

    const sharedIds = items.filter((n) => n.userId === null).map((n) => n.id);
    const readRows = sharedIds.length
      ? await this.prisma.notificationRead.findMany({
          where: { userId, notificationId: { in: sharedIds } },
          select: { notificationId: true },
        })
      : [];
    const readSet = new Set(readRows.map((r) => r.notificationId));

    return paginate(
      items.map((n) => ({
        ...n,
        isRead: n.userId === userId ? !!n.readAt : readSet.has(n.id),
        time: n.createdAt,
      })),
      total,
      page,
      limit,
    );
  }

  async markRead(userId: string, id: string) {
    const notification = await this.prisma.notification.findFirst({
      where: {
        id,
        OR: [
          { userId },
          { userId: null, targetType: NotificationTargetType.ALL },
          { targetType: NotificationTargetType.SEGMENT, recipients: { some: { userId } } },
        ],
      },
    });
    if (!notification) throw new NotFoundException("Notification not found");

    if (notification.userId === userId) {
      await this.prisma.notification.update({
        where: { id },
        data: { readAt: new Date() },
      });
    } else {
      await this.prisma.notificationRead.upsert({
        where: { notificationId_userId: { notificationId: id, userId } },
        create: { notificationId: id, userId },
        update: { readAt: new Date() },
      });
    }
    return { success: true };
  }

  async markAllRead(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { createdAt: true },
    });
    if (!user) throw new NotFoundException("User not found");

    const now = new Date();
    const shared = await this.prisma.notification.findMany({
      where: { ...this.visibleWhere(userId, user.createdAt), userId: null },
      select: { id: true },
    });

    if (shared.length) {
      await this.prisma.notificationRead.createMany({
        data: shared.map((n) => ({ notificationId: n.id, userId, readAt: now })),
        skipDuplicates: true,
      });
    }

    await this.prisma.notification.updateMany({
      where: { userId, readAt: null },
      data: { readAt: now },
    });

    return { success: true };
  }

  // ------------------------------------------------------------------ الأجهزة

  /**
   * تسجيل/تحديث توكن بأمان عند التزامن: طلبان بالتوكن نفسه في اللحظة نفسها
   * (الإقلاع + تجديد التوكن) كانا يصطدمان بالقيد الفريد فيرجع 500 ولا يُسجَّل الجهاز.
   */
  private async upsertToken(
    token: string,
    create: Prisma.DeviceTokenUncheckedCreateInput,
    update: Prisma.DeviceTokenUncheckedUpdateInput,
  ) {
    try {
      return await this.prisma.deviceToken.upsert({ where: { token }, create, update });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
        return this.prisma.deviceToken.update({ where: { token }, data: update });
      }
      throw e;
    }
  }

  private cleanPlatform(platform?: string) {
    const p = (platform ?? "android").trim().toLowerCase();
    return p === "ios" ? "ios" : "android";
  }

  /**
   * تسجيل جهاز بدون حساب — لاستقبال Push العام لكل من ثبّت التطبيق.
   * لا يفصل الحساب عن توكن مسجّل: الطلب بلا هوية، وقد يصل بعد تسجيل الجهاز بالحساب
   * (استعادة جلسة على شبكة بطيئة) فيقطع إشعارات طلباتها. الفصل عند الخروج يتم في unregisterDevice
   * (بهوية الحساب)، وتسجيل حساب آخر على الجهاز يستبدل صاحبه.
   */
  async registerGuestDevice(token: string, platform = "android") {
    const clean = token.trim();
    if (!clean) throw new BadRequestException("Device token is required");
    const p = this.cleanPlatform(platform);
    const row = await this.upsertToken(
      clean,
      { token: clean, platform: p, isActive: true },
      { platform: p, isActive: true, lastUsedAt: new Date() },
    );
    // الرد بلا userId — المسار عام فلا يكشف صاحب التوكن.
    return { id: row.id, token: row.token, platform: row.platform, isActive: row.isActive, lastUsedAt: row.lastUsedAt, createdAt: row.createdAt };
  }

  async registerDevice(userId: string, token: string, platform = "android") {
    const clean = token.trim();
    if (!clean) throw new BadRequestException("Device token is required");
    const p = this.cleanPlatform(platform);
    return this.upsertToken(
      clean,
      { userId, token: clean, platform: p, isActive: true },
      { userId, platform: p, isActive: true, lastUsedAt: new Date() },
    );
  }

  /**
   * فصل الجهاز عن الحساب عند الخروج: يبقى فعّالاً كجهاز زائر يستقبل الإشعارات
   * العامة، ولا تصله بعدها إشعارات الحساب الخاصة (الطلبات، النقاط…).
   */
  async unregisterDevice(userId: string, token: string) {
    const clean = token.trim();
    await this.prisma.deviceToken.updateMany({
      where: { token: clean, userId },
      data: { userId: null, lastUsedAt: new Date() },
    });
    return { success: true };
  }

  // ------------------------------------------------------------------ الإنشاء والإرسال

  /** إشعار من النظام (الطلبات، التنبيهات، الدفع) — لمستخدم واحد عادةً. */
  create(data: {
    userId?: string;
    type?: NotificationType;
    title: string;
    body: string;
    data?: Prisma.InputJsonValue;
    linkType?: NotificationLinkType;
    linkId?: string;
    linkSlug?: string;
    linkLabel?: string;
    imageUrl?: string;
    sendPush?: boolean;
    orderNoticeKind?: string;
  }) {
    const extra =
      data.data && typeof data.data === "object" && !Array.isArray(data.data)
        ? (data.data as Record<string, string>)
        : undefined;

    const orderId = extra?.orderId;
    const isOrder = (data.type as string) === "ORDER" || !!orderId;

    return this.send(
      {
        type: data.type,
        title: data.title,
        body: data.body,
        targetType: data.userId ? NotificationTargetType.USER : NotificationTargetType.ALL,
        userId: data.userId,
        linkType: isOrder ? NotificationLinkType.ORDER : (data.linkType ?? NotificationLinkType.NONE),
        linkId: data.linkId ?? orderId,
        imageUrl: data.imageUrl,
        sendPush: data.sendPush ?? !!data.userId,
        data: extra,
      },
      { orderNoticeKind: data.orderNoticeKind },
    );
  }

  /** الجمهور من الطلب: audience الجديد، أو targetType/userId القديمان. */
  private normalizeAudience(dto: SendNotificationDto): StoredAudience {
    if (dto.audience) return { ...dto.audience };
    if (dto.targetType === NotificationTargetType.USER) {
      if (!dto.userId) throw new BadRequestException("userId is required when targetType is USER");
      return { kind: "USER", userIds: [dto.userId] };
    }
    return { kind: "ALL" };
  }

  async send(dto: SendNotificationDto, opts: { actorId?: string; orderNoticeKind?: string } = {}) {
    const audience = this.normalizeAudience(dto);
    if ((audience.kind === "USER" || audience.kind === "USERS") && !audience.userIds?.length) {
      throw new BadRequestException("اختاري عميلاً واحداً على الأقل");
    }

    const link = await this.resolveLink(dto);
    const imageUrl = PushService.toAbsoluteImageUrl(dto.imageUrl?.trim() || link.imageUrl || null) ?? null;
    const dataPayload = { ...this.buildDataPayload(link, imageUrl), ...(dto.data ?? {}) };

    const scheduledAt = dto.scheduledAt ? new Date(dto.scheduledAt) : null;
    if (scheduledAt && Number.isNaN(scheduledAt.getTime())) throw new BadRequestException("وقت الجدولة غير صالح");
    const isScheduled = !!scheduledAt && scheduledAt.getTime() > Date.now() + 60_000;
    const shouldPush = dto.sendPush !== false;

    const single = audience.kind === "USER" && audience.userIds?.length === 1;
    const shared = audience.kind === "ALL" || audience.kind === "CUSTOMERS";
    const targetType = single
      ? NotificationTargetType.USER
      : shared
        ? NotificationTargetType.ALL
        : NotificationTargetType.SEGMENT;

    // إشعارات النظام (طلب، تنبيه) لا تحتاج وصف جمهور — تُحفظ أخف.
    const isSystem = !!opts.orderNoticeKind || (!opts.actorId && single);
    const audienceLabel = isSystem ? null : await this.audienceLabel(audience);

    const notification = await this.prisma.notification.create({
      data: {
        userId: single ? audience.userIds![0] : null,
        type: dto.type ?? NotificationType.OFFER,
        title: dto.title.trim(),
        body: dto.body.trim(),
        data: dataPayload,
        linkType: link.linkType,
        linkId: link.linkId,
        linkSlug: link.linkSlug,
        linkLabel: link.linkLabel,
        externalUrl: link.externalUrl,
        imageUrl,
        targetType,
        pushStatus: isScheduled ? NotificationPushStatus.SCHEDULED : NotificationPushStatus.PENDING,
        scheduledAt: isScheduled ? scheduledAt : null,
        audience: isSystem ? undefined : (audience as Prisma.InputJsonValue),
        audienceLabel,
        createdById: opts.actorId ?? null,
        orderNoticeKind: opts.orderNoticeKind ?? null,
      },
    });

    if (isScheduled) return this.adminRow(notification.id);

    if (!shouldPush) {
      // داخل التطبيق فقط: مستلمو الجمهور المخصّص يُحفظون ليظهر لهم.
      if (targetType === NotificationTargetType.SEGMENT) await this.saveRecipients(notification.id, audience);
      await this.prisma.notification.update({
        where: { id: notification.id },
        data: { pushStatus: NotificationPushStatus.SKIPPED, sentAt: new Date(), lastError: "داخل التطبيق فقط (بلا Push)" },
      });
      return this.adminRow(notification.id);
    }

    return this.dispatch(notification.id);
  }

  private async saveRecipients(notificationId: string, audience: StoredAudience) {
    if (audience.kind === "GUESTS" || audience.kind === "TEST") return [];
    const userIds = audience.kind === "USERS" || audience.kind === "USER" ? audience.userIds ?? [] : await this.segmentUserIds(audience);
    for (let i = 0; i < userIds.length; i += 5000) {
      await this.prisma.notificationRecipient.createMany({
        data: userIds.slice(i, i + 5000).map((userId) => ({ notificationId, userId })),
        skipDuplicates: true,
      });
    }
    return userIds;
  }

  /** الأجهزة المستهدفة لإشعار محفوظ. */
  private async targetDevices(n: {
    id: string;
    targetType: NotificationTargetType;
    userId: string | null;
    audience: Prisma.JsonValue;
    isTest: boolean;
  }): Promise<Device[]> {
    const select = { id: true, token: true, userId: true, platform: true } as const;
    const a = (n.audience ?? null) as StoredAudience | null;
    const platform = a?.platform ? { platform: a.platform } : {};

    if (n.isTest || a?.kind === "TEST") {
      return this.prisma.deviceToken.findMany({ where: { id: { in: a?.tokenIds ?? [] }, isActive: true }, select });
    }
    if (n.targetType === NotificationTargetType.USER && n.userId) {
      return this.prisma.deviceToken.findMany({ where: { userId: n.userId, isActive: true }, select });
    }
    if (n.targetType === NotificationTargetType.ALL) {
      const kind = a?.kind ?? "ALL";
      const userFilter = kind === "CUSTOMERS" ? { userId: { not: null } } : {};
      return this.prisma.deviceToken.findMany({ where: { isActive: true, ...userFilter, ...platform }, select });
    }
    // SEGMENT
    if (a?.kind === "GUESTS") {
      return this.prisma.deviceToken.findMany({ where: { isActive: true, userId: null, ...platform }, select });
    }
    const userIds = await this.saveRecipients(n.id, a ?? { kind: "USERS", userIds: [] });
    const out: Device[] = [];
    for (let i = 0; i < userIds.length; i += 5000) {
      out.push(
        ...(await this.prisma.deviceToken.findMany({
          where: { isActive: true, userId: { in: userIds.slice(i, i + 5000) }, ...platform },
          select,
        })),
      );
    }
    return out;
  }

  /**
   * يرسل إشعاراً محفوظاً ويسجّل نتيجة كل جهاز. [retryFailed]: يعيد للأجهزة التي فشلت مؤقتاً فقط
   * (لا يكرر لمن وصله، ولا يرسل لتوكن ميت).
   */
  async dispatch(notificationId: string, opts: { retryFailed?: boolean } = {}) {
    const { count } = await this.prisma.notification.updateMany({
      where: {
        id: notificationId,
        pushStatus: {
          notIn: [NotificationPushStatus.SENDING, NotificationPushStatus.CANCELLED, NotificationPushStatus.SCHEDULED],
        },
      },
      data: { pushStatus: NotificationPushStatus.SENDING },
    });
    if (!count) {
      const exists = await this.prisma.notification.findUnique({ where: { id: notificationId }, select: { pushStatus: true } });
      if (!exists) throw new NotFoundException("Notification not found");
      throw new BadRequestException(
        exists.pushStatus === NotificationPushStatus.SENDING ? "الإشعار يُرسل الآن" : "لا يمكن إرسال هذا الإشعار في حالته الحالية",
      );
    }

    try {
      const n = await this.prisma.notification.findUniqueOrThrow({ where: { id: notificationId } });
      const audience = (n.audience ?? null) as StoredAudience | null;

      let devices: Device[];
      if (opts.retryFailed) {
        const failed = await this.prisma.notificationDelivery.findMany({
          where: { notificationId, status: NotificationDeliveryStatus.FAILED, deviceToken: { isActive: true } },
          select: { deviceToken: { select: { id: true, token: true, userId: true, platform: true } } },
        });
        devices = failed.map((f) => f.deviceToken!).filter(Boolean);
      } else {
        devices = await this.targetDevices(n);
      }

      const dataPayload = (n.data as Record<string, unknown>) ?? {};
      // الصورة يجب أن تكون موجودة لحظة وصول الإشعار، وإلا يعرضه الهاتف بلا صورة.
      const absoluteImage = (await PushService.readyImageUrl(n.imageUrl)) ?? null;
      const ttl = n.type === NotificationType.OFFER || n.type === NotificationType.NEW_ARRIVAL ? 3 * 86_400 : undefined;
      const result = await this.push.sendToTokens(
        devices.map((d) => d.token),
        {
          title: n.title,
          body: n.body,
          imageUrl: absoluteImage,
          ttlSeconds: ttl,
          data: {
            ...Object.fromEntries(Object.entries(dataPayload).map(([k, v]) => [k, v == null ? "" : String(v)])),
            notificationId: n.id,
            type: n.type,
            title: n.title,
            body: n.body,
            linkType: String(n.linkType ?? "NONE"),
            ...(n.linkId ? { linkId: n.linkId } : {}),
            ...(n.linkSlug ? { linkSlug: n.linkSlug } : {}),
            ...(n.linkLabel ? { linkLabel: n.linkLabel } : {}),
            ...(n.externalUrl ? { externalUrl: n.externalUrl } : {}),
            ...(absoluteImage ? { imageUrl: absoluteImage } : {}),
          },
        },
        { dryRun: audience?.dryRun === true },
      );

      await this.recordDeliveries(n.id, devices, result.results, !!opts.retryFailed);

      if (result.invalidTokens.length) {
        await this.prisma.deviceToken.updateMany({
          where: { token: { in: result.invalidTokens } },
          data: { isActive: false },
        });
      }

      return await this.finalize(n.id, result.skipped, result.error, opts.retryFailed ? n.lastError : null);
    } catch (e) {
      const msg = (e as Error).message?.slice(0, 500) ?? "خطأ غير معروف";
      this.log.error(`dispatch ${notificationId} failed: ${msg}`);
      await this.prisma.notification.update({
        where: { id: notificationId },
        data: { pushStatus: NotificationPushStatus.FAILED, lastError: msg, sentAt: new Date() },
      });
      return this.adminRow(notificationId);
    }
  }

  private async recordDeliveries(notificationId: string, devices: Device[], results: TokenResult[], retry: boolean) {
    if (!results.length) return;
    const byToken = new Map(devices.map((d) => [d.token, d]));
    const statusOf = (r: TokenResult) =>
      r.ok ? NotificationDeliveryStatus.SENT : r.invalid ? NotificationDeliveryStatus.INVALID : NotificationDeliveryStatus.FAILED;

    if (retry) {
      for (const r of results) {
        await this.prisma.notificationDelivery.updateMany({
          where: { notificationId, token: r.token },
          data: { status: statusOf(r), errorCode: r.code ?? null, errorMessage: r.message ?? null, attempts: { increment: 1 } },
        });
      }
      return;
    }
    const rows = results.map((r) => {
      const d = byToken.get(r.token);
      return {
        notificationId,
        token: r.token,
        deviceTokenId: d?.id ?? null,
        userId: d?.userId ?? null,
        platform: d?.platform ?? null,
        status: statusOf(r),
        errorCode: r.code ?? null,
        errorMessage: r.message ?? null,
      };
    });
    for (let i = 0; i < rows.length; i += 1000) {
      await this.prisma.notificationDelivery.createMany({ data: rows.slice(i, i + 1000), skipDuplicates: true });
    }
  }

  /** يحسب الإحصاء من نتائج الأجهزة ويحدد الحالة النهائية. */
  private async finalize(notificationId: string, skipped: boolean, error: string | undefined, previousError: string | null) {
    const groups = await this.prisma.notificationDelivery.groupBy({
      by: ["status"],
      where: { notificationId },
      _count: { _all: true },
    });
    const c = (s: NotificationDeliveryStatus) => groups.find((g) => g.status === s)?._count._all ?? 0;
    const sent = c(NotificationDeliveryStatus.SENT);
    const failed = c(NotificationDeliveryStatus.FAILED);
    const invalid = c(NotificationDeliveryStatus.INVALID);
    const total = sent + failed + invalid;

    let pushStatus: NotificationPushStatus;
    if (total === 0 && skipped) pushStatus = NotificationPushStatus.SKIPPED;
    else if (sent === 0) pushStatus = NotificationPushStatus.FAILED;
    else if (failed > 0) pushStatus = NotificationPushStatus.PARTIAL;
    else pushStatus = NotificationPushStatus.SENT;

    let lastError: string | null = error ?? null;
    if (!lastError && failed > 0) {
      const codes = await this.prisma.notificationDelivery.groupBy({
        by: ["errorCode"],
        where: { notificationId, status: NotificationDeliveryStatus.FAILED },
        _count: { _all: true },
      });
      lastError = codes.map((x) => `${x.errorCode ?? "?"} ×${x._count._all}`).join("، ");
    }
    if (!lastError && pushStatus === NotificationPushStatus.SENT) lastError = null;
    else if (!lastError) lastError = previousError;

    await this.prisma.notification.update({
      where: { id: notificationId },
      data: {
        pushStatus,
        sentCount: sent,
        failedCount: failed,
        invalidCount: invalid,
        targetCount: total,
        lastError,
        sentAt: new Date(),
      },
    });
    return this.adminRow(notificationId);
  }

  /** «إعادة» القديمة صارت إعادة المحاولة للفاشل فقط — كانت ترسل للجميع من جديد فيصلهم مرتين. */
  async resend(id: string) {
    return this.retryFailed(id);
  }

  async retryFailed(id: string) {
    const row = await this.prisma.notification.findUnique({ where: { id }, select: { id: true, sentAt: true, pushStatus: true } });
    if (!row) throw new NotFoundException("Notification not found");
    const deliveries = await this.prisma.notificationDelivery.count({ where: { notificationId: id } });
    // إشعار قديم (قبل سجل الأجهزة) أو لم يُرسل أصلاً (فشل كامل بخطأ عام، أو لا أجهزة وقتها): إرسال عادي.
    if (deliveries === 0) {
      if (row.pushStatus === NotificationPushStatus.SENT || row.pushStatus === NotificationPushStatus.PARTIAL) {
        throw new BadRequestException("هذا إشعار قديم بلا سجل أجهزة — لا يمكن تحديد من فشل وصوله");
      }
      return this.dispatch(id);
    }
    const failed = await this.prisma.notificationDelivery.count({
      where: { notificationId: id, status: NotificationDeliveryStatus.FAILED, deviceToken: { isActive: true } },
    });
    if (!failed) throw new BadRequestException("لا توجد أجهزة فاشلة لإعادة المحاولة");
    return this.dispatch(id, { retryFailed: true });
  }

  async cancelScheduled(id: string) {
    const { count } = await this.prisma.notification.updateMany({
      where: { id, pushStatus: NotificationPushStatus.SCHEDULED },
      data: { pushStatus: NotificationPushStatus.CANCELLED },
    });
    if (!count) throw new BadRequestException("الإشعار ليس مجدولاً");
    return this.adminRow(id);
  }

  async reschedule(id: string, at: string) {
    const when = new Date(at);
    if (Number.isNaN(when.getTime()) || when.getTime() < Date.now() + 60_000) {
      throw new BadRequestException("اختاري وقتاً بعد دقيقة على الأقل من الآن");
    }
    const { count } = await this.prisma.notification.updateMany({
      where: { id, pushStatus: { in: [NotificationPushStatus.SCHEDULED, NotificationPushStatus.CANCELLED] } },
      data: { pushStatus: NotificationPushStatus.SCHEDULED, scheduledAt: when },
    });
    if (!count) throw new BadRequestException("لا يمكن جدولة هذا الإشعار");
    return this.adminRow(id);
  }

  async sendNow(id: string) {
    const { count } = await this.prisma.notification.updateMany({
      where: { id, pushStatus: { in: [NotificationPushStatus.SCHEDULED, NotificationPushStatus.CANCELLED] } },
      data: { pushStatus: NotificationPushStatus.PENDING, createdAt: new Date() },
    });
    if (!count) throw new BadRequestException("الإشعار ليس مجدولاً");
    return this.dispatch(id);
  }

  // ------------------------------------------------------------------ التجربة

  /** أجهزة حسابات الإدارة والموظفين — التجربة لها فقط، لا لأجهزة الزبونات. */
  async testDevices(actorId?: string) {
    const rows = await this.prisma.deviceToken.findMany({
      where: { isActive: true, user: { role: { in: STAFF_ROLES } } },
      select: { id: true, platform: true, lastUsedAt: true, createdAt: true, token: true, user: { select: { id: true, name: true, email: true, phone: true, role: true } } },
      orderBy: { lastUsedAt: "desc" },
    });
    return rows.map((r) => ({
      id: r.id,
      platform: r.platform,
      lastUsedAt: r.lastUsedAt,
      createdAt: r.createdAt,
      tokenTail: r.token.slice(-8),
      user: r.user,
      mine: !!actorId && r.user?.id === actorId,
    }));
  }

  async testSend(dto: TestNotificationDto, actorId?: string) {
    const allowed = await this.testDevices(actorId);
    const ids = dto.deviceTokenIds?.length ? dto.deviceTokenIds : allowed.filter((d) => d.mine).map((d) => d.id);
    const allowedIds = new Set(allowed.map((d) => d.id));
    const picked = ids.filter((id) => allowedIds.has(id));
    if (ids.length && picked.length !== ids.length) {
      throw new BadRequestException("التجربة لأجهزة الإدارة والموظفين فقط");
    }
    if (!picked.length) {
      throw new BadRequestException(
        "لا يوجد جهاز مسجّل لحسابك — افتحي تطبيق المتجر على هاتفك وسجّلي الدخول بحساب الإدارة، ثم أعيدي المحاولة (أو اختاري جهازاً من القائمة)",
      );
    }
    const link = await this.resolveLink(dto as SendNotificationDto);
    const imageUrl = PushService.toAbsoluteImageUrl(dto.imageUrl?.trim() || link.imageUrl || null) ?? null;
    const n = await this.prisma.notification.create({
      data: {
        userId: null,
        type: dto.type ?? NotificationType.OFFER,
        title: dto.title.trim(),
        body: dto.body.trim(),
        data: this.buildDataPayload(link, imageUrl),
        linkType: link.linkType,
        linkId: link.linkId,
        linkSlug: link.linkSlug,
        linkLabel: link.linkLabel,
        externalUrl: link.externalUrl,
        imageUrl,
        targetType: NotificationTargetType.SEGMENT,
        pushStatus: NotificationPushStatus.PENDING,
        isTest: true,
        audience: { kind: "TEST", tokenIds: picked, dryRun: dto.dryRun === true } as Prisma.InputJsonValue,
        audienceLabel: `${dto.dryRun ? "تحقق فقط (بلا وصول)" : "تجربة"} — ${picked.length} جهاز إدارة`,
        createdById: actorId ?? null,
      },
    });
    return this.dispatch(n.id);
  }

  /**
   * فحص كل الأجهزة الفعّالة بإرسال «تحقق فقط» (Google يفحص التوكن ولا يوصل شيئاً للهاتف)،
   * وتعطيل التوكنات الميتة — فتصير أرقام الأجهزة حقيقية ولا تُهدر محاولات على أجهزة محذوفة.
   */
  async validateDevices() {
    const devices = await this.prisma.deviceToken.findMany({ where: { isActive: true }, select: { token: true } });
    if (!devices.length) return { checked: 0, valid: 0, invalid: 0, failed: 0 };
    const r = await this.push.sendToTokens(
      devices.map((d) => d.token),
      { title: "فحص", body: "فحص", data: { check: "1" } },
      { dryRun: true },
    );
    if (r.skipped) throw new BadRequestException(r.error ?? "Firebase غير مفعّل");
    if (r.invalidTokens.length) {
      await this.prisma.deviceToken.updateMany({ where: { token: { in: r.invalidTokens } }, data: { isActive: false } });
    }
    return { checked: devices.length, valid: r.sent, invalid: r.invalidTokens.length, failed: r.failed - r.invalidTokens.length, error: r.error ?? null };
  }

  // ------------------------------------------------------------------ الجمهور

  private async expandCategoryIds(ids: string[]) {
    const all = new Set(ids);
    let frontier = [...ids];
    for (let depth = 0; depth < 4 && frontier.length; depth++) {
      const kids = await this.prisma.category.findMany({ where: { parentId: { in: frontier } }, select: { id: true } });
      frontier = kids.map((k) => k.id).filter((id) => !all.has(id));
      frontier.forEach((id) => all.add(id));
    }
    return [...all];
  }

  /** اشترت (أو أضافت للمفضلة) منتجاً يطابق الشرط. */
  private interestCond(productCond: Prisma.Sql, wishlist: boolean) {
    const bought = Prisma.sql`EXISTS (SELECT 1 FROM "OrderItem" oi JOIN "Order" o ON o.id = oi."orderId" JOIN "Product" p ON p.id = oi."productId"
      WHERE o."userId" = u.id AND o.status <> 'CANCELLED' AND (${productCond}))`;
    if (!wishlist) return bought;
    return Prisma.sql`(${bought} OR EXISTS (SELECT 1 FROM "Wishlist" w JOIN "Product" p ON p.id = w."productId" WHERE w."userId" = u.id AND (${productCond})))`;
  }

  async segmentUserIds(a: Omit<Partial<AudienceDto>, "kind">): Promise<string[]> {
    const conds: Prisma.Sql[] = [Prisma.sql`u.role = 'CUSTOMER' AND u."isActive" = true AND u."deletedAt" IS NULL`];
    const wish = a.includeWishlist === true;

    if (a.governorates?.length) {
      const g = Prisma.join(a.governorates);
      conds.push(Prisma.sql`(EXISTS (SELECT 1 FROM "Order" o WHERE o."userId" = u.id AND o."shipGovernorate" IN (${g}))
        OR EXISTS (SELECT 1 FROM "Address" ad WHERE ad."userId" = u.id AND (ad.governorate IN (${g}) OR ad.city IN (${g}))))`);
    }
    if (a.brandIds?.length) {
      conds.push(this.interestCond(Prisma.sql`p."brandId" IN (${Prisma.join(a.brandIds)})`, wish));
    }
    if (a.categoryIds?.length) {
      const ids = await this.expandCategoryIds(a.categoryIds);
      const j = Prisma.join(ids);
      conds.push(this.interestCond(Prisma.sql`p."categoryId" IN (${j}) OR p."subcategoryId" IN (${j})`, wish));
    }
    if (a.worldIds?.length) {
      const links = await this.prisma.worldCategory.findMany({ where: { worldId: { in: a.worldIds } }, select: { categoryId: true } });
      const ids = await this.expandCategoryIds(links.map((l) => l.categoryId));
      if (!ids.length) return [];
      const j = Prisma.join(ids);
      conds.push(this.interestCond(Prisma.sql`p."categoryId" IN (${j}) OR p."subcategoryId" IN (${j})`, wish));
    }
    const live = Prisma.sql`o."userId" = u.id AND o.status <> 'CANCELLED'`;
    if (a.orderedWithinDays) {
      conds.push(Prisma.sql`EXISTS (SELECT 1 FROM "Order" o WHERE ${live} AND o."createdAt" > now() - make_interval(days => ${a.orderedWithinDays}::int))`);
    }
    if (a.inactiveDays) {
      conds.push(Prisma.sql`EXISTS (SELECT 1 FROM "Order" o WHERE ${live})
        AND NOT EXISTS (SELECT 1 FROM "Order" o WHERE ${live} AND o."createdAt" > now() - make_interval(days => ${a.inactiveDays}::int))`);
    }
    if (a.neverOrdered) {
      conds.push(Prisma.sql`NOT EXISTS (SELECT 1 FROM "Order" o WHERE ${live})`);
    }
    if (a.minOrders) {
      conds.push(Prisma.sql`(SELECT count(*) FROM "Order" o WHERE ${live}) >= ${a.minOrders}::int`);
    }
    if (a.registeredWithinDays) {
      conds.push(Prisma.sql`u."createdAt" > now() - make_interval(days => ${a.registeredWithinDays}::int)`);
    }
    const rows = await this.prisma.$queryRaw<{ id: string }[]>(
      Prisma.sql`SELECT u.id FROM "User" u WHERE ${Prisma.join(conds, " AND ")}`,
    );
    return rows.map((r) => r.id);
  }

  /** كم عميلة وكم جهازاً سيصلهم الإشعار (قبل الإرسال). */
  async previewAudience(a: AudienceDto) {
    const platform = a.platform ? { platform: a.platform } : {};
    const countDevices = async (where: Prisma.DeviceTokenWhereInput) => {
      const groups = await this.prisma.deviceToken.groupBy({
        by: ["platform"],
        where: { isActive: true, ...platform, ...where },
        _count: { _all: true },
      });
      const android = groups.find((g) => g.platform === "android")?._count._all ?? 0;
      const ios = groups.find((g) => g.platform === "ios")?._count._all ?? 0;
      return { devices: android + ios, android, ios };
    };

    let users: number | null = null;
    let usersWithDevice: number | null = null;
    let devices: { devices: number; android: number; ios: number };

    if (a.kind === "ALL") devices = await countDevices({});
    else if (a.kind === "CUSTOMERS") devices = await countDevices({ userId: { not: null } });
    else if (a.kind === "GUESTS") devices = await countDevices({ userId: null });
    else {
      const ids = a.kind === "SEGMENT" ? await this.segmentUserIds(a) : a.userIds ?? [];
      users = ids.length;
      devices = { devices: 0, android: 0, ios: 0 };
      const withDevice = new Set<string>();
      for (let i = 0; i < ids.length; i += 5000) {
        const chunk = ids.slice(i, i + 5000);
        const d = await countDevices({ userId: { in: chunk } });
        devices.devices += d.devices;
        devices.android += d.android;
        devices.ios += d.ios;
        const owners = await this.prisma.deviceToken.findMany({
          where: { isActive: true, userId: { in: chunk }, ...platform },
          select: { userId: true },
          distinct: ["userId"],
        });
        owners.forEach((o) => o.userId && withDevice.add(o.userId));
      }
      usersWithDevice = withDevice.size;
    }
    return { users, usersWithDevice, ...devices, label: await this.audienceLabel(a) };
  }

  private async audienceLabel(a: StoredAudience): Promise<string> {
    const plat = a.platform === "ios" ? " · آيفون" : a.platform === "android" ? " · أندرويد" : "";
    switch (a.kind) {
      case "ALL":
        return `الجميع (كل من ثبّت التطبيق)${plat}`;
      case "CUSTOMERS":
        return `العملاء المسجّلون${plat}`;
      case "GUESTS":
        return `الزوار بلا حساب${plat}`;
      case "TEST":
        return "تجربة لأجهزة الإدارة";
      case "USER":
      case "USERS": {
        const ids = a.userIds ?? [];
        if (ids.length === 1) {
          const u = await this.prisma.user.findUnique({ where: { id: ids[0] }, select: USER_SELECT });
          return `عميل: ${u?.name || u?.phone || u?.email || ids[0]}${plat}`;
        }
        return `${ids.length} عميل محدد${plat}`;
      }
      case "SEGMENT": {
        const parts: string[] = [];
        if (a.governorates?.length) parts.push(`المدينة: ${a.governorates.join("، ")}`);
        if (a.brandIds?.length) {
          const b = await this.prisma.brand.findMany({ where: { id: { in: a.brandIds } }, select: { name: true } });
          parts.push(`براند: ${b.map((x) => x.name).join("، ")}`);
        }
        if (a.categoryIds?.length) {
          const c = await this.prisma.category.findMany({ where: { id: { in: a.categoryIds } }, select: { name: true } });
          parts.push(`قسم: ${c.map((x) => x.name).join("، ")}`);
        }
        if (a.worldIds?.length) {
          const w = await this.prisma.world.findMany({ where: { id: { in: a.worldIds } }, select: { nameAr: true } });
          parts.push(`عالم: ${w.map((x) => x.nameAr).join("، ")}`);
        }
        if ((a.brandIds?.length || a.categoryIds?.length || a.worldIds?.length) && a.includeWishlist) parts.push("(شراء أو مفضلة)");
        if (a.orderedWithinDays) parts.push(`طلبت خلال ${a.orderedWithinDays} يوم`);
        if (a.inactiveDays) parts.push(`بلا طلب منذ ${a.inactiveDays} يوم`);
        if (a.neverOrdered) parts.push("لم تطلب بعد");
        if (a.minOrders) parts.push(`${a.minOrders}+ طلبات`);
        if (a.registeredWithinDays) parts.push(`سجّلت خلال ${a.registeredWithinDays} يوم`);
        return `${parts.join(" · ") || "كل العملاء"}${plat}`;
      }
      default:
        return a.kind;
    }
  }

  /** خيارات الجمهور: المدن من الطلبات الفعلية، والعوالم. */
  async audienceOptions() {
    const govs = await this.prisma.$queryRaw<{ name: string; customers: number }[]>(Prisma.sql`
      SELECT "shipGovernorate" AS name, count(DISTINCT "userId")::int AS customers FROM "Order"
      WHERE "shipGovernorate" IS NOT NULL AND "shipGovernorate" <> '' GROUP BY 1 ORDER BY 2 DESC LIMIT 60`);
    const worlds = await this.prisma.world.findMany({
      where: { isActive: true },
      select: { id: true, nameAr: true, slug: true },
      orderBy: { position: "asc" },
    });
    return { governorates: govs, worlds };
  }

  // ------------------------------------------------------------------ الروابط

  private buildDataPayload(link: LinkMeta, imageUrl?: string | null): Record<string, string> {
    const payload: Record<string, string> = { linkType: link.linkType };
    if (link.linkId) payload.linkId = link.linkId;
    if (link.linkSlug) payload.linkSlug = link.linkSlug;
    if (link.linkLabel) payload.linkLabel = link.linkLabel;
    if (link.externalUrl) payload.externalUrl = link.externalUrl;
    if (imageUrl) payload.imageUrl = imageUrl;
    return payload;
  }

  private async resolveLink(dto: { linkType?: string; linkId?: string; externalUrl?: string }): Promise<LinkMeta> {
    const linkType = (dto.linkType ?? NotificationLinkType.NONE) as string;
    const none: LinkMeta = { linkType: NotificationLinkType.NONE, linkId: null, linkSlug: null, linkLabel: null, externalUrl: null, imageUrl: null };

    if (linkType === NotificationLinkType.NONE) return none;

    if (linkType === NotificationLinkType.OFFERS) {
      return { ...none, linkType: NotificationLinkType.OFFERS, linkSlug: "offers", linkLabel: "العروض" };
    }

    if (linkType === NotificationLinkType.EXTERNAL_URL) {
      const url = dto.externalUrl?.trim();
      if (!url) throw new BadRequestException("externalUrl is required for EXTERNAL_URL link");
      if (!/^https?:\/\//i.test(url)) throw new BadRequestException("الرابط يجب أن يبدأ بـ https://");
      return { ...none, linkType: NotificationLinkType.EXTERNAL_URL, linkLabel: url, externalUrl: url };
    }

    if (!dto.linkId) throw new BadRequestException("linkId is required for this link type");
    const key = dto.linkId.trim();

    switch (linkType) {
      case "WORLD": {
        // التطبيق يفتح رابط موقعنا داخله: ?world=slug يلوّن الرئيسية بالعالم.
        const world = await this.prisma.world.findFirst({
          where: { OR: [{ id: key }, { slug: key }] },
          select: { id: true, slug: true, nameAr: true, coverImage: true },
        });
        if (!world) throw new BadRequestException("World not found");
        return {
          linkType: NotificationLinkType.EXTERNAL_URL,
          linkId: world.id,
          linkSlug: world.slug,
          linkLabel: world.nameAr,
          externalUrl: `${STORE_ORIGIN}/?world=${encodeURIComponent(world.slug)}`,
          imageUrl: mediaRecordToUrl(world.coverImage, true),
        };
      }
      case NotificationLinkType.ORDER: {
        const order = await this.prisma.order.findUnique({ where: { id: key }, select: { id: true, orderNumber: true } });
        if (!order) throw new BadRequestException("Order not found");
        return { ...none, linkType: NotificationLinkType.ORDER, linkId: order.id, linkSlug: order.orderNumber, linkLabel: `طلب ${order.orderNumber}` };
      }
      case NotificationLinkType.PRODUCT: {
        const product = await this.prisma.product.findFirst({
          where: { OR: [{ id: key }, { slug: key }] },
          select: {
            id: true,
            name: true,
            slug: true,
            images: { take: 1, orderBy: { position: "asc" }, include: { media: true } },
          },
        });
        if (!product) throw new BadRequestException("Product not found");
        return {
          linkType: NotificationLinkType.PRODUCT,
          linkId: product.id,
          linkSlug: product.slug,
          linkLabel: product.name,
          externalUrl: null,
          imageUrl: mediaRecordToUrl(product.images[0]?.media ?? null, true),
        };
      }
      case NotificationLinkType.CATEGORY: {
        const category = await this.prisma.category.findFirst({
          where: { OR: [{ id: key }, { slug: key }] },
          select: { id: true, name: true, slug: true, image: true },
        });
        if (!category) throw new BadRequestException("Category not found");
        return {
          linkType: NotificationLinkType.CATEGORY,
          linkId: category.id,
          linkSlug: category.slug,
          linkLabel: category.name,
          externalUrl: null,
          imageUrl: mediaRecordToUrl(category.image, true),
        };
      }
      case NotificationLinkType.BRAND: {
        const brand = await this.prisma.brand.findFirst({
          where: { OR: [{ id: key }, { slug: key }] },
          select: { id: true, name: true, slug: true, logo: true },
        });
        if (!brand) throw new BadRequestException("Brand not found");
        return {
          linkType: NotificationLinkType.BRAND,
          linkId: brand.id,
          linkSlug: brand.slug,
          linkLabel: brand.name,
          externalUrl: null,
          imageUrl: mediaRecordToUrl(brand.logo, true),
        };
      }
      case NotificationLinkType.PACKAGE: {
        const pkg = await this.prisma.package.findFirst({
          where: { OR: [{ id: key }, { slug: key }] },
          select: { id: true, name: true, slug: true, coverImage: true },
        });
        if (!pkg) throw new BadRequestException("Package not found");
        return {
          linkType: NotificationLinkType.PACKAGE,
          linkId: pkg.id,
          linkSlug: pkg.slug ?? pkg.id,
          linkLabel: pkg.name,
          externalUrl: null,
          imageUrl: mediaRecordToUrl(pkg.coverImage, true),
        };
      }
      default:
        return none;
    }
  }

  // ------------------------------------------------------------------ لوحة التحكم

  private adminRow(id: string) {
    return this.prisma.notification.findUniqueOrThrow({
      where: { id },
      include: { user: { select: USER_SELECT }, _count: { select: { reads: true, recipients: true } } },
    });
  }

  /**
   * سجل الإرسال. [scope]: campaigns (ما ترسله الإدارة)، orders (إشعارات الطلبات التلقائية)،
   * alerts (تنبيهات التوفّر)، tests (التجارب)، all.
   */
  async adminList(q: {
    page?: number;
    limit?: number;
    scope?: string;
    status?: string;
    search?: string;
    broadcastOnly?: boolean;
  }) {
    const page = Math.max(1, q.page ?? 1);
    const limit = Math.min(200, Math.max(1, q.limit ?? 20));
    const where: Prisma.NotificationWhereInput = {};
    const scope = q.broadcastOnly ? "campaigns" : q.scope ?? "all";
    if (scope === "campaigns") {
      where.isTest = false;
      where.OR = [
        { targetType: { in: [NotificationTargetType.ALL, NotificationTargetType.SEGMENT] } },
        { targetType: NotificationTargetType.USER, createdById: { not: null } },
      ];
    } else if (scope === "orders") {
      where.type = NotificationType.ORDER;
      where.targetType = NotificationTargetType.USER;
    } else if (scope === "alerts") {
      where.type = { in: [NotificationType.REMINDER, NotificationType.RESTOCK, NotificationType.LOW_STOCK] };
      where.targetType = NotificationTargetType.USER;
      where.createdById = null;
    } else if (scope === "tests") {
      where.isTest = true;
    }
    if (q.status && (Object.values(NotificationPushStatus) as string[]).includes(q.status)) {
      where.pushStatus = q.status as NotificationPushStatus;
    }
    const search = q.search?.trim();
    if (search) {
      where.AND = [
        {
          OR: [
            { title: { contains: search, mode: "insensitive" } },
            { body: { contains: search, mode: "insensitive" } },
            { user: { name: { contains: search, mode: "insensitive" } } },
            { user: { phone: { contains: search } } },
            { linkSlug: { contains: search, mode: "insensitive" } },
          ],
        },
      ];
    }
    const [total, items] = await this.prisma.$transaction([
      this.prisma.notification.count({ where }),
      this.prisma.notification.findMany({
        where,
        orderBy: [{ createdAt: "desc" }],
        skip: (page - 1) * limit,
        take: limit,
        include: { user: { select: USER_SELECT }, _count: { select: { reads: true, recipients: true } } },
      }),
    ]);
    return paginate(items, total, page, limit);
  }

  /** تفاصيل إرسال: الأجهزة، الأخطاء مجمّعة، ومن فتح الإشعار. */
  async detail(id: string) {
    const n = await this.adminRow(id);
    const [byStatus, byError, byPlatform, sample] = await Promise.all([
      this.prisma.notificationDelivery.groupBy({ by: ["status"], where: { notificationId: id }, _count: { _all: true } }),
      this.prisma.notificationDelivery.groupBy({
        by: ["errorCode"],
        where: { notificationId: id, status: { not: NotificationDeliveryStatus.SENT } },
        _count: { _all: true },
      }),
      this.prisma.notificationDelivery.groupBy({ by: ["platform", "status"], where: { notificationId: id }, _count: { _all: true } }),
      this.prisma.notificationDelivery.findMany({
        where: { notificationId: id },
        orderBy: [{ status: "desc" }, { createdAt: "asc" }],
        take: 200,
        select: { id: true, userId: true, platform: true, status: true, errorCode: true, errorMessage: true, attempts: true, updatedAt: true, token: true },
      }),
    ]);
    const userIds = [...new Set(sample.map((s) => s.userId).filter(Boolean) as string[])];
    const users = userIds.length
      ? await this.prisma.user.findMany({ where: { id: { in: userIds } }, select: USER_SELECT })
      : [];
    const userMap = new Map(users.map((u) => [u.id, u]));
    const opened = n.userId ? (n.readAt ? 1 : 0) : n._count.reads;
    return {
      notification: n,
      opened,
      byStatus: byStatus.map((g) => ({ status: g.status, count: g._count._all })),
      byError: byError.map((g) => ({ code: g.errorCode, count: g._count._all })),
      byPlatform: byPlatform.map((g) => ({ platform: g.platform, status: g.status, count: g._count._all })),
      deliveries: sample.map((s) => ({
        ...s,
        token: undefined,
        tokenTail: s.token.slice(-8),
        user: s.userId ? userMap.get(s.userId) ?? null : null,
      })),
    };
  }

  async credentialsStatus(force = false) {
    if (!force && this.credentialsCache && Date.now() - this.credentialsCache.at < 10 * 60_000) {
      return this.credentialsCache.value;
    }
    const value = await this.push.checkCredentials();
    this.credentialsCache = { at: Date.now(), value };
    return value;
  }

  async stats() {
    const since7 = new Date(Date.now() - 7 * 86_400_000);
    const since30 = new Date(Date.now() - 30 * 86_400_000);
    const [total, sent, skipped, failed, deviceGroups, inactiveDevices, scheduled, orderGroups, customersWithDevice, credentials, appBuyers] =
      await Promise.all([
        this.prisma.notification.count(),
        this.prisma.notification.count({ where: { pushStatus: NotificationPushStatus.SENT } }),
        this.prisma.notification.count({ where: { pushStatus: NotificationPushStatus.SKIPPED } }),
        this.prisma.notification.count({
          where: { pushStatus: { in: [NotificationPushStatus.FAILED, NotificationPushStatus.PARTIAL] } },
        }),
        this.prisma.$queryRaw<{ platform: string; linked: boolean; n: number }[]>(Prisma.sql`
          SELECT platform, ("userId" IS NOT NULL) AS linked, count(*)::int AS n FROM "DeviceToken" WHERE "isActive" GROUP BY 1, 2`),
        this.prisma.deviceToken.count({ where: { isActive: false } }),
        this.prisma.notification.count({ where: { pushStatus: NotificationPushStatus.SCHEDULED } }),
        this.prisma.notification.groupBy({
          by: ["pushStatus"],
          where: { type: NotificationType.ORDER, targetType: NotificationTargetType.USER, createdAt: { gte: since7 } },
          _count: { _all: true },
        }),
        this.prisma.deviceToken.findMany({ where: { isActive: true, userId: { not: null } }, select: { userId: true }, distinct: ["userId"] }),
        this.credentialsStatus(),
        this.prisma.$queryRaw<{ buyers: number; with_device: number }[]>(Prisma.sql`
          SELECT count(DISTINCT o."userId")::int AS buyers,
                 count(DISTINCT o."userId") FILTER (WHERE EXISTS (SELECT 1 FROM "DeviceToken" d WHERE d."userId" = o."userId" AND d."isActive"))::int AS with_device
          FROM "Order" o WHERE o."createdAt" > ${since30} AND o."clientRef" IS NOT NULL`),
      ]);
    const dev = (platform?: string, linked?: boolean) =>
      deviceGroups
        .filter((g) => (platform == null || g.platform === platform) && (linked == null || g.linked === linked))
        .reduce((s, g) => s + g.n, 0);
    const og = (s: NotificationPushStatus) => orderGroups.find((g) => g.pushStatus === s)?._count._all ?? 0;
    return {
      total,
      pushSent: sent,
      pushSkipped: skipped,
      pushFailed: failed,
      scheduled,
      activeDevices: dev(),
      devices: {
        active: dev(),
        android: dev("android"),
        ios: dev("ios"),
        linked: dev(undefined, true),
        guests: dev(undefined, false),
        inactive: inactiveDevices,
        customersWithDevice: customersWithDevice.length,
      },
      orders7d: {
        total: orderGroups.reduce((s, g) => s + g._count._all, 0),
        sent: og(NotificationPushStatus.SENT),
        partial: og(NotificationPushStatus.PARTIAL),
        failed: og(NotificationPushStatus.FAILED),
        noDevice: og(NotificationPushStatus.SKIPPED),
      },
      appBuyers30d: { buyers: appBuyers[0]?.buyers ?? 0, withDevice: appBuyers[0]?.with_device ?? 0 },
      fcmEnabled: this.push.isEnabled(),
      fcm: { ...this.push.info(), credentialsOk: credentials.ok, credentialsError: credentials.error ?? null },
    };
  }

  // ------------------------------------------------------------------ قوالب الطلبات

  async orderTemplates(): Promise<OrderTemplates> {
    if (this.templatesCache && Date.now() - this.templatesCache.at < 30_000) return this.templatesCache.value;
    const row = await this.prisma.setting.findUnique({ where: { key: ORDER_TEMPLATE_SETTING_KEY } });
    const value = mergeTemplates(row?.value);
    this.templatesCache = { at: Date.now(), value };
    return value;
  }

  async orderTemplatesForAdmin() {
    const templates = await this.orderTemplates();
    return ORDER_TEMPLATE_META.map((m) => ({
      ...m,
      ...templates[m.kind],
      defaults: DEFAULT_ORDER_TEMPLATES[m.kind],
      preview: { title: renderTemplate(templates[m.kind].title, SAMPLE_VARS), body: renderTemplate(templates[m.kind].body, SAMPLE_VARS) },
    }));
  }

  async saveOrderTemplates(input: Record<string, { enabled: boolean; title: string; body: string }>) {
    const current = await this.orderTemplates();
    const next = { ...current };
    for (const [kind, t] of Object.entries(input ?? {})) {
      if (!isOrderNoticeKind(kind)) throw new BadRequestException(`نوع غير معروف: ${kind}`);
      const title = String(t?.title ?? "").trim();
      const body = String(t?.body ?? "").trim();
      if (!title || !body) throw new BadRequestException("العنوان والنص مطلوبان لكل قالب");
      if (title.length > 120 || body.length > 500) throw new BadRequestException("القالب أطول من المسموح");
      const unknown = [...`${title} ${body}`.matchAll(/\{(\w+)\}/g)]
        .map((m) => m[1])
        .filter((v) => !ORDER_TEMPLATE_META.find((m) => m.kind === kind)!.vars.includes(v));
      if (unknown.length) throw new BadRequestException(`متغير غير متاح في «${kind}»: {${unknown[0]}}`);
      next[kind] = { enabled: t.enabled === true, title, body };
    }
    await this.prisma.setting.upsert({
      where: { key: ORDER_TEMPLATE_SETTING_KEY },
      create: { key: ORDER_TEMPLATE_SETTING_KEY, value: next as unknown as Prisma.InputJsonValue },
      update: { value: next as unknown as Prisma.InputJsonValue },
    });
    this.templatesCache = { at: Date.now(), value: next };
    return this.orderTemplatesForAdmin();
  }

  remove(id: string) {
    return this.prisma.notification.delete({ where: { id } }).then(() => ({ success: true }));
  }
}
