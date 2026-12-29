FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY sdk/package.json sdk/
COPY demo/shop-server/package.json demo/shop-server/
RUN npm ci --omit=dev
COPY server/src server/src
COPY sdk/src sdk/src
COPY demo/shop-server/src demo/shop-server/src
RUN mkdir -p /data && chown node /data
USER node
ENV DATA_DIR=/data
EXPOSE 4000
# The demo shop uses the same image with: node demo/shop-server/src/main.ts
CMD ["node", "server/src/main.ts"]
