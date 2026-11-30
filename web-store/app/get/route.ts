import { NextRequest, NextResponse } from "next/server";
import { APP_STORE_URL, PLAY_STORE_URL } from "@/lib/config";

/**
 * رابط التحميل الذكي للإعلانات: deemaalhayat.com/get
 * آيفون ← App Store مباشرة، أندرويد ← Google Play مباشرة، غيرهما (كمبيوتر وروبوتات المعاينة) ← صفحة /app.
 * وسوم utm_* تُمرَّر لصفحة /app ولـ Google Play (كـ referrer) حتى تظهر الحملة في إحصائيات المتجر.
 */
export const dynamic = "force-dynamic";

const BOT = /bot|crawl|spider|facebookexternalhit|facebot|embedly|whatsapp|telegram|slack|discord|preview|lighthouse/i;

export function GET(req: NextRequest) {
  const ua = req.headers.get("user-agent") ?? "";
  const utm = new URLSearchParams();
  req.nextUrl.searchParams.forEach((v, k) => {
    if (k.startsWith("utm_")) utm.set(k, v);
  });

  let target: string;
  if (BOT.test(ua)) target = landing(req, utm);
  else if (/iPhone|iPad|iPod/i.test(ua)) target = APP_STORE_URL;
  else if (/Android/i.test(ua)) target = utm.size ? `${PLAY_STORE_URL}&referrer=${encodeURIComponent(utm.toString())}` : PLAY_STORE_URL;
  else target = landing(req, utm);

  const res = NextResponse.redirect(target, 302);
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("Vary", "User-Agent");
  return res;
}

function landing(req: NextRequest, utm: URLSearchParams) {
  // خلف nginx يكون origin داخلياً — نبني الرابط من نطاق الزائرة الحقيقي.
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? req.nextUrl.host;
  const proto = req.headers.get("x-forwarded-proto") ?? (/^(localhost|127.)/.test(host) ? "http" : "https");
  const url = new URL("/app", `${proto}://${host}`);
  utm.forEach((v, k) => url.searchParams.set(k, v));
  return url.toString();
}
