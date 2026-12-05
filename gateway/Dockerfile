# Telmi gateway for a Raspberry Pi 5 (linux/arm64), next to Audiobookshelf.
# Build from the repository root: docker build -f gateway/Dockerfile -t telmi-gateway .
FROM node:22-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Only what StoreBuild needs: ESM package marker and xml2js (Request.js), not the Electron app dependencies.
RUN echo '{"type":"module","private":true}' > package.json \
  && npm install --omit=dev --ignore-scripts --no-audit --no-fund xml2js@0.6.2

COPY public/MainEvents ./public/MainEvents
COPY extraResources/piper/linux/arm64 ./extraResources/piper/linux/arm64
COPY extraResources/piper/voices ./extraResources/piper/voices
COPY gateway ./gateway

# Packs, state and Telmi tmp files live in $HOME/.telmi: keep /data on a volume (owned by uid 1000).
ENV HOME=/data
VOLUME /data
EXPOSE 8080
USER node
CMD ["node", "gateway/server.js"]
