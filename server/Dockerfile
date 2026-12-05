# syntax=docker/dockerfile:1

# --- Builder stage ---
FROM rust:1.100-slim-bookworm AS builder

WORKDIR /app

# Cache dependencies before copying full source
COPY Cargo.toml Cargo.lock ./
RUN mkdir -p src \
    && echo "pub fn _dummy() {}" > src/lib.rs \
    && echo "fn main() {}" > src/main.rs \
    && cargo build --release --locked \
    && rm -rf src

# Build release binary
COPY src ./src
RUN touch src/lib.rs src/main.rs \
    && cargo build --release --locked --bin lcc-server

# --- Runtime stage ---
FROM debian:bookworm-slim AS runtime

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --uid 10001 --create-home --shell /usr/sbin/nologin appuser

COPY --from=builder /app/target/release/lcc-server /usr/local/bin/lcc-server

ENV SERVER_HOST=0.0.0.0 \
    RUST_LOG=lcc_server=info,tower_http=info

EXPOSE 8080

USER appuser

ENTRYPOINT ["/usr/local/bin/lcc-server"]
