/** @type {import('next').NextConfig} */
const API_DEV = process.env.API_DEV_ORIGIN || "http://localhost:3100";

const nextConfig = {
  reactStrictMode: true,
  // خادم Node مستقل داخل Docker (صفحات تُرسم على السيرفر للسرعة وجوجل ومعاينة الروابط).
  output: "standalone",
  poweredByHeader: false,
  compress: true,
  images: { unoptimized: true },
  // TanStack Query يُنشر بصيغة حديثة (??=) — نترجمها حتى لا يتعطل الموقع على آيفونات iOS 13 وما قبلها.
  transpilePackages: ["@tanstack/query-core", "@tanstack/react-query"],
  async rewrites() {
    // التطوير المحلي فقط: /api و/media يذهبان للـ API المحلي. في الإنتاج nginx يوجّه /api مباشرة.
    if (process.env.NODE_ENV !== "development") return [];
    return [
      { source: "/api/:path*", destination: `${API_DEV}/api/:path*` },
      { source: "/media/:path*", destination: `${API_DEV}/media/:path*` },
    ];
  },
  async redirects() {
    // روابط المتجر القديم والتطبيق (?slug=) ← المسارات الجديدة.
    return [
      { source: "/products/", destination: "/products", permanent: true },
      // روابط حملات التطبيق (نفس مسارات deep links) ← صفحات الويب.
      { source: "/orders", destination: "/account/orders", permanent: false },
      { source: "/orders/:id", destination: "/account/orders/:id", permanent: false },
      { source: "/notifications", destination: "/account/notifications", permanent: false },
      { source: "/loyalty", destination: "/account/points", permanent: false },
      { source: "/categories-tab", destination: "/categories", permanent: false },
      { source: "/register", destination: "/signup", permanent: false },
      // رابط مختصر لصفحة التطبيق. /get رابط ذكي يفتح المتجر حسب الجهاز (app/get/route.ts).
      { source: "/download", destination: "/app", permanent: false },
    ];
  },
};

module.exports = nextConfig;
