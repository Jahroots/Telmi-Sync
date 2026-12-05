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
# Both architectures (about 50 MB each): StoreBuild picks piper/linux/<process.arch>, so the same image
# works on a Raspberry Pi (arm64) and on a PC (x64).
COPY extraResources/piper/linux ./extraResources/piper/linux
COPY extraResources/piper/voices ./extraResources/piper/voices
COPY gateway ./gateway

# Packs, state and Telmi tmp files live in $HOME/.telmi: keep /data on a volume. A named volume inherits the
# owner of this folder; a bind mount keeps the host folder's owner (chown it to 1000:1000).
RUN mkdir -p /data && chown node:node /data
ENV HOME=/data
VOLUME /data
EXPOSE 8080
USER node
CMD ["node", "gateway/server.js"]
