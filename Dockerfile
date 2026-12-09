# The AoB's Pixel Pool online server: relays matches between the apps.
FROM node:22-alpine
LABEL org.opencontainers.image.source="https://github.com/theaob/pool" \
      org.opencontainers.image.description="Pixel Pool online multiplayer server"
WORKDIR /app
COPY package.json ./
COPY server/server.mjs server/ratings.mjs server/privacy.html ./server/
COPY icons/icon-512.png ./server/icon.png
RUN mkdir /data && chown node:node /data
ENV PORT=8080 RATINGS_FILE=/data/ratings.json
# hidden QUICK MATCH ratings live here; keep it on a volume
VOLUME /data
EXPOSE 8080
USER node
CMD ["node", "server/server.mjs"]
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://localhost:${PORT}/healthz || exit 1
