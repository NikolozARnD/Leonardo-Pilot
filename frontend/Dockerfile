FROM mirror.gcr.io/library/node:20-bullseye-slim AS build
ARG BUILD_ID=dev
WORKDIR /app
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 build-essential g++ make \
 && rm -rf /var/lib/apt/lists/*
# speed + resilience for npm in CI
ENV NPM_CONFIG_LOGLEVEL=warn \
    NPM_CONFIG_FUND=false \
    NPM_CONFIG_AUDIT=false \
    npm_config_progress=false \
    npm_config_fetch_retries=5 \
    npm_config_fetch_retry_maxtimeout=120000 \
    npm_config_fetch_timeout=600000

# copy only lockfiles to leverage cache
COPY package.json package-lock.json ./

# use a writable npm cache so retries don’t redownload everything
RUN --mount=type=cache,target=/root/.npm \
    npm ci --cache /root/.npm --prefer-offline

COPY . .
RUN npm run build

# Serve stage: Nginx
FROM mirror.gcr.io/library/nginx:alpine
ARG BUILD_ID=dev
LABEL build.id=$BUILD_ID
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 10201
