# Build stage
FROM node:22-slim AS build

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

# Vite inlines VITE_-prefixed vars into the built JS at build time, not
# runtime -- so this has to be a build ARG, not a deploy-time env var.
# Backend is reached via its own separate host header
# (chromefi-manager-api.chromedia.net), not a same-origin relative path --
# Django's CORS_ALLOWED_ORIGINS/CSRF_TRUSTED_ORIGINS must include the
# frontend's own origin.
ARG VITE_API_BASE_URL=https://chromefi-manager-api.chromedia.net/api
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL

RUN npm run build:staging

# Serve stage
FROM nginx:1.27-alpine

COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80
