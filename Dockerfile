FROM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:24-alpine
COPY --from=build /app/dist /app/dist
USER node
CMD ["node", "/app/dist/server/host.js"]
