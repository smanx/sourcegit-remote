# SourceGit Remote

基于 [SourceGit](https://github.com/sourcegit-org/sourcegit) 功能设计重写的 B/S 架构 Git 客户端：Go 单二进制后端 + React 前端 + Docker 部署。

> **工作区模型**：本应用是 Git 操作面板，不是 Web IDE。工作区通过挂载卷共享给宿主机，请用本地编辑器修改代码，在浏览器中执行 Git 操作。

## 快速开始

### 本地开发（零配置）

需要先安装 Go 1.25+、Node 22+、git。

```bash
# 1. 构建前端（产物输出到 webembed/dist，由 Go embed 嵌入）
cd web
npm ci
npm run build
cd ..

# 2. 启动后端——不需要任何环境变量
go run ./cmd/server
```

浏览器打开 <http://localhost:8080>。首次启动会自动在 `./data` 目录生成加密密钥并持久化，之后复用。未设置 `SG_PASSWORD` 时无需登录（仅限本地开发）。

如需修改配置，复制 `.env.example` 为 `.env` 并编辑；真实环境变量优先级高于 `.env` 文件。

### 生产部署

```bash
docker build -t sourcegit-remote:latest .

mkdir -p /host/repos /host/data
chown -R 10001:10001 /host/repos /host/data

docker run -d \
  -p 8080:8080 \
  -v /host/repos:/repos \
  -v /host/data:/data \
  -e SG_DATA_DIR=/data \
  -e SG_ENCRYPTION_KEY="<32字节随机密钥>" \
  -e SG_PASSWORD="<访问密码>" \
  --name sourcegit-remote \
  sourcegit-remote:latest
```

**务必通过 HTTPS 反向代理（Nginx / Caddy）暴露服务**，不要把明文 8080 直接开放到公网。

## 环境变量

所有变量均可省略，全部有默认值。

| 变量 | 默认值 | 说明 |
| ---- | ------ | ---- |
| `SG_ENCRYPTION_KEY` | 自动生成 | 凭据加密密钥；未设置时自动在 `SG_DATA_DIR/encryption.key` 生成并持久化，请备份该文件 |
| `SG_DATA_DIR` | `./data` | 数据存储目录 |
| `SG_PASSWORD` | 空 | 访问密码；为空则关闭鉴权（仅本地开发） |
| `SG_PORT` | `8080` | 监听端口 |

配置来源优先级：**真实环境变量 > `.env` 文件 > 内置默认值**。`.env` 文件可从当前工作目录或可执行文件同目录加载。

## 已实现功能

- 仓库：注册本地仓库、克隆远程仓库、移除注册
- 浏览：提交历史（分支泳道图、搜索/过滤、高亮模式）、提交详情、Diff、Blame、文件树与文件内容
- 工作区：状态列表、暂存/取消暂存/丢弃、提交/Amend、Conventional Commit 前缀、储藏
- 同步：Fetch / Pull / Push（含强推）
- 分支/标签/远程/子模块：创建、删除、切换、合并、挑拣、回滚、重置、变基、清理
- 系统：凭据加密存储、审计日志、WS 进度推送、密码鉴权 + CSRF、深浅主题

## 功能覆盖

完整功能对照表见 [FEATURE-MATRIX.md](FEATURE-MATRIX.md)，开发计划与各阶段验收记录见 [DEVELOPMENT-PLAN.md](DEVELOPMENT-PLAN.md)。

已覆盖：仓库管理、提交历史（忠实移植提交图算法）、工作区与 Diff（行内高亮 + 选中行生成 patch）、冲突编辑、分支树/标签/远程/子模块/Worktree、版本比较、文件历史、统计图表、全局设置（10 分区）、17 语言、自动刷新 Watcher、AI 提交信息、高级 Git 工具（Am/Bisect/LFS/GitFlow/Archive 等）。

## 已知取舍

交互式 rebase todo 编辑、在线文件编辑（工作区由本地编辑器负责）、图片 diff 四模式、外部工具集成（浏览器无 OS 集成）、单实例 IPC / 自更新（B/S 不适用）。

## 目录结构

```
cmd/server/          # 入口
internal/api/        # HTTP 路由与处理器
internal/git/        # CLI Wrapper：安全配置注入、参数校验、porcelain 解析
internal/model/      # 数据结构
internal/store/      # 仓库注册、加密凭据、设置（JSON 持久化）
internal/api/webdist # 占位（实际前端产物在 webembed/dist）
web/                 # React + Vite 前端源码
webembed/dist/       # 前端构建产物（go:embed）
docker/              # 容器入口脚本
```

## 安全设计

所有 git 命令经统一 CLI Wrapper 执行，注入固定安全参数（禁用 hooks / filter / file 协议 / 外部 diff），禁止 shell 拼接，参数白名单校验，命令超时与可取消。容器以非 root 用户运行。
