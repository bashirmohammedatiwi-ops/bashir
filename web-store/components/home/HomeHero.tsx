"use client";
/* eslint-disable @next/next/no-img-element */
import clsx from "clsx";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { categoryHref } from "@/lib/links";
import { isGiftWorld } from "@/lib/homeSlots";
import { mediaUrl } from "@/lib/media";
import { useAuth } from "@/lib/stores/auth";
import type { Banner, Category, World } from "@/lib/types";
import { useSwitchWorld } from "../layout/SiteHeader";
import { Icon } from "../ui/Icon";
import { HeroCarousel } from "./HeroCarousel";

/** يمزج لونين بنسبة t (0..1) — نفس Color.lerp في التطبيق. */
function mix(hex: string, to: string, t: number) {
  const p = (h: string) => {
    const x = h.replace("#", "");
    const n = parseInt(x.length === 3 ? x.replace(/./g, (c) => c + c) : x.slice(0, 6), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  try {
    const a = p(hex);
    const b = p(to);
    return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(",")})`;
  } catch {
    return hex;
  }
}

/** لون الكتلة العلوية — أعمق قليلاً من لون العالم (worldBandColor في التطبيق). */
const bandColor = (w: World) => mix(w.accentColor || "#8A55C9", "#000000", 0.1);

function greeting(hour: number) {
  if (hour < 12) return "صباح الخير";
  if (hour < 17) return "مساء الخير";
  return "مساء النور";
}

/**
 * رأس الرئيسية كما في التطبيق: كتلة بلون العالم (تحية واسمها)، فوقها ورقة بيضاء فيها
 * محدّد العوالم، بنرات العالم، وأقسام العالم.
 */
export function HomeHero({ worlds, world, banners, categories }: { worlds: World[]; world: World | null; banners: Banner[]; categories: Category[] }) {
  const user = useAuth((s) => s.user);
  const [hello, setHello] = useState<string | null>(null);
  useEffect(() => setHello(greeting(new Date().getHours())), []);
  const firstName = (user?.name ?? "").trim().split(/\s+/)[0];

  if (!world) {
    return (
      <section className="container pt-4 md:pt-6">
        <HeroCarousel banners={banners} />
        <CategoryStrip categories={categories} />
      </section>
    );
  }

  const base = bandColor(world);
  const segments = worlds.filter((w) => !isGiftWorld(w) || w.id === world.id);
  return (
    <section className="relative">
      <div
        className="pb-14 pt-5 text-white transition-[background] duration-500 md:pb-20 md:pt-8"
        style={{ background: `radial-gradient(135% 135% at 92% -10%, ${mix(base, "#ffffff", 0.16)} 0%, ${base} 55%, ${mix(base, "#000000", 0.14)} 100%)` }}
      >
        <div className="container flex items-center gap-3">
          <Link href="/account" aria-label="حسابي" className="grid h-11 w-11 flex-none place-items-center rounded-full bg-white/15 ring-1 ring-white/25 backdrop-blur transition hover:bg-white/25">
            <Icon name="user" size={21} />
          </Link>
          <div className="min-w-0 flex-1">
            <p className="h-4 text-xs text-white/75">{hello}</p>
            <p className="truncate text-lg font-extrabold leading-snug md:text-2xl">{firstName || world.nameAr}</p>
          </div>
          {world.taglineAr && <p className="hidden max-w-sm text-end text-sm text-white/85 sm:block">{world.taglineAr}</p>}
        </div>
      </div>

      <div className="container relative -mt-9 md:-mt-12">
        <div className="rounded-b-[32px] rounded-t-[36px] bg-surface pb-5 pt-2.5 shadow-card md:pb-7 md:pt-5">
          <span className="mx-auto mb-3.5 block h-[4.5px] w-10 rounded-full bg-hairline md:hidden" />
          {segments.length > 1 && <WorldSegments worlds={segments} current={world} />}
          {/* الشاشات الكبيرة: الأقسام بجانب البنرات بدل بنر بعرض الصفحة كلها. */}
          <div className="mt-4 px-3 md:mt-5 md:px-6 lg:grid lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)] lg:items-start lg:gap-7">
            <HeroCarousel banners={banners} />
            <div className="px-1 md:px-0">
              <CategoryStrip categories={categories} wash={mix(world.accentColor, "#ffffff", 0.9)} />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/** محدّد العوالم على عرض الورقة: حاوية رمادية ناعمة، والمختار يمتلئ بلون عالمه. */
function WorldSegments({ worlds, current }: { worlds: World[]; current: World }) {
  const switchWorld = useSwitchWorld();
  const router = useRouter();
  return (
    <div className="px-3 md:px-6">
      <div className="flex gap-1 rounded-[22px] bg-ink/[0.04] p-1" role="tablist" aria-label="عوالم المتجر">
        {worlds.map((w) => {
          const on = w.id === current.id;
          return (
            <button
              key={w.id}
              role="tab"
              aria-selected={on}
              onClick={() => {
                if (on) return;
                switchWorld(w);
                // ?world= في الرابط يتقدّم على الكوكي — نعود للرئيسية بلا معامل.
                if (window.location.search.includes("world=")) router.replace("/", { scroll: false });
              }}
              className={clsx(
                "min-w-0 flex-1 rounded-[18px] px-0.5 py-2.5 text-center transition md:py-3",
                on ? "text-white shadow-lift" : "text-ink hover:bg-surface/70",
              )}
              style={on ? { background: `linear-gradient(180deg, ${mix(w.accentColor, "#ffffff", 0.12)}, ${bandColor(w)})` } : undefined}
            >
              <span className="block truncate text-[11.5px] font-extrabold tracking-tight min-[400px]:text-[12.5px] md:text-[15px]">{w.nameAr}</span>
              {w.taglineAr && <span className={clsx("mt-0.5 hidden truncate text-[11px] md:block", on ? "text-white/80" : "text-ink-muted")}>{w.taglineAr}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** «تسوقي حسب القسم»: صفّان أفقيان على الهاتف حين تكثر الأقسام (مثل التطبيق)، وشبكة على الشاشات الكبيرة. */
function CategoryStrip({ categories, wash }: { categories: Category[]; wash?: string }) {
  if (!categories.length) return null;
  const rows = categories.length > 6 ? 2 : 1;
  return (
    <div className="mt-5 md:mt-7 lg:mt-0">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-[17px] font-extrabold md:text-xl">تسوقي حسب القسم</h2>
        <Link href="/categories" className="flex items-center gap-1 rounded-full px-2 py-1 text-sm font-bold text-accent-dark hover:bg-accent-light">
          عرض الكل <Icon name="chevronLeft" size={16} />
        </Link>
      </div>
      <div
        className={clsx(
          "no-scrollbar -mx-4 grid snap-x auto-cols-[21%] grid-flow-col gap-x-2.5 gap-y-3 overflow-x-auto px-4 sm:auto-cols-[15%] md:mx-0 md:grid-flow-row md:auto-cols-auto md:grid-rows-none md:gap-4 md:overflow-visible md:px-0",
          rows === 2 ? "grid-rows-2" : "grid-rows-1",
          categories.length > 8 ? "md:grid-cols-5 lg:grid-cols-4" : "md:grid-cols-4",
        )}
      >
        {categories.map((c) => (
          <Link key={c.id} href={categoryHref(c.slug)} className="group snap-start text-center">
            <span className="mb-1.5 block aspect-square overflow-hidden rounded-[22px] ring-1 ring-hairline/60 transition group-hover:-translate-y-0.5 group-hover:shadow-lift" style={{ background: wash ?? "rgb(var(--accent-light))" }}>
              {(c.imageUrl || c.image) && <img src={c.imageUrl || mediaUrl(c.image, "small")} alt="" loading="lazy" className="h-full w-full object-cover" />}
            </span>
            <span className="line-clamp-2 text-[11.5px] font-bold leading-tight text-ink-soft group-hover:text-accent-dark md:text-[13px]">{c.nameAr || c.name}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
