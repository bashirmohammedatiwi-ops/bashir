import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import * as admin from "firebase-admin";
import * as fs from "fs";
import * as path from "path";
import { rewriteMediaUrl } from "../../common/media-url.util";

const MEDIA_VARIANT_SUFFIX = /_(?:large|medium|small|thumb)(?=\.[a-z0-9]+$)/i;
const fileExists = (p: string) => fs.promises.access(p).then(() => true, () => false);

export type PushPayload = {
  title: string;
  body: string;
  imageUrl?: string | null;
  data: Record<string, string>;
  /** مدة بقاء الإشعار عند Google إن كان الهاتف مطفأً (ثوانٍ). */
  ttlSeconds?: number;
};

/** نتيجة كل توكن على حدة — تُحفظ في NotificationDelivery. */
export type TokenResult = {
  token: string;
  ok: boolean;
  /** التوكن لم يعد صالحاً — يُعطَّل الجهاز. */
  invalid: boolean;
  code?: string;
  message?: string;
};

export type PushSendResult = {
  sent: number;
  failed: number;
  skipped: boolean;
  invalidTokens: string[];
  results: TokenResult[];
  error?: string;
};

/**
 * أخطاء تعني أن التوكن نفسه لم يعد صالحاً (حُذف التطبيق، تغيّر التوكن، أو من مشروع Firebase آخر).
 * ما عداها (شبكة، حصة، خادم Google) فشل مؤقت تُعاد محاولته.
 */
const INVALID_TOKEN_CODES = new Set([
  "messaging/registration-token-not-registered",
  "messaging/invalid-registration-token",
  "messaging/mismatched-credential",
]);

/** أخطاء الاعتماد/الإعداد: تصيب كل التوكنات — تُسجَّل كخطأ عام للإرسال. */
const CREDENTIAL_CODES = new Set([
  "messaging/third-party-auth-error",
  "messaging/authentication-error",
  "app/invalid-credential",
  "messaging/server-unavailable",
  "messaging/internal-error",
]);

@Injectable()
export class PushService implements OnModuleInit {
  private readonly logger = new Logger(PushService.name);
  private messaging: admin.messaging.Messaging | null = null;
  private enabled = false;
  private projectId: string | null = null;
  private initError: string | null = null;

  constructor(private readonly config: ConfigService) {}

  onModuleInit() {
    this.initFirebase();
  }

  isEnabled() {
    return this.enabled;
  }

  info() {
    return { enabled: this.enabled, projectId: this.projectId, initError: this.initError };
  }

  private initFirebase() {
    try {
      const rawJson = this.config.get<string>("FIREBASE_SERVICE_ACCOUNT_JSON");
      const path = this.config.get<string>("FIREBASE_SERVICE_ACCOUNT_PATH");
      let credentials: (admin.ServiceAccount & { project_id?: string }) | null = null;

      if (rawJson?.trim()) {
        credentials = JSON.parse(rawJson) as admin.ServiceAccount;
      } else if (path?.trim() && fs.existsSync(path)) {
        credentials = JSON.parse(fs.readFileSync(path, "utf8")) as admin.ServiceAccount;
      }

      if (!credentials) {
        this.initError = "Firebase غير مُعدّ على السيرفر (لا ملف اعتماد)";
        this.logger.warn("Firebase not configured — push notifications will be saved in-app only");
        return;
      }

      if (!admin.apps.length) {
        admin.initializeApp({ credential: admin.credential.cert(credentials) });
      }
      this.messaging = admin.messaging();
      this.projectId = credentials.projectId ?? credentials.project_id ?? null;
      this.enabled = true;
      this.logger.log(`Firebase Cloud Messaging initialized (project ${this.projectId ?? "?"})`);
    } catch (err) {
      this.initError = err instanceof Error ? err.message : String(err);
      this.logger.error(`Firebase init failed: ${this.initError}`);
    }
  }

  /**
   * فحص الاعتماد فعلياً: يطلب access token من Google (مفتاح محذوف أو منتهي يفشل هنا)،
   * ثم إرسال تجريبي (validate_only) لتوكن وهمي — يجب أن يُرفض التوكن لا الاعتماد.
   */
  async checkCredentials(): Promise<{ ok: boolean; projectId: string | null; error?: string }> {
    if (!this.enabled || !this.messaging) {
      return { ok: false, projectId: this.projectId, error: this.initError ?? "Firebase غير مفعّل" };
    }
    try {
      const app = admin.app();
      await app.options.credential?.getAccessToken();
    } catch (err) {
      return { ok: false, projectId: this.projectId, error: `الاعتماد مرفوض من Google: ${errMessage(err)}` };
    }
    try {
      await this.messaging.send({ token: "credential-check-invalid-token", data: { ping: "1" } }, true);
      return { ok: true, projectId: this.projectId };
    } catch (err) {
      const code = (err as { code?: string })?.code ?? "";
      if (code === "messaging/invalid-argument" || INVALID_TOKEN_CODES.has(code)) {
        return { ok: true, projectId: this.projectId };
      }
      return { ok: false, projectId: this.projectId, error: `${code} ${errMessage(err)}`.trim() };
    }
  }

  /** FCM يحتاج رابط صورة مطلق https لعرض الصورة الكبيرة. */
  static toAbsoluteImageUrl(raw?: string | null): string | undefined {
    const rewritten = rewriteMediaUrl(raw?.trim() || null);
    if (!rewritten) return undefined;

    if (rewritten.startsWith("https://") || rewritten.startsWith("http://")) {
      return rewritten.replace(/^http:\/\//i, "https://");
    }

    const publicBase = (process.env.MEDIA_PUBLIC_BASE_URL || "https://deemaalhayat.com/media").replace(/\/$/, "");
    const origin = publicBase.replace(/\/media$/i, "") || "https://deemaalhayat.com";

    if (rewritten.startsWith("/media")) return `${origin}${rewritten}`;
    if (rewritten.startsWith("/")) return `${origin}${rewritten}`;
    if (rewritten.startsWith("media/")) return `${origin}/${rewritten}`;
    return `${publicBase}/${rewritten.replace(/^\//, "")}`;
  }

  /** مسار الملف على القرص لصورة من وسائطنا (/media/...)، أو null لرابط خارجي. */
  private static localMediaFile(absUrl: string): string | null {
    let pathname: string;
    try {
      pathname = decodeURIComponent(new URL(absUrl).pathname);
    } catch {
      return null;
    }
    if (!pathname.startsWith("/media/")) return null;
    const root = path.resolve(process.env.MEDIA_ROOT ?? "./uploads");
    const file = path.resolve(root, pathname.slice("/media/".length));
    return file.startsWith(root + path.sep) ? file : null;
  }

  /**
   * رابط صورة الإشعار بعد التأكد أن الملف موجود فعلاً. نسخ الصورة (_large.jpg …) تُولَّد في
   * الخلفية بعد الرفع، والإشعار المرسل فوراً كانت هواتفه تطلب الصورة قبل وجودها فتأخذ 404
   * (وnginx يحفظ الـ404 دقيقة)، فيظهر الإشعار بلا صورة. ننتظر النسخة حتى [waitMs]، وإلا
   * نرجع للأصل .jpg المكتوب لحظة الرفع. AVIF يُستبدل بـ JPG (أندرويد قبل 12 لا يفكّه).
   */
  static async readyImageUrl(raw?: string | null, waitMs = 20_000): Promise<string | undefined> {
    let url = PushService.toAbsoluteImageUrl(raw);
    if (!url) return undefined;
    let file = PushService.localMediaFile(url);
    if (!file) return url;
    if (/\.avif$/i.test(file)) {
      url = url.replace(/\.avif(?=$|\?)/i, ".jpg");
      file = file.replace(/\.avif$/i, ".jpg");
    }
    const deadline = Date.now() + Math.max(0, waitMs);
    for (;;) {
      if (await fileExists(file)) return url;
      if (!MEDIA_VARIANT_SUFFIX.test(file) || Date.now() >= deadline) break;
      await new Promise((r) => setTimeout(r, 500));
    }
    // الأصل بلا لاحقة النسخة: .jpg ثم .webp
    for (const ext of [".jpg", ".webp"]) {
      const f = file.replace(MEDIA_VARIANT_SUFFIX, "").replace(/\.[a-z0-9]+$/i, ext);
      if (f !== file && (await fileExists(f))) {
        return url.replace(/_(?:large|medium|small|thumb)(\.[a-z0-9]+)(?=$|\?)/i, "$1").replace(/\.[a-z0-9]+(?=$|\?)/i, ext);
      }
    }
    return url;
  }

  /** بيانات FCM نصوص فقط، ومفاتيح Google المحجوزة ممنوعة. */
  private stringifyData(data: Record<string, string>): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(data)) {
      if (value == null) continue;
      if (key === "from" || key === "notification" || key === "message_type" || key === "collapse_key") continue;
      if (key.startsWith("google.") || key.startsWith("gcm.")) continue;
      const s = String(value).trim();
      if (!s) continue;
      out[key] = s;
    }
    return out;
  }

  buildMessage(payload: PushPayload): Omit<admin.messaging.MulticastMessage, "tokens"> {
    const imageUrl = PushService.toAbsoluteImageUrl(payload.imageUrl);
    const data = this.stringifyData({
      ...payload.data,
      title: payload.title,
      body: payload.body,
      ...(imageUrl ? { imageUrl } : {}),
      click_action: "FLUTTER_NOTIFICATION_CLICK",
    });
    const ttl = payload.ttlSeconds;
    return {
      notification: {
        title: payload.title,
        body: payload.body,
        ...(imageUrl ? { imageUrl } : {}),
      },
      data,
      android: {
        priority: "high",
        ...(ttl ? { ttl: ttl * 1000 } : {}),
        notification: {
          channelId: "alhayaa_notifications",
          sound: "default",
          icon: "ic_notification",
          color: "#0B8F7A",
          ...(imageUrl ? { imageUrl } : {}),
          clickAction: "FLUTTER_NOTIFICATION_CLICK",
        },
      },
      apns: {
        headers: {
          "apns-priority": "10",
          ...(ttl ? { "apns-expiration": String(Math.floor(Date.now() / 1000) + ttl) } : {}),
        },
        payload: {
          aps: {
            sound: "default",
            badge: 1,
            ...(imageUrl ? { mutableContent: true } : {}),
          },
        },
        fcmOptions: imageUrl ? { imageUrl } : undefined,
      },
    };
  }

  /**
   * يرسل لكل توكن ويعيد نتيجة كل واحد. [dryRun]: Google يتحقق من الرسالة والتوكن ولا يوصلها لأي هاتف.
   */
  async sendToTokens(tokens: string[], payload: PushPayload, opts: { dryRun?: boolean } = {}): Promise<PushSendResult> {
    const unique = [...new Set(tokens.filter(Boolean))];
    if (!unique.length) {
      return { sent: 0, failed: 0, skipped: true, invalidTokens: [], results: [], error: "لا أجهزة مسجّلة لهذا الجمهور" };
    }

    if (!this.enabled || !this.messaging) {
      return { sent: 0, failed: 0, skipped: true, invalidTokens: [], results: [], error: this.initError ?? "Firebase غير مفعّل" };
    }

    const CHUNK = 500;
    const message = this.buildMessage(payload);
    const results: TokenResult[] = [];
    let batchError: string | undefined;

    for (let i = 0; i < unique.length; i += CHUNK) {
      const batch = unique.slice(i, i + CHUNK);
      try {
        const response = await this.messaging.sendEachForMulticast({ ...message, tokens: batch }, opts.dryRun === true);
        response.responses.forEach((res, idx) => {
          const token = batch[idx];
          if (res.success) {
            results.push({ token, ok: true, invalid: false });
            return;
          }
          const code = res.error?.code ?? "unknown";
          const msg = res.error?.message ?? "";
          if (CREDENTIAL_CODES.has(code)) batchError = `${code} ${msg}`.trim();
          results.push({ token, ok: false, invalid: INVALID_TOKEN_CODES.has(code), code, message: msg.slice(0, 300) });
        });
      } catch (err) {
        const code = (err as { code?: string })?.code ?? "batch-error";
        batchError = `${code} ${errMessage(err)}`.trim();
        this.logger.error(`FCM batch failed (${batch.length} tokens): ${batchError}`);
        for (const token of batch) results.push({ token, ok: false, invalid: false, code, message: errMessage(err).slice(0, 300) });
      }
    }

    const sent = results.filter((r) => r.ok).length;
    const failed = results.length - sent;
    const invalidTokens = results.filter((r) => r.invalid).map((r) => r.token);
    if (failed) {
      const byCode = new Map<string, number>();
      for (const r of results) if (!r.ok) byCode.set(r.code ?? "?", (byCode.get(r.code ?? "?") ?? 0) + 1);
      this.logger.warn(
        `FCM ${opts.dryRun ? "dry-run " : ""}sent=${sent} failed=${failed} [${[...byCode].map(([c, n]) => `${c}×${n}`).join(", ")}]`,
      );
    }
    return { sent, failed, skipped: false, invalidTokens, results, error: batchError };
  }
}

function errMessage(err: unknown) {
  return err instanceof Error ? err.message : String(err);
}
