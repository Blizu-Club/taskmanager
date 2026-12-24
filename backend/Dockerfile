FROM node:20-alpine

WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev && npm cache clean --force

COPY *.js ./

ENV NODE_ENV=production
# Папка вложений: на неё в docker-compose.yml подключён том uploads.
RUN mkdir -p /data/uploads && chown node:node /data/uploads
EXPOSE 3000
USER node

CMD ["node", "server.js"]
