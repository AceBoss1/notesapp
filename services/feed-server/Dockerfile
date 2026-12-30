# The feed server (docs/DRONE_FEED_SERVER.md): Node and one library (werift, WebRTC written in TypeScript). It keeps nothing on disk.
FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY server.mjs rtmp.mjs whip.mjs sign.mjs ./
USER node
EXPOSE 1935
CMD ["node", "server.mjs"]
