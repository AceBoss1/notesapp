# The room recorder (docs/RECORDER.md): Node and Playwright's Chromium, in Microsoft's Playwright image (it has the browser's system
# libraries and fonts). The version matches the playwright package in package.json.
FROM mcr.microsoft.com/playwright:v1.56.1-noble
WORKDIR /app
ENV NODE_ENV=production
# ffmpeg sends a live to LinkedIn Live as it records, and makes the MP3 of a NotesCube live's sound (docs/CUBE_LIVE.md).
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY server.mjs hls.mjs save.mjs browser.mjs sign.mjs ./
USER pwuser
ENV PORT=8080
EXPOSE 8080
CMD ["node", "server.mjs"]
