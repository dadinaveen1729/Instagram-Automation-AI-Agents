FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server.js ./
COPY lib ./lib
COPY public ./public
ENV HOST=0.0.0.0 DATA_DIR=/data
CMD ["node", "server.js"]
