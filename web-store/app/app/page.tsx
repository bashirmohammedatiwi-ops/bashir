import type { Metadata } from "next";
import Link from "next/link";
import { Phone } from "@/components/app-page/Phone";
import { StoreBadges } from "@/components/app-page/StoreBadges";
import { ProductCard } from "@/components/product/ProductCard";
import { Icon } from "@/components/ui/Icon";
import { getProducts } from "@/lib/data";
import { APP_STORE_URL, PLAY_STORE_URL, STORE_NAME } from "@/lib/config";

const TITLE = "حمّلي تطبيق ديما الحياة";
const DESC = "مكياج وعناية وعطور أصلية 100% من أكثر من 240 علامة عالمية، عروض حصرية على التطبيق، توصيل لكل محافظات العراق بـ 2,000 دينار والدفع عند الاستلام.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESC,
  alternates: { canonical: "/app" },
  openGraph: { title: `${TITLE} — ${STORE_NAME}`, description: DESC, url: "/app", images: [{ url: "/app-page/og-app.png", width: 1200, height: 630 }] },
  twitter: { card: "summary_large_image", title: TITLE, description: DESC, images: ["/app-page/og-app.png"] },
};

const FEATURES: { icon: "tag" | "bell" | "truck" | "sparkle" | "gift" | "cash"; title: string; text: string }[] = [
  { icon: "tag", title: "عروض حصرية للتطبيق", text: "خصومات وكوبونات لا تجدينها في المحل — تصلكِ أول بأول." },
  { icon: "bell", title: "إشعار بكل عرض جديد", text: "نبلّغكِ لما ينزل خصم على ماركتكِ أو يرجع منتجكِ للمخزون." },
  { icon: "truck", title: "تتبّعي طلبكِ لحظة بلحظة", text: "من التجهيز حتى باب بيتكِ، مع إشعار عند كل خطوة." },
  { icon: "sparkle", title: "دليل البشرة ومساعد ذكي", text: "اختبار قصير يحدد نوع بشرتكِ ويقترح روتينكِ المناسب." },
  { icon: "gift", title: "نقاط مع كل طلب", text: "اجمعي نقاطاً على مشترياتكِ واستعمليها كخصم بطلبكِ القادم." },
  { icon: "cash", title: "الدفع عند الاستلام", text: "ادفعي نقداً لما يوصلكِ الطلب — بلا بطاقات وبلا تعقيد." },
];

const SCREENS = [
  { src: "/app-page/shot-01_home.webp", alt: "الرئيسية — كل جمالكِ في مكان واحد" },
  { src: "/app-page/shot-07_offers.webp", alt: "العروض والكوبونات اليومية" },
  { src: "/app-page/shot-02_product.webp", alt: "صفحة المنتج — اختاري درجتكِ بثقة" },
  { src: "/app-page/shot-05_skin.webp", alt: "دليل البشرة" },
  { src: "/app-page/shot-03_scent.webp", alt: "عطور أصلية 100%" },
  { src: "/app-page/shot-04_gifts.webp", alt: "هدايا جاهزة لكل مناسبة" },
  { src: "/app-page/shot-06_men.webp", alt: "أناقة الرجل" },
  { src: "/app-page/shot-08_brands.webp", alt: "أكثر من 240 علامة عالمية" },
];

const FAQ = [
  { q: "هل التطبيق مجاني؟", a: "نعم، التطبيق مجاني على App Store وGoogle Play." },
  { q: "كم سعر التوصيل؟", a: "2,000 دينار لكل محافظات العراق ولكل المناطق، والدفع عند الاستلام." },
  { q: "هل المنتجات أصلية؟", a: "كل منتجاتنا أصلية 100% من الوكلاء والموزعين المعتمدين." },
  { q: "هل أقدر أطلب من الموقع بدل التطبيق؟", a: "أكيد — نفس المنتجات والأسعار على الموقع، والتطبيق يضيف الإشعارات وتتبّع الطلب." },
];

export default async function AppLandingPage() {
  const offers = await getProducts({ isPromo: "1", inStock: "1", sort: "popular", page: 1, limit: 8 }).catch(() => null);
  const products = (offers?.data ?? []).slice(0, 8);

  return (
    <div className="overflow-x-clip">
      {/* ===== البطل ===== */}
      <section className="relative isolate overflow-hidden bg-night text-white">
        <div className="pointer-events-none absolute inset-0 -z-10" aria-hidden>
          <div className="absolute -right-32 -top-40 h-[520px] w-[520px] rounded-full bg-[#8A55C9] opacity-50 blur-[120px]" />
          <div className="absolute -bottom-48 -left-24 h-[480px] w-[480px] rounded-full bg-[#E0457B] opacity-35 blur-[120px]" />
          <div className="absolute inset-0 bg-[radial-gradient(rgba(255,255,255,.08)_1px,transparent_1px)] [background-size:22px_22px]" />
        </div>
        <div className="container grid items-center gap-10 py-12 md:py-20 lg:grid-cols-[1.05fr_1fr]">
          <div className="animate-fade-up">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-sm font-bold ring-1 ring-white/15 backdrop-blur">
              <img src="/icon-192.png" alt="" className="h-6 w-6 rounded-lg" />
              تطبيق {STORE_NAME}
            </div>
            <h1 className="mt-5 text-[40px] font-extrabold leading-[1.15] tracking-tight md:text-6xl">
              جمالكِ كلّه…
              <br />
              <span className="bg-gradient-to-l from-[#F0A7C4] via-[#FFD1E3] to-[#C9A7F2] bg-clip-text text-transparent">بلمسة من جيبكِ</span>
            </h1>
            <p className="mt-5 max-w-xl text-lg leading-relaxed text-white/80">
              مكياج وعناية وعطور <b className="text-white">أصلية 100%</b> من أكثر من 240 علامة عالمية، مع <b className="text-white">عروض حصرية على التطبيق</b> وتوصيل لكل محافظات العراق بـ{" "}
              <b className="text-white">2,000 دينار</b> فقط.
            </p>
            <StoreBadges tone="dark" className="mt-8" />
            <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-3 text-sm text-white/80">
              <li className="flex items-center gap-2"><Icon name="shield" size={18} className="text-[#7FE3B0]" /> أصلي 100%</li>
              <li className="flex items-center gap-2"><Icon name="truck" size={18} className="text-[#F0A7C4]" /> توصيل 2,000 لكل العراق</li>
              <li className="flex items-center gap-2"><Icon name="cash" size={18} className="text-[#FFD37A]" /> الدفع عند الاستلام</li>
            </ul>
          </div>

          <div className="relative mx-auto h-[460px] w-full max-w-[460px] md:h-[560px]">
            <div className="absolute inset-x-10 bottom-4 top-10 rounded-[3rem] bg-gradient-to-b from-white/10 to-white/0 ring-1 ring-white/10" aria-hidden />
            <Phone src="/app-page/screen-07_offers.webp" alt="شاشة العروض في التطبيق" className="absolute left-0 top-16 w-[44%] -rotate-[8deg] opacity-95 md:top-20" />
            <Phone src="/app-page/screen-03_scent.webp" alt="شاشة العطور في التطبيق" className="absolute right-0 top-16 w-[44%] rotate-[8deg] opacity-95 md:top-20" />
            <Phone src="/app-page/screen-01_home.webp" alt="الشاشة الرئيسية للتطبيق" priority className="absolute left-1/2 top-0 z-10 w-[52%] -translate-x-1/2" />
            <div className="absolute bottom-6 right-2 z-20 flex items-center gap-2 rounded-2xl bg-white px-3 py-2 text-night shadow-float md:right-0">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-sale/10 text-sale"><Icon name="bell" size={18} /></span>
              <span className="text-xs leading-tight"><b className="block text-sm">عرض جديد على ماركتكِ</b>يوصلكِ إشعار أول بأول</span>
            </div>
          </div>
        </div>
      </section>

      {/* ===== لماذا التطبيق ===== */}
      <section className="container py-14 md:py-20">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-sm font-extrabold tracking-wide text-[#7A45B8]">ليش التطبيق؟</p>
          <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-ink md:text-4xl">كل اللي تحتاجينه… وأكثر</h2>
          <p className="mt-3 text-ink-muted">نفس متجر {STORE_NAME} اللي تعرفينه، بتجربة أسرع وميزات ما تلقينها بغيره.</p>
        </div>
        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f, i) => (
            <div key={f.title} className="group rounded-3xl bg-surface p-6 shadow-card ring-1 ring-hairline transition hover:-translate-y-1 hover:shadow-float" style={{ animationDelay: `${i * 60}ms` }}>
              <span className="grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-[#A26BDF] to-[#7A45B8] text-white shadow-[0_14px_30px_-14px_rgba(122,69,184,.8)]">
                <Icon name={f.icon} size={22} />
              </span>
              <h3 className="mt-4 text-lg font-extrabold text-ink">{f.title}</h3>
              <p className="mt-1.5 text-[15px] leading-relaxed text-ink-muted">{f.text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ===== لقطات من التطبيق ===== */}
      <section className="bg-canvas-warm py-14 md:py-20">
        <div className="container">
          <div className="flex items-end justify-between gap-4">
            <div>
              <p className="text-sm font-extrabold tracking-wide text-[#7A45B8]">جولة سريعة</p>
              <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-ink md:text-4xl">شوفي التطبيق من الداخل</h2>
            </div>
            <p className="hidden text-sm text-ink-muted md:block">اسحبي لتشاهدي المزيد ←</p>
          </div>
          <div className="scroll-row mt-8">
            {SCREENS.map((s) => (
              <figure key={s.src} className="w-[62%] flex-none snap-start sm:w-[38%] md:w-[26%] lg:w-[21%]">
                <img src={s.src} alt={s.alt} width={540} height={1080} loading="lazy" decoding="async" className="h-auto w-full rounded-[1.75rem] shadow-card ring-1 ring-hairline" />
              </figure>
            ))}
          </div>
        </div>
      </section>

      {/* ===== عروض شغّالة الآن ===== */}
      {products.length > 0 && (
        <section className="container py-14 md:py-20">
          <div className="flex items-end justify-between gap-4">
            <div>
              <p className="text-sm font-extrabold tracking-wide text-sale">عروض شغّالة الآن</p>
              <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-ink md:text-4xl">خصومات حقيقية بانتظاركِ</h2>
            </div>
            <Link href="/offers" className="btn-ghost h-10 shrink-0 px-4 text-sm">كل العروض</Link>
          </div>
          <div className="mt-8 grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
            {products.map((p, i) => (
              <ProductCard key={p.id} product={p} priority={i < 4} />
            ))}
          </div>
        </section>
      )}

      {/* ===== الدعوة الأخيرة ===== */}
      <section className="container pb-14 md:pb-20">
        <div className="relative isolate overflow-hidden rounded-[2.25rem] bg-gradient-to-l from-[#8A55C9] via-[#A0509E] to-[#E0457B] p-8 text-white shadow-float md:p-12">
          <div className="pointer-events-none absolute -left-16 -top-16 -z-10 h-64 w-64 rounded-full bg-white/15 blur-2xl" aria-hidden />
          <div className="grid items-center gap-8 md:grid-cols-[1fr_auto]">
            <div>
              <h2 className="text-3xl font-extrabold leading-tight md:text-4xl">حمّلي التطبيق الآن</h2>
              <p className="mt-3 max-w-lg text-white/85">مجاني على آيفون وأندرويد. سجّلي برقم هاتفكِ وابدئي التسوّق خلال دقيقة.</p>
              <StoreBadges tone="dark" className="mt-6" />
              <Link href="/" className="mt-5 inline-flex items-center gap-1.5 text-sm font-bold text-white/90 underline-offset-4 hover:underline">
                أو تسوّقي الآن من الموقع <Icon name="arrowLeft" size={16} />
              </Link>
            </div>
            <div className="hidden flex-col items-center gap-2 md:flex">
              <div className="rounded-3xl bg-white p-4 shadow-float">
                <img src="/app-page/qr.svg" alt="رمز QR لتحميل التطبيق" width={150} height={150} className="h-[150px] w-[150px]" />
              </div>
              <span className="text-xs font-bold text-white/85">امسحي الرمز بكاميرا هاتفكِ</span>
            </div>
          </div>
        </div>
      </section>

      {/* ===== أسئلة سريعة ===== */}
      <section className="container pb-16 md:pb-24">
        <h2 className="text-center text-2xl font-extrabold text-ink md:text-3xl">أسئلة سريعة</h2>
        <div className="mx-auto mt-8 grid max-w-3xl gap-3">
          {FAQ.map((f) => (
            <details key={f.q} className="group rounded-2xl bg-surface p-5 shadow-card ring-1 ring-hairline open:ring-[#A26BDF]/50">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-extrabold text-ink">
                {f.q}
                <Icon name="chevronDown" size={18} className="flex-none text-ink-muted transition group-open:rotate-180" />
              </summary>
              <p className="mt-3 leading-relaxed text-ink-muted">{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "MobileApplication",
            name: STORE_NAME,
            operatingSystem: "iOS, Android",
            applicationCategory: "ShoppingApplication",
            offers: { "@type": "Offer", price: "0", priceCurrency: "IQD" },
            installUrl: [APP_STORE_URL, PLAY_STORE_URL],
          }),
        }}
      />
    </div>
  );
}
