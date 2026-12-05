# Pixel Pool server: serves the game and relays online matches.
FROM node:22-alpine
WORKDIR /app
COPY index.html manifest.webmanifest sw.js package.json ./
COPY src ./src
COPY icons ./icons
COPY server ./server
ENV PORT=8080
EXPOSE 8080
USER node
CMD ["node", "server/server.mjs"]
