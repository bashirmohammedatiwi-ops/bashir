# متجر الويب — Next.js (standalone): صفحات تُرسم على السيرفر وتتحدث مع الـ API داخل شبكة Docker.
# مجلد العمل ليس /app عمداً: مع مجلد الصفحات app/ ومسار صفحة التطبيق app/app/ كان مسار الرئيسية
# (/app/app/page.tsx) يطابق مسار صفحة «حمّلي التطبيق» فيبني Next الرئيسية من صفحة التطبيق.
FROM node:20-bookworm-slim AS deps
WORKDIR /srv/store
COPY package.json package-lock.json ./
RUN npm ci --legacy-peer-deps && npm cache clean --force

FROM node:20-bookworm-slim AS builder
WORKDIR /srv/store
COPY --from=deps /srv/store/node_modules ./node_modules
COPY . .
ARG NEXT_PUBLIC_SITE_URL=https://deemaalhayat.com
ARG NEXT_PUBLIC_APP_STORE_URL=
ARG NEXT_PUBLIC_ADVISOR_ENABLED=0
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL \
    NEXT_PUBLIC_APP_STORE_URL=$NEXT_PUBLIC_APP_STORE_URL \
    NEXT_PUBLIC_ADVISOR_ENABLED=$NEXT_PUBLIC_ADVISOR_ENABLED \
    NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:20-bookworm-slim AS runner
WORKDIR /srv/store
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3001 HOSTNAME=0.0.0.0
RUN apt-get update && apt-get install -y --no-install-recommends wget && rm -rf /var/lib/apt/lists/* \
    && groupadd -r store && useradd -r -g store store
COPY --from=builder --chown=store:store /srv/store/.next/standalone ./
COPY --from=builder --chown=store:store /srv/store/.next/static ./.next/static
COPY --from=builder --chown=store:store /srv/store/public ./public
USER store
EXPOSE 3001
CMD ["node", "server.js"]
