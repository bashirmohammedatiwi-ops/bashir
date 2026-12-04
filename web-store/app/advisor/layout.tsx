import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ADVISOR_ENABLED } from "@/lib/config";

export const metadata: Metadata = ADVISOR_ENABLED
  ? { title: "ديما — مستشارتكِ الجمالية", description: "اسألي ديما عن أي منتج تجميل أو عناية أو عطر — ترشيحات مخصّصة لبشرتكِ وذوقكِ مع السبب.", alternates: { canonical: "/advisor" } }
  : { robots: { index: false } };

/** «ديما» موقوفة على الموقع (ADVISOR_ENABLED) — صفحتها تحوّل للرئيسية. */
export default function L({ children }: { children: React.ReactNode }) {
  if (!ADVISOR_ENABLED) redirect("/");
  return children;
}
