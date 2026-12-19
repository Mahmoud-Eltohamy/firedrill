# Multi-stage build for the Fire Drill demo target (`fire-drill serve`).
# Only compiled output plus production dependencies end up in the runtime image.

FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    FIRE_DRILL_HOST=0.0.0.0
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=build /app/.local/dist ./.local/dist
RUN chown -R node:node /app
USER node
EXPOSE 4321
CMD ["node", ".local/dist/cli.js", "serve", "--port", "4321"]
