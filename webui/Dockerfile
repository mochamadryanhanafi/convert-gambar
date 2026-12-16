# WebP Studio — image Linux untuk VPS / Cloudflare Containers / layanan container lain.
# Engine libwebp dikompilasi dari source resmi (versi & checksum dikunci).

# ---------- tahap 1: build libwebp ----------
FROM debian:bookworm-slim AS build
ARG LIBWEBP_VERSION=1.6.0
ARG LIBWEBP_SHA256=e4ab7009bf0629fd11982d4c2aa83964cf244cffba7347ecd39019a9e38c4564
RUN apt-get update \
 && apt-get install -y --no-install-recommends build-essential cmake ca-certificates curl \
      libjpeg62-turbo-dev libpng-dev libtiff-dev libgif-dev \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /src
RUN curl -fsSLo libwebp.tar.gz "https://storage.googleapis.com/downloads.webmproject.org/releases/webp/libwebp-${LIBWEBP_VERSION}.tar.gz" \
 && echo "${LIBWEBP_SHA256}  libwebp.tar.gz" | sha256sum -c - \
 && tar xzf libwebp.tar.gz --strip-components=1
RUN cmake -S . -B build -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF \
      -DWEBP_BUILD_CWEBP=ON -DWEBP_BUILD_DWEBP=ON -DWEBP_BUILD_GIF2WEBP=ON \
      -DWEBP_BUILD_IMG2WEBP=OFF -DWEBP_BUILD_VWEBP=OFF -DWEBP_BUILD_WEBPINFO=OFF \
      -DWEBP_BUILD_WEBPMUX=OFF -DWEBP_BUILD_EXTRAS=OFF -DWEBP_BUILD_ANIM_UTILS=OFF \
 && cmake --build build -j"$(nproc)" --target cwebp dwebp gif2webp \
 && mkdir -p /out && cp build/cwebp build/dwebp build/gif2webp /out/ \
 && /out/cwebp -version

# ---------- tahap 2: runtime ----------
FROM node:22-bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends libjpeg62-turbo libpng16-16 libtiff6 libgif7 libheif-examples \
 && rm -rf /var/lib/apt/lists/*
COPY --from=build /out/ /opt/libwebp/bin/
WORKDIR /app
COPY package.json server.js ./
COPY lib ./lib
COPY public ./public
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8080 \
    LIBWEBP_BIN=/opt/libwebp/bin \
    NO_OPEN=1
USER node
EXPOSE 8080
# HEIC: libheif (heif-convert) dari Debian, dipakai server.js untuk dekode HEIC -> PNG
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
