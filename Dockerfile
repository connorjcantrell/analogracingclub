# Analog Racing Club: SvelteKit (adapter-node) app image. Fluree and the file
# store run as separate Compose services. Two stages: build the site, then ship only the
# server bundle plus production dependencies.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci
COPY svelte.config.js vite.config.js ./
COPY src ./src
COPY static ./static
RUN npm run build

FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev
COPY --from=build /app/build ./build
# The command-line tools (npm run account, npm run ingest) and the lift
# mapping, which is read from disk. The same modules are bundled into build/.
COPY src/lib ./src/lib
# The concept graph, loaded into Fluree at start.
COPY vocab ./vocab
# The car and track catalogs, loaded into Fluree at start: the poll form's
# picker reads them from there. (Their pictures are in static/, so in build/.)
COPY catalog ./catalog

ENV NODE_ENV=production
ENV PORT=8004
# Event files run to a few MB; the upload route enforces its own cap.
ENV BODY_SIZE_LIMIT=256M
EXPOSE 8004

CMD ["node", "build"]
