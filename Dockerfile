# Stage 1: 构建前端
FROM node:22-alpine AS web-builder
WORKDIR /web
COPY web/package*.json ./
RUN npm ci
COPY web/ .
RUN npm run build

# Stage 2: 构建 Go 二进制
FROM golang:1.25-alpine AS go-builder
# 可通过 --build-arg GOPROXY=... 覆盖，网络受限时可用 https://goproxy.cn,direct
ARG GOPROXY=https://proxy.golang.org,direct
ENV GOPROXY=${GOPROXY}
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
COPY --from=web-builder /webembed/dist ./webembed/dist
RUN CGO_ENABLED=0 go build -o /out/server ./cmd/server

# Stage 3: 运行
FROM alpine:3.20
# 可通过 --build-arg APK_MIRROR=... 切换 apk 镜像源，网络受限时可用 https://mirrors.aliyun.com
ARG APK_MIRROR=https://dl-cdn.alpinelinux.org
RUN sed -i "s|https://dl-cdn.alpinelinux.org|${APK_MIRROR}|g" /etc/apk/repositories \
  && apk add --no-cache git git-lfs openssh-client gnupg ca-certificates tini \
  && addgroup -S sg && adduser -S -G sg -h /home/sg sg \
  && mkdir -p /home/sg /data /repos && chown -R sg:sg /home/sg /data /repos
COPY --from=go-builder /out/server /server
COPY docker/entrypoint.sh /entrypoint.sh
RUN chmod 755 /server /entrypoint.sh
USER sg
ENV HOME=/home/sg
ENV SG_DATA_DIR=/data
VOLUME /repos
VOLUME /data
EXPOSE 8080
ENTRYPOINT ["/sbin/tini", "--", "/entrypoint.sh"]
