# One image runs the API (+ dashboard) or the worker: set the command in docker-compose.
FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production TZ=Asia/Kolkata
COPY package.json package-lock.json ./
COPY packages ./packages
COPY apps ./apps
COPY scripts ./scripts
COPY tsconfig.json ./
RUN npm ci --no-audit --no-fund && npm run build:web
EXPOSE 4000
CMD ["npx", "tsx", "apps/api/src/server.ts"]
