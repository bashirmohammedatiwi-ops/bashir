"use client";
import clsx from "clsx";
import { useEffect, useState } from "react";
import { APP_STORE_URL, PLAY_STORE_URL } from "@/lib/config";

type Device = "ios" | "android" | "other";

function AppleLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden fill="currentColor">
      <path d="M16.37 1.43c0 1.14-.49 2.27-1.18 3.08-.74.9-1.99 1.57-2.99 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.57-2.27 1.21-2.98.8-.94 2.14-1.64 3.25-1.68.03.13.05.28.05.43Zm4.56 15.71c-.03.07-.46 1.58-1.52 3.12-.94 1.34-1.94 2.71-3.43 2.71-1.52 0-1.9-.88-3.63-.88-1.7 0-2.3.91-3.67.91-1.38 0-2.33-1.26-3.43-2.8-1.29-1.82-2.32-4.63-2.32-7.28 0-4.28 2.8-6.55 5.55-6.55 1.45 0 2.68.95 3.6.95.87 0 2.22-1.01 3.9-1.01.61 0 2.89.06 4.37 2.19-.13.09-2.38 1.37-2.38 4.19 0 3.26 2.85 4.42 2.96 4.45Z" />
    </svg>
  );
}

function PlayLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <path fill="#00C3FF" d="M3.61 1.81 13.79 12 3.61 22.19a1.25 1.25 0 0 1-.61-1.08V2.89c0-.45.24-.85.61-1.08Z" />
      <path fill="#00E676" d="M17.1 8.69 13.79 12 3.61 1.81l.06-.03c.4-.22.88-.21 1.27.02L17.1 8.69Z" />
      <path fill="#FFD400" d="m20.97 10.92-3.87-2.23L13.79 12l3.31 3.31 3.87-2.23c.39-.22.63-.63.63-1.08s-.24-.86-.63-1.08Z" />
      <path fill="#FF3A44" d="M17.1 15.31 4.94 22.22c-.39.22-.87.23-1.27.02l-.06-.05L13.79 12l3.31 3.31Z" />
    </svg>
  );
}

function Badge({ store, highlight, tone }: { store: "apple" | "google"; highlight?: boolean; tone: "dark" | "light" }) {
  const apple = store === "apple";
  return (
    <a
      href={apple ? APP_STORE_URL : PLAY_STORE_URL}
      target="_blank"
      rel="noopener noreferrer"
      dir="ltr"
      aria-label={apple ? "حمّلي التطبيق من App Store" : "حمّلي التطبيق من Google Play"}
      className={clsx(
        "group relative inline-flex h-[60px] min-w-[188px] items-center gap-3 rounded-2xl px-5 transition duration-200 hover:-translate-y-0.5 active:scale-[.98]",
        tone === "dark" ? "bg-white text-night shadow-[0_14px_40px_-14px_rgba(255,255,255,.45)]" : "bg-night text-white shadow-float",
        highlight && "ring-4 ring-rose/60",
      )}
    >
      {apple ? <AppleLogo className="h-7 w-7 flex-none" /> : <PlayLogo className="h-7 w-7 flex-none" />}
      <span className="flex flex-col items-start leading-none">
        <span className="text-[11px] font-medium opacity-70">{apple ? "Download on the" : "GET IT ON"}</span>
        <span className="mt-1 text-[21px] font-semibold tracking-tight">{apple ? "App Store" : "Google Play"}</span>
      </span>
      {highlight && (
        <span className="absolute -top-2.5 left-3 rounded-full bg-sale px-2 py-0.5 text-[10px] font-extrabold text-white" dir="rtl">
          لجهازكِ
        </span>
      )}
    </a>
  );
}

/** زرّا المتجرين: الأنسب لجهاز الزائرة أولاً ومميّز. */
export function StoreBadges({ tone = "dark", className }: { tone?: "dark" | "light"; className?: string }) {
  const [device, setDevice] = useState<Device>("other");
  useEffect(() => {
    const ua = navigator.userAgent;
    if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) setDevice("ios");
    else if (/Android/i.test(ua)) setDevice("android");
  }, []);
  const order: ("apple" | "google")[] = device === "android" ? ["google", "apple"] : ["apple", "google"];
  return (
    <div className={clsx("flex flex-wrap items-center gap-3", className)}>
      {order.map((s) => (
        <Badge key={s} store={s} tone={tone} highlight={(device === "ios" && s === "apple") || (device === "android" && s === "google")} />
      ))}
    </div>
  );
}
