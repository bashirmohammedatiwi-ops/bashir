"use client";
import { useEffect, useState } from "react";

/** شارة عرض لوحة التحكم مع عدّاد حتى انتهائه (يختفي حين ينتهي). */
export function OfferCountdown({ offer }: { offer?: { label: string | null; endsAt: string } | null }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (!offer || now == null) return null;
  const ms = new Date(offer.endsAt).getTime() - now;
  if (!(ms > 0)) return null;
  const d = Math.floor(ms / 86_400_000);
  const h = Math.floor((ms % 86_400_000) / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-rose-soft px-3 py-2 text-sm">
      {offer.label && <span className="rounded-full bg-sale px-3 py-0.5 font-extrabold text-white">{offer.label}</span>}
      <span className="font-bold text-sale">
        ينتهي العرض خلال{" "}
        <span dir="ltr" className="tabular-nums">
          {d > 0 ? `${d}d ` : ""}
          {pad(h)}:{pad(m)}:{pad(s)}
        </span>
      </span>
    </div>
  );
}
