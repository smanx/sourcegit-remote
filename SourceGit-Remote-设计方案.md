# SourceGit Remote 版设计方案（修订版）

> 将 SourceGit（Avalonia 桌面 Git 客户端）重写为 B/S 架构的 Web Git 客户端。  
> 目标：浏览器访问、Docker 部署、单二进制后端。
>
> **修订要点**：明确工作区模型与产品定位；写操作统一走 git CLI；补齐安全设计；修正部署细节；重估工作量。

---

## 一、项目定位

| 项    | 说明                                                                                                             |
| ---- | -------------------------------------------------------------------------------------------------------------- |
| 原项目  | [sourcegit-org/sourcegit](https://github.com/sourcegit-org/sourcegit)：C# / .NET 10 / Avalonia 桌面 GUI，纯客户端，无服务端 |
| 改造目标  | 前后端分离的 Web 应用：浏览器操作 Git 仓库，后端封装 Git 逻辑，Docker 部署                                                               |
| 产品形态  | **单人自托管的 Git 操作面板**：工作区由宿主机本地编辑器负责修改，Web 端负责 Git 操作                                                         |
| 不做的事  | 不做 Tauri 桌面端；不做原生安装包；不做在线文件编辑器；不做实例内多用户；跨平台由浏览器天然提供                                                        |

**核心认知**：这不是"移植"而是"重写"——原项目的 `Views/`(AXAML) 和 `ViewModels/` 完全不可复用，只有 Git 操作语义和 UI 设计可参考。同时它**不是 Web IDE**：SourceGit 本职是 Git 客户端，文件编辑交给用户已有的本地工具链。

### 1.1 工作区模型（关键决策）

Web 端无法直接读写用户本地文件。本方案采用 **"挂载卷共享工作区"** 模型：

- 每个 Git 仓库在服务端有一个工作目录，通过 Docker volume 挂载到宿主机；
- 用户用**宿主机上的本地编辑器**修改文件（与桌面版 SourceGit 的使用方式完全一致）；
- Web 端只负责 Git 操作：查看状态、Diff、暂存、提交、分支管理、推送；
- Web 端**不提供在线文件编辑器**。

这样做的好处：

- 避开"浏览器编辑服务端文件"的巨大工程量（编码、换行符、大文件、二进制文件、与本地工具链配合）；
- 工作流与桌面版一致：本地改代码 → 在 Git 客户端里提交；
- 单用户自托管下工作区是用户自己的，不存在共享冲突。

> 若未来需要"纯云端、无宿主机挂载"的形态，可在此基础上增加可选的在线编辑器，但不纳入当前范围。

### 1.2 用户模型

**不做实例内多用户**。Git 的索引（`index.lock`）、HEAD、`refs/stash`、rebase 中间态（`rebase-merge/`）天然不适合多人共享，加一把写锁并不能解决语义冲突。需要多人使用时，每人跑一个独立实例（独立卷 + 独立凭据 + 独立端口），部署更简单也更安全。

---

## 二、技术选型（已确定）

| 层    | 选型                                    | 关键理由                                                                             |
| ---- | ------------------------------------- | -------------------------------------------------------------------------------- |
| 后端语言  | **Go**                                | 单二进制静态链接；生态成熟                                                                 |
| Git 引擎 | **全部 git CLI（已核实原项目亦如此）**            | 原项目 100% 通过 `Process` 调用 git；本实现同样统一用 `exec.Command` + 安全参数注入，行为与原生 git 完全一致，且无需 go-git 依赖 |
| Web 框架 | **net/http** 或 Gin                    | 标准库够用；Gin 路由更方便                                                                  |
| 前端    | **React + Vite**                      | commit graph / diff / blame 的现成组件生态最全                                            |
| 部署    | **Go embed 嵌入前端静态文件 + 单二进制 + Docker** | 一个文件同时提供 API 和页面，无需 Nginx                                                        |

**为什么不是 Rust**：截至 2026 年底，gitoxide 多数 crate 仍是 major-zero / Initial Development，push/rebase/reset 与 hooks 仍未完备；选 Rust 就得用 git2（libgit2 C 绑定），反而引入 C 依赖。

**为什么不是 Tauri**：用户明确要标准前后端分离 + Docker，不需要桌面安装包。跨平台由浏览器提供。

**为什么不用 go-git**（已调整）：实现前核查了原项目源码，其 91 个 `Commands/*.cs` **全部**通过 `Process` 调用 git CLI，没有任何原生 Git 库。此外 go-git v5.19.4 的 `Worktree` 没有 `Rebase`、`Stash` 方法，`Repository.Merge` 仅支持 `FastForwardMerge`。因此本实现改为**所有 Git 操作（读+写）统一走 CLI**，通过统一的 Wrapper 注入安全配置，既保证行为与原项目一致，也消除了双引擎差异。

---

## 三、系统架构

```
浏览器 (React SPA)
    │  HTTPS / REST + WebSocket
    ▼
Go 单二进制
    ├── HTTP Server (net/http)  ── 静态文件 (embed) + REST API + WS 推送
    ├── Auth / CSRF             ── 单用户登录、Cookie、CSRF token
    ├── Service 层              ── 业务逻辑编排、审计日志
    ├── Git Engine
    │     └── CLI Wrapper       ── 所有读写操作；注入安全 config；超时/取消；porcelain 输出解析
    ├── Store                   ── 配置 / 加密凭据 / 任务状态 / 审计日志 (SQLite)
    └── Workspace Manager       ── 仓库注册 / 路径映射 / 并发锁 / 冲突状态检测
    │
    ▼
挂载卷 (Git 仓库工作区，与宿主机本地编辑器共享)
```

**进程模型**：单进程。前端静态资源编译期 embed 进二进制，运行时一个端口同时服务页面和 API。

---

## 四、后端设计

### 4.1 目录结构

```
sourcegit-remote/
├── cmd/server/main.go          # 入口
├── internal/
│   ├── api/                    # HTTP handler / 路由注册
│   │   ├── repo.go             # 仓库管理
│   │   ├── git.go              # Git 操作端点
│   │   ├── ws.go               # WebSocket 事件推送
│   │   └── auth.go             # 登录 / 会话 / CSRF
│   ├── service/                # 业务逻辑
│   │   ├── repo_service.go
│   │   └── git_service.go
│   ├── git/                    # Git 引擎封装
│   │   ├── cli.go              # CLI wrapper：安全 config 注入、参数白名单、porcelain 解析
│   │   ├── credentials.go      # SSH / HTTPS 凭据注入
│   │   ├── conflict.go         # 冲突 / rebase 中间态检测
│   │   └── lock.go             # 工作区并发锁
│   ├── security/               # 安全配置与审计
│   │   ├── config.go           # 固定的 git -c 安全参数
│   │   └── audit.go
│   ├── store/                  # 持久化
│   │   └── store.go
│   └── model/                  # 数据结构（Commit/Branch/Diff/...）
├── web/                        # 前端构建产物（go:embed）
├── go.mod
└── Dockerfile
```

### 4.2 API 分组

| 分组 | 端点示例 | 说明 | 引擎 |
| -- | --------------------------------------------------- | ---------------- | ---- |
| 仓库 | `GET /api/repos`、`POST /api/repos`（注册/克隆） | 注册已有仓库或克隆新仓库 | 配置 / CLI(clone) |
| 查询 | `GET /api/repos/:id/log`、`/diff`、`/blame`、`/status`、`/tree` | 高频读，分页 | git CLI（定制 format/porcelain） |
| 写操作 | `POST /api/repos/:id/stage`、`/commit`、`/fetch`、`/pull`、`/push`、`/branch`、`/tag`、`/stash` | 按仓库加锁串行化 | git CLI |
| 高级 | `POST /api/repos/:id/merge`、`/cherry-pick`、`/rebase`（后续版本） | 冲突时返回状态，本地解决后 continue/abort | git CLI |
| 事件 | `WS /ws/events` | 命令日志 / 进度推送 | - |
| 审计 | `GET /api/audit` | 写操作历史 | Store |

### 4.3 关键设计点

- **并发锁**：每个工作区一把写锁，所有 mutate 操作串行化，避免仓库损坏；读操作允许并发，但写操作期间对同一仓库的读返回"状态变化中"。
- **工作区映射**：Web 端不提供路径选择器，后端提供仓库注册接口，容器内路径 ↔ 宿主挂载卷通过配置映射，启动前校验目录存在且是 Git 仓库。
- **CLI Wrapper**（所有 Git 操作的唯一入口）：
  - 用 `exec.Command` 传参数数组，**绝不拼 shell 字符串**；
  - 参数白名单校验（分支名限制为 `^[A-Za-z0-9._/-]+$` 且不能以 `-` 开头，路径限制在注册的工作区内）；
  - 统一注入安全配置（见第六章）；
  - 设置 `GIT_TERMINAL_PROMPT=0`、`GIT_ASKPASS=/bin/true`，杜绝交互挂起；
  - 解析输出一律用 `--porcelain=v1 -z` 等机器可读格式，禁止解析 human-readable 文本；
  - 所有命令带 `context` 超时，可取消，进度经 WS 推送。
- **凭据**：SSH key / Token 服务端加密存储；密钥由环境变量 `SG_ENCRYPTION_KEY` 注入，**缺失则拒绝启动**；SSH 通过受控 `GIT_SSH_COMMAND` 脚本使用私钥，HTTPS token 通过临时 `extraheader` 注入，不写入仓库 config。
- **冲突与中间态**：检测 `MERGE_HEAD`、`rebase-merge/`、`rebase-apply/` 等文件，向前端暴露"冲突中/变基中"状态；**MVP 不提供在线冲突解决**，用户在本机编辑器解决后，Web 端仅提供 `continue` / `abort` 按钮。
- **交互式 rebase**：MVP 不做。后续若要支持，采用非交互方式（todo 文件经 `GIT_SEQUENCE_EDITOR` 注入 + `exec.Command` 驱动），不尝试在 Web 上重现完整的交互式会话。

---

## 五、前端设计

### 5.1 技术栈

- React 18 + Vite + TypeScript
- 路由：React Router
- 状态：Zustand（UI 状态）+ TanStack Query（服务端状态、缓存、轮询失效）
- UI 组件：Ant Design 或 shadcn/ui

### 5.2 核心组件

| 组件 | 选型 | 说明 |
| ---- | ------------------------------- | ------------------------- |
| Commit Graph | **自研 SVG 布局**（参考 SourceGit 的 lane 分配思路） | `gitgraph.js` 是按数据画图的库，不适合直接渲染真实 git 历史；后端返回 commit + parents + refs，前端做 lane 分配与连线 |
| Diff 视图 | Monaco Editor 或 CodeMirror 6 | 并排 diff / 语法高亮；大文件虚拟滚动 |
| Blame | 自研（基于 API 返回的行归属数据） | 按行分块加载 |
| 文件树 / 状态 | 自研 | 改动来自挂载卷上的本地编辑器，Web 只展示 |
| 虚拟滚动 | react-window | 大仓库 commit 列表 / 文件列表性能 |

### 5.3 页面结构

```
登录 → 仓库列表 → 仓库主页
                    ├── 状态 / 文件树（改动来自宿主机本地编辑器）
                    ├── 提交历史（graph）
                    ├── 分支 / 标签 / 远程
                    ├── Diff / Blame
                    └── 设置（凭据 / 常规配置 / 审计日志）
```

---

## 六、安全设计（新增）

服务端执行 git 且仓库来源不可信，必须假定恶意输入。

| 威胁 | 对策 |
| ---- | ---- |
| 恶意仓库的 hooks / clean-smudge filter / 子模块 checkout 执行任意命令 | 所有 git 命令经 CLI Wrapper 注入固定安全配置（见下）；禁用 hooks、外部 filter、file/ext 协议；容器非 root |
| 参数注入 | `exec.Command` 无 shell；参数白名单；路径限定在注册工作区内 |
| 服务端读本地文件 | `protocol.file.allow=never`、`protocol.ext.allow=never` |
| 用户 gitconfig 中的恶意配置 | `GIT_CONFIG_NOSYSTEM=1`，`HOME` 指向受控空目录，不加载宿主机 gitconfig |
| 交互挂起 / 长任务 | `GIT_TERMINAL_PROMPT=0`、`GIT_ASKPASS=/bin/true`、context 超时 + 取消 |
| 凭据泄露 | 加密存储 + 外部注入密钥；不写入仓库 config；内存中使用后清零 |
| 会话劫持 / CSRF | `HttpOnly` + `Secure` + `SameSite=Lax` Cookie；所有 POST 带 CSRF token |
| 越权操作 | 单用户实例；操作审计日志；敏感操作需二次确认 |

CLI Wrapper 为每条 git 命令注入的固定参数：

```
git -c core.hooksPath=/dev/null \
    -c core.attributesFile=/dev/null \
    -c protocol.file.allow=never \
    -c protocol.ext.allow=never \
    -c diff.external= \
    -c filter.lfs.smudge= \
    -c filter.lfs.clean= \
    <command> ...
```

> 副作用：LFS 与自定义 filter 不可用，与"不做 LFS"的范围一致。

---

## 七、部署方案

### 7.1 Dockerfile（多阶段，修正版）

```dockerfile
# Stage 1: 构建前端
FROM node:22-alpine AS web-builder
WORKDIR /web
COPY web/package*.json ./
RUN npm ci
COPY web/ .
RUN npm run build

# Stage 2: 构建 Go 二进制
FROM golang:1.25-alpine AS go-builder
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
COPY --from=web-builder /web/dist ./web/dist
RUN CGO_ENABLED=0 go build -o /out/server ./cmd/server

# Stage 3: 运行
FROM alpine:3.20
RUN apk add --no-cache git git-lfs openssh-client gnupg ca-certificates tini \
 && addgroup -S sg && adduser -S -G sg -h /home/sg sg \
 && mkdir -p /home/sg && chown -R sg:sg /home/sg
COPY --from=go-builder /out/server /server
COPY docker/ssh-wrapper.sh /usr/local/bin/ssh-wrapper  # 受控的 GIT_SSH_COMMAND
RUN chmod +x /server /usr/local/bin/ssh-wrapper
USER sg
ENV HOME=/home/sg
VOLUME /repos
VOLUME /data
EXPOSE 8080
ENTRYPOINT ["/sbin/tini", "--", "/server"]
```

### 7.2 运行

```bash
# 首次准备：宿主机目录授权给容器内用户（UID 见 docker exec id sg）
mkdir -p /host/repos /host/data
chown -R 10001:10001 /host/repos /host/data

docker run -d \
  -p 8080:8080 \
  -v /host/repos:/repos \
  -v /host/data:/data \
  -e SG_DATA_DIR=/data \
  -e SG_ENCRYPTION_KEY="<32字节随机密钥>" \
  --name sourcegit-remote \
  sourcegit-remote:latest
```

浏览器访问 `http://host:8080`。**生产环境必须前置 TLS**：用反向代理终止 HTTPS，或由宿主机 Nginx/Caddy 提供证书；不要把 8080 明文直接暴露到公网。

### 7.3 权限与密钥

- 容器以非 root 用户 `sg` 运行，根文件系统可设为只读（`/data`、`/repos`、`/home/sg` 除外）；
- `SG_ENCRYPTION_KEY` 由环境变量注入，缺失时服务拒绝启动；
- 凭据文件权限 0600，仅 `sg` 用户可读；
- 挂载卷权限需与容器内 UID 匹配，首次启动前在宿主机 `chown`。

---

## 八、工作量估算（重估）

| 阶段 | 内容 | 估算 |
| ---- | ----------------------------------------- | ------- |
| 0 | **PoC 验证**（性能、CLI 安全配置、SSH、graph 布局、卷权限） | 3~5 天 |
| 1 | 后端骨架 + CLI Wrapper + 安全配置 + 仓库注册 + 基础读 API | 2~3 周 |
| 2 | 前端骨架 + 仓库列表 + 状态页 + 文件树 | 2~3 周 |
| 3 | Commit graph + Diff + Blame 三大核心视图 | 6~10 周（最大头） |
| 4 | 写操作（stage/commit/fetch/pull/push/branch/tag/stash） | 3~4 周 |
| 5 | 鉴权 / 凭据 / 审计 / 安全加固 | 2~3 周 |
| 6 | Docker 化 + 测试 + 打磨 | 2~3 周 |
| **MVP（0+1+2+4 基础 + 简化版 3）** | | **约 3~4 人月** |
| **完整版（完整 graph/diff/blame + 高级操作 + 打磨）** | | **约 8~12 人月** |

> 原估算 4~6 人月对应的是"功能齐全 + 多用户 + 打磨"，在明确工作区模型与安全边界后不再成立。建议按 MVP 立项，完整版作为后续迭代。

---

## 九、风险与对策

| 风险 | 对策 |
| ---- | ------------------------------- |
| 工作区语义不清（浏览器改不到本地文件） | 明确定位为 Git 面板；工作区经挂载卷共享给宿主机本地编辑器，Web 只做 Git 操作 |
| 多用户共享工作区冲突 | 不做实例内多用户；需要多人时各跑各的实例（独立卷 + 独立凭据） |
| go-git API 缺口（无 rebase/stash、merge 仅 FF） | 写操作全部走 CLI；go-git 仅用于读 |
| 恶意仓库 / 配置导致 RCE | CLI Wrapper 注入安全 config；非 root 容器；禁用 hooks/filter/submodule/file 协议 |
| 大仓库 log/blame 性能 | 分页 + 缓存 + 虚拟滚动；必要时切 CLI `--porcelain` 流式解析 |
| 凭据安全 | 加密存储 + 密钥外部注入（缺失拒绝启动）；HttpOnly/Secure/SameSite Cookie + CSRF token |
| rebase / 冲突解决复杂 | MVP 不做；后续以"状态显示 + 本地解决 + continue/abort"形式提供 |
| 长任务挂起 / 无进度 | context 超时 + 取消；`GIT_TERMINAL_PROMPT=0`；WS 推送进度 |
| CLI 输出解析脆弱 | 统一 `--porcelain -z` 机器可读格式，禁止解析 human-readable 输出 |
| 挂载卷权限不匹配 | 启动前在宿主机 chown；文档给出 UID 获取方式 |

---

## 十、决策记录（为什么排除其他方案）

| 方案 | 排除原因 |
| ---- | ------------------------------------- |
| Docker + Xvfb 跑原版 Avalonia GUI | 不是前后端分离；本质是远程桌面 |
| Tauri 桌面重写 | 用户不需要桌面安装包；跨平台由浏览器提供即可 |
| 一份核心双入口（Tauri + Axum） | 复杂度高，用户要的是标准前后端分离 |
| Rust 后端（gitoxide） | 核心库仍 major-zero，push/rebase/reset/hooks 未完备；git2 引入 C 依赖 |
| go-git（读写全部） | 无 Rebase/Stash API、Merge 仅 FastForward；原项目本身也是 100% CLI → 全部统一 CLI |
| Web 内文件编辑器（在线编辑工作区文件） | SourceGit 是 Git 客户端不是编辑器；工作区经挂载卷共享给本地编辑器即可，避免重复造轮子 |
| 实例内多用户隔离 | Git 索引/HEAD/stash/rebase 中间态天然不共享；改为实例级隔离，部署更简单 |
| Vue 前端 | 生态稍弱，Git 可视化组件少 |
| Next.js | 前后端不分离，不符合"后端单二进制"要求 |

---

## 十一、下一步

1. **PoC 验证（3~5 天，先做这个）**：
   - go-git 在真实大仓库上的 log/blame 耗时是否可接受；
   - CLI Wrapper 注入安全 config 后能否正常 clone/fetch/push（含 SSH）；
   - commit graph 布局算法在 1000+ commit 上的渲染表现；
   - Docker 非 root + 挂载卷权限是否可用。
2. 搭建 Go 后端最小骨架：CLI Wrapper + 安全配置注入 + 仓库注册 + `log` / `status` API。
3. 搭建 React + Vite 前端骨架，调通第一个 API。
4. 确定 commit graph 布局方案（自研 lane 分配 vs 现成库）。
5. 按 MVP 范围逐步补齐 Git 操作与视图，再迭代高级功能。

---

## 十二、实现状态（2026-12-04，全部阶段完成）

已完成 P0~P7 全部开发阶段，代码位于本目录：

- **后端**：Go 单二进制（`cmd/server`），CLI Wrapper 统一执行所有 git 操作（100+ 命令函数）；仓库注册/克隆、完整读写 API、每仓库写锁、审计日志、WS 进度推送 + Watcher 自动刷新、加密凭据、可选密码鉴权与 CSRF、偏好设置、AI 代理、Git 配置、GitFlow/LFS/Bisect 等高级命令。
- **前端**：React 18 + Vite + TypeScript，23 个组件；忠实移植原版提交图布局算法、行内 Myers 高亮、PatchGenerator、模板引擎、NumericSort 自然排序；17 语言本地化（动态加载）、原版精确主题色、SVG 统计图表、命令面板、10 分区设置。
- **UI 骨架**：顶部多标签 + 49px 图标栏 + 分支树过滤面板 + 上下分栏详情，与原版截图高度一致。
- **构建/验证**：`npm run build` → `webembed/dist` → Go embed 单二进制；Dockerfile 多阶段构建；`go build ./...` 通过；在 6147 提交的 SourceGit 仓库上完成端到端浏览器验收，无 console 错误。

详见 [FEATURE-MATRIX.md](FEATURE-MATRIX.md)（功能对照）与 [DEVELOPMENT-PLAN.md](DEVELOPMENT-PLAN.md)（各阶段验收记录）。

**明确取舍**：交互式 rebase todo 编辑、在线文件编辑、图片 diff 四模式、外部工具/OS 集成、单实例 IPC/自更新。
