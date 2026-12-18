FROM node:22-slim

WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY server.mjs ./

ENV PORT=7860
EXPOSE 7860

CMD ["node", "server.mjs"]
