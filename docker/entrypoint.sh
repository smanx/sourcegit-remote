#!/bin/sh
set -e

# SG_ENCRYPTION_KEY 与 SG_PASSWORD 由 -e 注入；缺失时服务端会拒绝启动或关闭鉴权。
exec /server
