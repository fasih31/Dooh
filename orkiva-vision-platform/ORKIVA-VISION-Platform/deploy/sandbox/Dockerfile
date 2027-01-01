# ORKIVA VISION self-serve demo: the website, the portals and a reference API with sample data,
# in one container that fits a free web service. No database: the sample data (deploy/sandbox/seed.mjs)
# lives in memory and is made again whenever the service restarts. It shows the same pages as the live
# site; only the way in differs: visitors pick a sample account on the sign-in page, with no password.
# Build from the platform folder:  docker build -f deploy/sandbox/Dockerfile .
FROM node:22-bookworm-slim AS build
WORKDIR /src
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate
# PUBLIC_SITE_URL is the demo's own address, for example https://orkiva-vision-demo.onrender.com
ARG PUBLIC_SITE_URL
ARG VITE_SITE_COUNTRY=""
COPY . .
RUN test -n "$PUBLIC_SITE_URL" || (echo "Set PUBLIC_SITE_URL" && exit 1)
RUN pnpm install --frozen-lockfile
RUN SANDBOX_HOST=$(echo "$PUBLIC_SITE_URL" | sed -E 's#^https?://##; s#/.*$##') \
 && VITE_API_ORIGIN="" VITE_MAP_STYLE_URL="" VITE_SITE_COUNTRY="$VITE_SITE_COUNTRY" \
    VITE_REFERENCE_AUTH=true VITE_REFERENCE_SANDBOX=true VITE_REFERENCE_SANDBOX_HOSTS="$SANDBOX_HOST" \
    BASE_PATH=/ NODE_ENV=production pnpm --filter @workspace/orkiva-vision run build
# The API reads ORKIVA_REFERENCE_BUILD when it is built, so it has to be set here.
# The OCR engine and its English and Arabic language files run from node_modules, at the versions the API lists.
RUN ORKIVA_REFERENCE_BUILD=true pnpm --filter @workspace/api-server run build \
 && mkdir -p /out/node_modules \
 && cp -rL artifacts/api-server/node_modules/@opentelemetry /out/node_modules/ \
 && cp -r artifacts/api-server/dist /out/dist \
 && OCR_PACKAGES="$(node -p "const d=require('./artifacts/api-server/package.json').dependencies;['tesseract.js','@tesseract.js-data/eng','@tesseract.js-data/ara'].map((n)=>n+'@'+d[n]).join(' ')")" \
 && mkdir -p /tmp/ocr && cd /tmp/ocr \
 && npm install --omit=dev --ignore-scripts --no-audit --no-fund $OCR_PACKAGES \
 && cp -r node_modules/. /out/node_modules/

FROM node:22-bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends nginx gettext-base \
 && rm -rf /var/lib/apt/lists/* /etc/nginx/sites-enabled/default
WORKDIR /app
COPY --from=build /out/ /app/
COPY --from=build /src/artifacts/orkiva-vision/dist/public /usr/share/nginx/html
COPY deploy/test-site/nginx.conf.template /app/nginx.conf.template
COPY deploy/test-site/start-api.sh /app/start-api.sh
COPY deploy/sandbox/start.sh /app/start.sh
COPY deploy/sandbox/seed.mjs /app/demo-seed.mjs
COPY deploy/sandbox/ads/ /app/demo-ads/
ENV NODE_ENV=production PORT=10000 API_PORT=5000 \
    ORKIVA_ENVIRONMENT=demo ORKIVA_REFERENCE_BUILD=true ORKIVA_AI_DISABLED=true ORKIVA_TRUST_PROXY=2
EXPOSE 10000
CMD ["sh", "/app/start.sh"]
