# The AoB's Pixel Pool server: serves the game and relays online matches.
FROM node:22-alpine
LABEL org.opencontainers.image.source="https://github.com/theaob/pool" \
      org.opencontainers.image.description="The AoB's Pixel Pool game + online multiplayer server"
WORKDIR /app
COPY index.html manifest.webmanifest sw.js package.json ./
COPY src ./src
COPY icons ./icons
COPY server ./server
ENV PORT=8080
EXPOSE 8080
USER node
CMD ["node", "server/server.mjs"]
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://localhost:${PORT}/healthz || exit 1
