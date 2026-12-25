# One of the two web apps. APP is admin or user.
#   docker build -f docker/web.Dockerfile --build-arg APP=admin .
FROM node:24-alpine AS build
ARG APP
WORKDIR /sentra
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY admin/package.json admin/
COPY user/package.json user/
RUN npm ci --no-audit --no-fund
COPY shared shared
COPY ${APP} ${APP}
RUN npm run build -w ${APP}

FROM nginx:alpine
ARG APP
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /sentra/${APP}/build /usr/share/nginx/html
