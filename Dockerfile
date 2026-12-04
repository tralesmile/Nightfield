# Nightfield: build the TypeScript, then run the dependency-free server.
FROM node:20-alpine AS build
WORKDIR /app
COPY package.json tsconfig.client.json tsconfig.server.json ./
RUN npm install --no-audit --no-fund
COPY src ./src
COPY public ./public
RUN npm run build

FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3000 DATA_DIR=/data
COPY package.json ./
COPY --from=build /app/dist ./dist
COPY --from=build /app/public ./public
# player saves live here: mount a persistent disk or volume at /data
RUN mkdir -p /data && chown node:node /data
VOLUME /data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://localhost:3000/health || exit 1
CMD ["node", "dist/server/index.js"]
