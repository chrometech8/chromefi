# Build stage
FROM node:22-slim AS build

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

# Vite inlines VITE_-prefixed vars into the built JS at build time, not
# runtime -- so this has to be a build ARG, not a deploy-time env var.
# Single domain (chromefi.chrome-technology.com) fronts both the SPA and the
# API via nginx's own reverse-proxy rule (see nginx.conf) -- same-origin
# relative path, no cross-domain CORS dance needed.
ARG VITE_API_BASE_URL=/api
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL

RUN npm run build:staging

# Self-signed origin cert -- Cloudflare's "Full" TLS mode just needs *a*
# cert on the origin, not a CA-trusted one (the tunnel's ingress rule sets
# noTLSVerify), so this is generated at build time rather than handled as a
# deploy-time secret. Built in its own stage so the openssl package doesn't
# end up in the final image.
FROM alpine:3.20 AS cert
RUN apk add --no-cache openssl \
  && openssl req -x509 -nodes -newkey rsa:2048 \
       -keyout /tmp/origin.key -out /tmp/origin.crt -days 3650 \
       -subj "/CN=chromefi.chrome-technology.com"

# Serve stage
FROM nginx:1.27-alpine

COPY --from=build /app/dist /usr/share/nginx/html
COPY --from=cert /tmp/origin.crt /tmp/origin.key /etc/nginx/certs/
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80 443
