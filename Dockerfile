FROM oven/bun:slim AS base
WORKDIR /app

FROM node:26-slim AS nodejs

FROM base AS deps

# Toolchain for native addons (sodium-native) in case no prebuilt binary
RUN --mount=type=cache,target=/var/cache/apt,sharing=locked \
    --mount=type=cache,target=/var/lib/apt,sharing=locked \
    apt-get update \
    && apt-get install -y --no-install-recommends build-essential python3

COPY package.json bun.lock ./
RUN --mount=type=cache,target=/root/.bun/install/cache \
    bun install --frozen-lockfile --production

FROM base

# ffmpeg is required by @discordjs/voice for playback
RUN --mount=type=cache,target=/var/cache/apt,sharing=locked \
    --mount=type=cache,target=/var/lib/apt,sharing=locked \
    apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg ca-certificates curl libatomic1

# Node is the JavaScript runtime used by yt-dlp for YouTube challenge solving
COPY --from=nodejs /usr/local/bin/node /usr/local/bin/node

# yt-dlp standalone binary, selected per target architecture
ARG YTDLP_VERSION=2026.11.23
RUN set -eux; \
    arch="$(dpkg --print-architecture)"; \
    case "$arch" in \
      amd64) ytdlp=yt-dlp_linux ;; \
      arm64) ytdlp=yt-dlp_linux_aarch64 ;; \
      *) echo "unsupported architecture: $arch" >&2; exit 1 ;; \
    esac; \
    curl -fsSL -o /usr/local/bin/yt-dlp \
      "https://github.com/yt-dlp/yt-dlp/releases/download/${YTDLP_VERSION}/${ytdlp}"; \
    chmod 755 /usr/local/bin/yt-dlp

COPY --from=deps /app/node_modules ./node_modules
COPY package.json tsconfig.json index.ts ./
COPY src ./src

RUN mkdir -p /app/output \
    && chown -R 1000:1000 /app

USER bun

ENV NODE_ENV=production \
    OUTPUT_DIR=/app/output
VOLUME /app/output

CMD ["bun", "run", "index.ts"]
