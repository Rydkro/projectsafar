FROM node:22-bookworm-slim AS web
WORKDIR /app
COPY app/package*.json ./
RUN npm ci --no-audit --no-fund
COPY app ./
RUN npm run check && npm run build

FROM rust:1.94.1-bookworm AS server
WORKDIR /src
COPY core ./core
COPY api ./api
WORKDIR /src/api
RUN cargo build --release --locked

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=server /src/api/target/release/rydkro /usr/local/bin/rydkro
COPY --from=web /app/dist /web
USER 65532:65532
ENV WEB_ROOT=/web BIND=0.0.0.0:8787
EXPOSE 8787
ENTRYPOINT ["/usr/local/bin/rydkro"]
