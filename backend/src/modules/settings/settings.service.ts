import { Injectable } from "@nestjs/common";
import { HomeFeedCacheService } from "../../common/home-feed-cache.service";
import { getCached, setCached } from "../../common/memory-cache.util";
import { PrismaService } from "../../common/prisma.service";

export const DEFAULT_STORE_SETTINGS = {
  storeName: "ديما الحياة",
  currency: "د.ع",
  whatsapp: "+9647700000000",
  supportPhone: "+9647700000000",
  taxPercent: 0,
  shippingFee: 5000,
  freeShippingThreshold: 50000,
  cashOnDelivery: true,
  cardPaymentEnabled: true,
  emailOrders: "orders@alhayaa.com",
  flashSaleEndsAt: null as string | null,
  // نقاط الولاء: كل نقطة = 1 د.ع، الكسب 1% من الطلب، الاستخدام بمضاعفات 250.
  firstOrderBonusPoints: 500,
  loyaltyPointValue: 1,
  loyaltyEarnPercent: 1,
  loyaltyRedeemStep: 250,
  lowStockThreshold: 5,
  stockAlertPushEnabled: true,
  stockAlertCooldownHours: 24,
  pickupEnabled: true,
  // تغليف الهدية: رسوم تُضاف لطلب «هذا الطلب هدية» (د.ع، 0 = مجاناً).
  giftWrapFee: 3000,
  pickupAddress: "فرع الكرادة — شارع أبو نؤاس، بغداد",
  pickupHours: "10:00 – 22:00 يومياً",
  // تحديث التطبيق: أحدث إصدار في المتجر وأقل إصدار مسموح (أقدم منه = تحديث إجباري).
  appUpdateEnabled: true,
  appLatestAndroid: "1.0.0",
  appMinAndroid: "1.0.0",
  appStoreUrlAndroid: "https://play.google.com/store/apps/details?id=com.deemaalhayat.app",
  appLatestIos: "1.0.0",
  appMinIos: "1.0.0",
  appStoreUrlIos: "",
  appUpdateMessage: "نسخة جديدة من ديما الحياة بمزايا وتحسينات — حدّثيها للحصول على أفضل تجربة.",
  // إعدادات ظهور واجهة المتجر (تطبيق الهاتف)
  hideEmptyBrands: false,
  hideEmptyCategories: false,
  hideEmptySubcategories: false,
  hideEmptyTertiary: false,
  hideOutOfStock: false,
  hideProductsWithoutImages: false,
  // رف «اطلبيها مرة ثانية» في التطبيق (يعمل مع كل نسخ التطبيق: الإخفاء = قائمة فارغة).
  showBuyAgain: true,
  // «براندات في المقدمة»: منتجات هذه البراندات أولاً داخل هذه الأقسام الرئيسية.
  priorityBrandIds: [] as string[],
  priorityCategoryIds: [] as string[],
  // ---- طلبات التطبيق: التجهيز بالمسح والمبالغ ----
  /** حجز كميات الطلبات المفتوحة غير المفوترة من مخزون الموقع عند كل رفعة مخزون من الكاشير. */
  orderStockReservation: false,
  /** تقريب مبلغ الدفع عند الاستلام للأسفل (هاي إكسبريس تقرّب للأعلى لأقرب 250). */
  codRoundingStep: 250,
  /** نقص أكبر من هذه النسبة من قيمة الأصناف يحتاج موافقة المدير لإنهاء التجهيز. */
  pickApprovalShortagePercent: 50,
  /** إضافات مدفوعة أكبر من هذا المبلغ (د.ع) تحتاج موافقة المدير. */
  pickApprovalExtraAmount: 25000,
  // إعلان عند فتح التطبيق: صورة طولية بزر إغلاق، والضغط عليها يفتح الرابط.
  launchPopup: {
    enabled: false,
    title: "",
    imageId: null as string | null,
    linkType: null as string | null,
    linkValue: null as string | null,
    link: null as string | null,
    startsAt: null as string | null,
    endsAt: null as string | null,
    /** once = مرة واحدة لكل إعلان، daily = مرة كل يوم، always = كل فتح للتطبيق */
    frequency: "daily" as "once" | "daily" | "always",
  },
};

/** رسوم تغليف الهدية من الإعدادات — رقم صحيح غير سالب (افتراضياً 3000 د.ع). */
export function giftWrapFeeOf(settings: Record<string, unknown>): number {
  const v = Number(settings.giftWrapFee ?? DEFAULT_STORE_SETTINGS.giftWrapFee);
  return Number.isFinite(v) && v > 0 ? Math.round(v) : 0;
}

const SETTINGS_KEY = "store";
const SETTINGS_CACHE_MS = 60_000;

@Injectable()
export class SettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly homeFeedCache: HomeFeedCacheService,
  ) {}

  async getAll() {
    const cached = getCached<typeof DEFAULT_STORE_SETTINGS & Record<string, unknown>>(
      "settings:store",
    );
    if (cached) return cached;

    const row = await this.prisma.setting.findUnique({ where: { key: SETTINGS_KEY } });
    const merged = { ...DEFAULT_STORE_SETTINGS, ...(row?.value as object ?? {}) };
    setCached("settings:store", merged, SETTINGS_CACHE_MS);
    return merged;
  }

  async update(data: Record<string, unknown>) {
    const current = await this.getAll();
    const merged = { ...current, ...data };
    await this.prisma.setting.upsert({
      where: { key: SETTINGS_KEY },
      create: { key: SETTINGS_KEY, value: merged },
      update: { value: merged },
    });
    setCached("settings:store", merged, SETTINGS_CACHE_MS);
    await this.homeFeedCache.invalidateAll();
    return merged;
  }

  async getShipping(subtotal: number) {
    const s = await this.getAll();
    const fee = Number(s.shippingFee ?? DEFAULT_STORE_SETTINGS.shippingFee);
    const threshold = Number(s.freeShippingThreshold ?? DEFAULT_STORE_SETTINGS.freeShippingThreshold);
    // صفر أو أقل = لا توصيل مجاني بقيمة الطلب.
    return threshold > 0 && subtotal >= threshold ? 0 : fee;
  }
}
