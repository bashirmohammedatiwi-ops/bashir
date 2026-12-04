"use client";
/* eslint-disable @next/next/no-img-element */
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import Link from "next/link";
import { useEffect, useState } from "react";
import { BuyAgain } from "../account/BuyAgain";
import { RoutineCard } from "../beauty/PackageCards";
import { useHydrated, useSettings } from "../Providers";
import { ProductRow } from "../product/ProductRow";
import { Icon } from "../ui/Icon";
import { SectionHeader } from "../ui/SectionHeader";
import { BrandStrip } from "./Sections";
import { CouponsShelf } from "./CouponsShelf";
import { api } from "@/lib/api";
import { formatNumber, formatPrice } from "@/lib/format";
import { useWishlist } from "@/lib/hooks/wishlist";
import { isGiftWorld, type ShelfKind } from "@/lib/homeSlots";
import { mediaUrl } from "@/lib/media";
import { SKIN, loadSkin, type SkinProfile } from "@/lib/skin";
import { cartCount, cartSubtotal, useCart } from "@/lib/stores/cart";
import { useUi } from "@/lib/stores/ui";
import type { BeautyPackage, Brand, Category, Paged, Product, World } from "@/lib/types";

export type ShelfContext = { world: World | null; worlds: World[]; categories: Category[]; brands: Brand[] };

/** الرفوف الشخصية في الرئيسية — كل رفّ يخفي نفسه إن لم يكن لديه ما يعرضه (مثل التطبيق). */
export function HomeShelf({ kind, ctx }: { kind: ShelfKind; ctx: ShelfContext }) {
  switch (kind) {
    case "cart":
      return <CartReminder />;
    case "coupons":
      return <CouponsShelf world={ctx.world?.slug} />;
    case "buyAgain":
      return <BuyAgain />;
    case "continueShopping":
      return <ContinueShopping />;
    case "needs":
      return <NeedsShelf categories={ctx.categories} />;
    case "routine":
      return <MyRoutine world={ctx.world?.slug} />;
    case "wishlist":
      return <WishlistShelf />;
    case "brands":
      return ctx.brands.length ? (
        <section className="container py-5 md:py-8">
          <SectionHeader title={ctx.world ? `براندات ${ctx.world.nameAr}` : "براندات تحبينها"} href="/brands" />
          <BrandStrip brands={ctx.brands.slice(0, 24)} />
        </section>
      ) : null;
    case "budget":
      return <BudgetShelf world={ctx.world} />;
    case "promise":
      return <PromiseStrip />;
    case "gift":
      return <GiftWorldCard worlds={ctx.worlds} current={ctx.world} />;
    default:
      return null;
  }
}

/** تذكير بالسلة: صور المنتجات متراكبة، العدد والمجموع، وزر لإكمال الطلب. */
function CartReminder() {
  const hydrated = useHydrated();
  const lines = useCart((s) => s.lines);
  const openCart = useUi((s) => s.openCart);
  const threshold = useSettings().freeShippingThreshold ?? 0;
  if (!hydrated || !lines.length) return null;
  const subtotal = cartSubtotal(lines);
  const left = threshold > 0 ? Math.max(0, threshold - subtotal) : 0;
  return (
    <section className="container pt-5 md:pt-8">
      <div className="flex items-center gap-3 rounded-[26px] bg-surface p-3.5 shadow-card ring-1 ring-accent/15 md:p-5">
        <div className="flex flex-none -space-x-3 space-x-reverse ps-1">
          {lines.slice(0, 3).map((l) => (
            <span key={l.key} className="h-12 w-12 overflow-hidden rounded-2xl border-2 border-surface bg-white p-1 shadow-card md:h-14 md:w-14">
              {l.image && <img src={l.image} alt="" className="h-full w-full object-contain" />}
            </span>
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-extrabold">سلتكِ بانتظاركِ</p>
          <p className="text-xs text-ink-muted md:text-sm">
            {formatNumber(cartCount(lines))} قطعة • {formatPrice(subtotal)}
            {threshold > 0 && (left > 0 ? ` • ينقصكِ ${formatPrice(left)} للتوصيل المجاني` : " • توصيلكِ مجاني 🎉")}
          </p>
        </div>
        <button onClick={() => openCart(true)} className="btn-primary h-11 flex-none px-5 text-sm">
          أكملي
        </button>
      </div>
    </section>
  );
}

/** «أكملي من حيث توقفتِ» — منتجات شاهدتِها مؤخراً (من هذا الجهاز). */
function ContinueShopping() {
  const [list, setList] = useState<Product[]>([]);
  useEffect(() => {
    try {
      setList(JSON.parse(localStorage.getItem("dh-recent-products") ?? "[]") as Product[]);
    } catch {}
  }, []);
  if (list.length < 2) return null;
  return (
    <section className="container py-5 md:py-8">
      <SectionHeader title="أكملي من حيث توقفتِ" subtitle="منتجات شاهدتِها مؤخراً" />
      <ProductRow products={list.slice(0, 12)} />
    </section>
  );
}

/** «تسوّقي حسب الحاجة»: تبويبات من أقسام العالم، وتحتها أكثر منتجات القسم طلباً. */
function NeedsShelf({ categories }: { categories: Category[] }) {
  const [sel, setSel] = useState<string | null>(null);
  const cat = categories.find((c) => c.id === sel) ?? categories[0];
  const key = cat?.listingKind === "tertiary" ? "tertiaryCategoryId" : cat?.listingKind === "subcategory" ? "subcategoryId" : "categoryId";
  const q = useQuery({
    queryKey: ["needs", cat?.id],
    enabled: !!cat,
    staleTime: 5 * 60_000,
    queryFn: () => api<Paged<Product>>("/products", { auth: false, query: { [key]: cat!.id, sort: "popular", limit: 12 } }),
  });
  if (categories.length < 2 || !cat) return null;
  const products = (q.data?.data ?? []).filter((p) => p.stock > 0);
  return (
    <section className="container py-5 md:py-8">
      <SectionHeader title="تسوّقي حسب الحاجة" subtitle="اختاري ما تبحثين عنه وشاهدي الأكثر طلباً" href={`/category/${cat.slug}`} />
      <div className="scroll-row -mx-4 mb-4 px-4 md:mx-0 md:px-0" role="tablist">
        {categories.map((c) => {
          const on = c.id === cat.id;
          return (
            <button
              key={c.id}
              role="tab"
              aria-selected={on}
              onClick={() => setSel(c.id)}
              className={clsx("flex flex-none snap-start items-center gap-2 rounded-full py-1 pe-4 ps-1 text-sm font-bold transition", on ? "bg-accent-dark text-white shadow-lift" : "bg-surface text-ink shadow-card hover:bg-accent-light")}
            >
              <span className="h-8 w-8 overflow-hidden rounded-full bg-accent-light">{(c.imageUrl || c.image) && <img src={c.imageUrl || mediaUrl(c.image, "thumb")} alt="" className="h-full w-full object-cover" />}</span>
              {c.nameAr || c.name}
            </button>
          );
        })}
      </div>
      {q.isLoading ? (
        <div className="scroll-row -mx-4 px-4 md:mx-0 md:px-0">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="skeleton aspect-[3/5] w-[46%] flex-none rounded-3xl sm:w-[31%] md:w-[23.5%] lg:w-[18.8%]" />
          ))}
        </div>
      ) : products.length ? (
        <ProductRow products={products} />
      ) : (
        <Link href={`/category/${cat.slug}`} className="block rounded-3xl bg-canvas p-6 text-center text-sm font-bold text-ink-soft">
          لا منتجات هنا بعد — تصفّحي القسم كاملاً
        </Link>
      )}
    </section>
  );
}

type Match = { morning: BeautyPackage | null; evening: BeautyPackage | null };

/** لمن أجرت اختبار البشرة: روتين الوقت الحالي (صباحاً/مساءً) المقترح لبشرتها. */
function MyRoutine({ world }: { world?: string }) {
  const [profile, setProfile] = useState<SkinProfile | null>(null);
  const [evening, setEvening] = useState(false);
  useEffect(() => {
    setProfile(loadSkin());
    setEvening(new Date().getHours() >= 15);
  }, []);
  const q = useQuery({
    queryKey: ["skin-match-home", profile?.skinType, profile?.concerns?.join(","), world],
    enabled: !!profile?.skinType,
    staleTime: 30 * 60_000,
    queryFn: () => api<Match>("/skin-guide/match", { auth: false, query: { skinType: profile!.skinType, concerns: (profile!.concerns ?? []).join(","), world } }),
  });
  const skin = profile?.skinType && Object.prototype.hasOwnProperty.call(SKIN, profile.skinType) ? SKIN[profile.skinType] : null;
  const pick = (evening ? q.data?.evening : q.data?.morning) ?? q.data?.morning ?? q.data?.evening;
  if (!skin || !pick) return null;
  return (
    <section className="container py-5 md:py-8">
      <SectionHeader title={pick.kind === "ROUTINE_EVENING" ? "روتينكِ الليلة 🌙" : "روتينكِ اليوم ☀️"} subtitle={`مختار لبشرتكِ ال${skin.label}`} href="/skin-quiz" action="روتيني كامل" />
      <div className="max-w-xl">
        <RoutineCard pack={pick} />
      </div>
    </section>
  );
}

/** منتجات المفضلة على الرئيسية — المخفّضة أولاً ثم البقية (للمسجّلات). */
function WishlistShelf() {
  const hydrated = useHydrated();
  const { data } = useWishlist();
  const list = (data ?? []).filter((p) => p && p.id && p.stock > 0);
  if (!hydrated || list.length < 2) return null;
  const sorted = [...list].sort((a, b) => Number(!!b.discountPercent) - Number(!!a.discountPercent));
  const onSale = sorted.filter((p) => p.discountPercent > 0).length;
  return (
    <section className="container py-5 md:py-8">
      <SectionHeader title="من مفضّلتكِ" subtitle={onSale ? `${formatNumber(onSale)} منها نزل سعرها الآن` : "ما أحببتِه بانتظاركِ"} href="/wishlist" />
      <ProductRow products={sorted.slice(0, 12)} />
    </section>
  );
}

type Tier = { min?: number | null; max?: number | null };
const DEFAULT_TIERS: Tier[] = [{ max: 10000 }, { min: 10000, max: 25000 }, { min: 25000, max: 50000 }, { min: 50000 }];

function tierLabel(t: Tier, last: boolean) {
  const thousands = (t.min ?? 0) % 1000 === 0 && (t.max ?? 0) % 1000 === 0;
  const short = (v: number) => (thousands ? formatNumber(v / 1000) : formatNumber(v));
  const unit = thousands ? "ألف د.ع" : "د.ع";
  if (t.min == null && t.max != null) return { top: "أقل من", amount: short(t.max), unit, title: `أقل من ${formatPrice(t.max)}` };
  if (t.max == null && t.min != null) {
    const top = last ? "فاخر" : "أكثر من";
    return { top, amount: `+${short(t.min)}`, unit, title: `${top} — أكثر من ${formatPrice(t.min)}` };
  }
  return { top: `من ${short(t.min ?? 0)} إلى`, amount: short(t.max ?? 0), unit, title: `من ${formatNumber(t.min ?? 0)} إلى ${formatPrice(t.max ?? 0)}` };
}

const budgetHref = (t: Tier, title: string) => {
  const q = new URLSearchParams();
  if (t.min != null) q.set("minPrice", String(t.min));
  if (t.max != null) q.set("maxPrice", String(t.max));
  q.set("title", title);
  return `/products?${q}`;
};

/** أربع بطاقات أسعار بتدرّج يتصاعد مع الميزانية — والأخيرة «فاخر» بلون العالم الكامل. */
function BudgetShelf({ world }: { world: World | null }) {
  const tiers = world?.budgetTiers?.length ? world.budgetTiers : DEFAULT_TIERS;
  return (
    <section className="container py-5 md:py-8">
      <SectionHeader title="تسوّقي حسب ميزانيتكِ" subtitle="اختيارات جميلة لكل ميزانية" />
      <div className="grid grid-cols-4 gap-2 md:gap-4">
        {tiers.map((t, i) => {
          const last = i === tiers.length - 1;
          const l = tierLabel(t, last);
          return (
            <Link
              key={i}
              href={budgetHref(t, l.title)}
              className={clsx("flex flex-col items-center rounded-3xl px-1 py-4 text-center transition hover:-translate-y-0.5 hover:shadow-lift md:py-7", last ? "bg-gradient-to-b from-accent to-accent-dark text-white" : "text-ink")}
              style={last ? undefined : { background: `rgb(var(--accent-light) / ${1 - i * 0.12})`, boxShadow: "inset 0 0 0 1px rgb(var(--accent-soft) / .6)" }}
            >
              <span className={clsx("text-[11px] font-bold md:text-sm", last ? "text-white/80" : "text-ink-muted")}>{l.top}</span>
              <span className="mt-1 text-xl font-extrabold leading-none md:text-3xl">{l.amount}</span>
              <span className={clsx("mt-1 text-[10px] font-bold md:text-xs", last ? "text-white/80" : "text-ink-muted")}>{l.unit}</span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

const PROMISES: { icon: "truck" | "shield" | "cash" | "chat"; title: string; sub: string }[] = [
  { icon: "truck", title: "توصيل سريع", sub: "لكل المحافظات" },
  { icon: "shield", title: "منتجات أصلية", sub: "100% مضمونة" },
  { icon: "cash", title: "الدفع عند الاستلام", sub: "ادفعي حين يصلكِ طلبكِ" },
  { icon: "chat", title: "نساعدكِ", sub: "دعم مباشر" },
];

/** أربع وعود قصيرة — تطمئن المتسوّقة من أول نظرة. */
function PromiseStrip() {
  return (
    <section className="container py-6 md:py-10">
      <div className="grid grid-cols-4 gap-1 md:gap-6">
        {PROMISES.map((p) => (
          <div key={p.title} className="flex flex-col items-center text-center">
            <span className="grid h-12 w-12 place-items-center rounded-full bg-gradient-to-b from-accent-light to-surface text-accent-dark ring-1 ring-accent-soft md:h-16 md:w-16">
              <Icon name={p.icon} size={22} />
            </span>
            <span className="mt-2 text-[11.5px] font-extrabold md:text-base">{p.title}</span>
            <span className="text-[10px] text-ink-muted md:text-sm">{p.sub}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

/** بطاقة عالم الهدايا أسفل الرئيسية (تختفي داخل عالم الهدايا نفسه)، وشرائح ميزانية تفتح الهدايا بنطاق السعر. */
function GiftWorldCard({ worlds, current }: { worlds: World[]; current: World | null }) {
  const gift = worlds.find(isGiftWorld);
  if (!gift || gift.id === current?.id) return null;
  const tiers = gift.budgetTiers?.length ? gift.budgetTiers : DEFAULT_TIERS;
  return (
    <section className="container py-5 md:py-8">
      <div className="relative overflow-hidden rounded-[28px] p-4 md:p-6" style={{ background: gift.canvasColor, boxShadow: `inset 0 0 0 1px ${gift.accentColor}59` }}>
        <span className="pointer-events-none absolute -left-6 -top-6 h-28 w-28 rounded-full" style={{ background: `radial-gradient(${gift.accentColor}33, transparent 70%)` }} />
        <Link href={`/?world=${gift.slug}`} className="relative flex items-center gap-3" style={{ color: gift.inkColor }}>
          <span className="grid h-11 w-11 flex-none place-items-center rounded-full bg-white shadow-card" style={{ color: gift.accentColor }}>
            <Icon name="gift" size={22} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-lg font-extrabold">{gift.nameAr}</span>
            <span className="block truncate text-xs opacity-75">{gift.taglineAr ? `${gift.taglineAr}. ` : ""}تغليف هدية • بطاقة برسالتكِ</span>
          </span>
          <Icon name="chevronLeft" size={20} />
        </Link>
        <div className="relative mt-4 flex flex-wrap gap-2">
          {tiers.map((t, i) => {
            const l = tierLabel(t, false);
            return (
              <Link key={i} href={budgetHref(t, `هدايا ${l.title}`)} className="rounded-full bg-white px-3.5 py-1.5 text-xs font-bold shadow-card transition hover:-translate-y-0.5" style={{ color: gift.accentColor }}>
                {l.title}
              </Link>
            );
          })}
        </div>
      </div>
    </section>
  );
}
