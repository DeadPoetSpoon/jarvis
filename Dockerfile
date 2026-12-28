ARG RUST_IMAGE=rust:1.96-slim-bookworm
ARG BASE_IMAGE=debian:bookworm-slim
FROM ${RUST_IMAGE} AS build
WORKDIR /build
ARG CARGO_MIRROR
RUN if [ -n "$CARGO_MIRROR" ]; then printf '[source.crates-io]\nreplace-with = "mirror"\n[source.mirror]\nregistry = "%s"\n' "$CARGO_MIRROR" > /usr/local/cargo/config.toml; fi
COPY Cargo.toml Cargo.lock ./
RUN mkdir src && echo "fn main(){}" > src/main.rs && cargo build --locked --release && rm -r src
COPY migrations migrations
COPY templates templates
COPY src src
RUN touch src/main.rs && cargo build --locked --release && strip target/release/jarvis

FROM ${BASE_IMAGE}
ARG DEBIAN_MIRROR
RUN if [ -n "$DEBIAN_MIRROR" ]; then sed -i "s/deb.debian.org/$DEBIAN_MIRROR/g" /etc/apt/sources.list.d/debian.sources; fi && \
 apt-get update && apt-get install -y --no-install-recommends openssh-client ca-certificates && rm -rf /var/lib/apt/lists/* && \
 useradd --uid 10001 --create-home jarvis && install -d -o jarvis -g jarvis /app/data
WORKDIR /app
COPY --from=build /build/target/release/jarvis /usr/local/bin/jarvis
COPY static static
USER 10001:10001
ENV JARVIS_MODE=serve
EXPOSE 3100
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 CMD ["/usr/local/bin/jarvis", "healthcheck"]
ENTRYPOINT ["/usr/local/bin/jarvis"]
