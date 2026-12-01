# Build the web app
FROM node:24-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

# Run the server (serves the built app + API on one port)
FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
# Mount a persistent disk here: the SQLite database lives in this folder
ENV DATA_DIR=/data
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server ./server
COPY shared ./shared
COPY --from=build /app/dist ./dist
EXPOSE 3001
CMD ["node", "--disable-warning=ExperimentalWarning", "server/index.js"]
