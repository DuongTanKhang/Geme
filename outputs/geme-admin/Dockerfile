FROM node:22-alpine

WORKDIR /app
RUN corepack enable

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .

ARG NEXT_PUBLIC_API_BASE_URL
ARG GEME_API_BASE_URL
ARG MEDIA_PUBLIC_BASE_URL
ARG GEME_STOREFRONT_ASSETS_URL
ARG NEXT_PUBLIC_GEME_STOREFRONT_URL=
ARG NEXT_PUBLIC_BASE_PATH=
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3001 \
    NEXT_PUBLIC_API_BASE_URL=${NEXT_PUBLIC_API_BASE_URL} \
    NEXT_PUBLIC_GEME_STOREFRONT_URL=${NEXT_PUBLIC_GEME_STOREFRONT_URL} \
    NEXT_PUBLIC_BASE_PATH=${NEXT_PUBLIC_BASE_PATH} \
    GEME_API_BASE_URL=${GEME_API_BASE_URL} \
    MEDIA_PUBLIC_BASE_URL=${MEDIA_PUBLIC_BASE_URL} \
    GEME_STOREFRONT_ASSETS_URL=${GEME_STOREFRONT_ASSETS_URL}

RUN if [ -z "$NEXT_PUBLIC_API_BASE_URL" ] || [ -z "$GEME_API_BASE_URL" ] || [ -z "$GEME_STOREFRONT_ASSETS_URL" ]; then \
      echo "Set NEXT_PUBLIC_API_BASE_URL, the internal GEME_API_BASE_URL, and GEME_STOREFRONT_ASSETS_URL when building the production image." >&2; exit 1; \
    fi \
    && pnpm build

EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 CMD node -e "const p=process.env.NEXT_PUBLIC_BASE_PATH||'';fetch('http://127.0.0.1:3001'+p+'/login').then(r=>process.exit(r.status===200?0:1)).catch(()=>process.exit(1))"
CMD ["pnpm", "start"]
