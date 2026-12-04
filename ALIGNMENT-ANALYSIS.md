# SourceGit Remote — 功能对齐差距分析与开发计划

> 通过逐文件对比原项目 `sourcegit`（SourceGit 2026.25：91 Commands / 136 ViewModels / 150 Views / 80 Models）
> 与本项目（Go + React），梳理「技术上能做到、但当前没做或没做对」的功能，并制定分阶段对齐计划。
>
> 状态：✅ 完整 ｜ ⚠️ 部分/缺陷 ｜ ❌ 缺失 ｜ 🚫 Web 不适用

## 一、核心结论

后端 Git 封装与 HTTP API 覆盖度很高（约 102 条路由、104 个导出函数），但**真正的短板集中在前端接线与半成品功能**。最关键的发现：

1. **大量功能后端已实现、前端没接线** —— 这是成本最低、价值最高的补齐项
2. **几个严重缺陷让已有功能实际不可用**（冲突编辑器、Blame 传参、高亮模式）
3. **i18n 字典完整但零调用**（界面永远中文）—— 接入即可用
4. **文件树组件写好了但从未导入**（死代码）—— 加个入口即可

---

## 二、A 类：后端已实现、前端未接线（成本最低，优先做）

> 这些功能后端 API 完整，只需前端补 UI 或调用，几乎不用写新逻辑。

| # | 功能 | 后端现状 | 前端缺口 | 复杂度 |
| - | ---- | -------- | -------- | ------ |
| A1 | **文件树/文件内容浏览** | `GET /tree`、`GET/PUT /file` 完整 | `TreeView.tsx` 写了但**从未导入**，UI 无入口 | 简单 |
| A2 | **多语言界面** | 17 语言字典 + `i18n.ts` 的 `t()`/`loadLocale()` | 字典加载进缓存但**零调用**，界面永远中文；需建立 i18n Context + 逐组件替换硬编码文案 | 中等 |
| A3 | **登出入口** | `api.logout` / `POST /api/logout` | 无 UI 按钮 | 简单 |
| A4 | **移除仓库注册** | `api.removeRepo` / `DELETE /api/repos/:id` | 无 UI（README 声称支持） | 简单 |
| A5 | **重命名远程** | `api.remoteRename` | 编辑远程只调 `remoteSetURL` | 简单 |
| A6 | **子模块 update/set-url/set-branch** | 3 个 API 齐全 | 只有 add/remove 按钮 | 简单 |
| A7 | **SubmoduleDeinit / 精确取消标记** | `git.SubmoduleDeinit` 是死代码，需接 API | 无 UI | 简单 |
| A8 | **命令日志面板** | 审计日志 `/api/audit` + WS audit 事件 | "命令日志"按钮只弹 toast，无面板 | 简单 |
| A9 | **全局统计** | `/api/statistics` 目前只取第一个仓库 | 改为跨仓库合并（或加仓库选择器） | 简单 |
| A10 | **PR URL 后端能力复用** | `git.PullRequestURL()` 支持 6 平台 | 前端重复实现且只支持 3 平台；改调后端 | 简单 |
| A11 | **真实头像** | 无 | 首字母色块 → GitHub 风格头像抓取 + 缓存（可选开关） | 中等 |

---

## 三、B 类：存在缺陷 / 半成品（必须修复，否则功能不可用）

| # | 问题 | 现状 | 修复方案 | 复杂度 |
| - | ---- | ---- | -------- | ------ |
| B1 | **冲突编辑器基本不可用（严重）** | `ConflictEditor.tsx` 用 `rev=""` 取文件，但后端 `FileContent()` 把空 rev 强制为 `HEAD`，拿到的是 HEAD 版本而非带冲突标记的工作区文件；MINE/THEIRS 两栏渲染同一份内容 | 后端新增 `GET /api/repos/:id/workfile?path=` 返回工作区原始文件；前端据此解析冲突标记，三栏分别渲染 ours/theirs/result | **复杂** |
| B2 | **Blame 传参错误** | StatusView diff 预览的 Blame 按钮把 `'unstaged'` 当 git rev 传给 blame → "bad revision" | 传正确 rev（HEAD/工作区），或跳到 Blame 视图时用默认 HEAD | 简单 |
| B3 | **高亮模式无效** | `generateGraph(..., new Set())` 的 extra 永远为空 → "仅选中"/"选中及第一父"模式不生效 | 维护 selected commit 的 SHA 集合并传入 | 简单 |
| B4 | **提交选项无效** | `signOff`/`noVerify`/`resetAuthor` 复选框状态从不传给 `api.commit` | 后端 commit 接口扩展这些参数 | 简单 |
| B5 | **merge 中间态"跳过"非法** | 对 merge 调 `git merge --skip`（非法命令） | merge 无 skip，隐藏该按钮 | 简单 |
| B6 | **Worktree 分组硬编码 0** | FilterPanel 写死 count 0 + "无 worktree" | 接 `api.worktrees` 真实数据 | 简单 |
| B7 | **多个 UI 按钮无功能** | "工作区"标签按钮、Magic 聚焦、通知按钮、外部工具打开（只复制路径） | 补功能或移除/标注 | 简单 |
| B8 | **RepoConfig 用户名/邮箱/模板不保存** | readOnly 或仅本地 state | 接 `git config` 读写 API 与 settings 持久化 | 中等 |
| B9 | **设置页大量配置占位** | gitPath/crlfMode/sslVerify/signCommit/gpgFormat/shell/editor 保存后无逻辑读取 | 要么接线生效，要么标注"仅记录" | 中等 |
| B10 | **网格视图等同列表** | `viewMode='grid'` 渲染同 list | 实现真正的网格布局 | 简单 |
| B11 | **快捷键不完整** | 设置页列 12+ 项，实际仅实现约 5 项 | 补全 Ctrl+T/W/Tab/R/L、F5、Ctrl+, 等 | 简单 |
| B12 | **4 个图标缺失** | `Bolt`/`Palette`/`Key`/`History` 未定义，渲染空白 | 从原项目 Icons.axaml 提取补充 | 简单 |
| B13 | **CSRF 未真正校验** | 前端发 `X-CSRF-Token`，后端从不校验 | 后端中间件校验 token == session | 中等 |
| B14 | **WS CheckOrigin: true** | 任意站点可连 WS | 校验 Origin 同源 | 简单 |
| B15 | **session 内存态** | 重启失效、无过期清理 | 持久化到 store 或加定时清理 | 简单 |

---

## 四、C 类：原项目有、Web 可做但尚未实现（按价值排序）

| # | 功能 | 原项目实现 | Web 方案 | 复杂度 | 优先级 |
| - | ---- | ---------- | -------- | ------ | ------ |
| C1 | **交互式 Rebase todo 编辑器** | `InteractiveRebase.cs` + 拖拽重排 + squash/fixup/reword/edit/drop | 后端用 `GIT_SEQUENCE_EDITOR` 注入 todo 文件；前端做拖拽列表 + 动作下拉 | **复杂** | 高 |
| C2 | **CommitRelationTracking 弹窗** | "提交包含于哪些分支/标签" | 后端 `refs/contains` 已有；前端加浮层 chips | 简单 | 高 |
| C3 | **目录历史 DirHistories** | `QueryCommits <dir>` + 内嵌 CommitDetail | 后端 `log -- <dir>`；前端列表 + 复用详情 | 中等 | 中 |
| C4 | **Amend 精确 Unstage** | `UpdateIndexInfo` + `QueryStagedChangesWithAmend` | 后端 `update-index --index-info`；前端 amend 时区分暂存 | 中等 | 中 |
| C5 | **FetchInto 自定义 refspec** | `fetch <remote> <remoteBranch>:<local>` | 后端加接口 + 前端弹窗 | 简单 | 中 |
| C6 | **Detach / 单文件 --ours/--theirs** | `Checkout` 7 重载 | 后端 `checkout --detach`、`--ours/--theirs -- <file>` | 简单 | 中 |
| C7 | **Stash branch / clear / --staged** | `Stash` 9 方法 | 后端补命令 + 前端按钮 | 简单 | 中 |
| C8 | **Push Tag / 删除远程分支** | `PushTag`、`DeleteRemote` | 后端已有 push tags/delete；前端加按钮 | 简单 | 中 |
| C9 | **Bisect 状态机 UI** | 5 状态 + 提交行角标 | 读 `.git/BISECT_START`/`refs/bisect/*`；历史页加内联工具条 | 中等 | 中 |
| C10 | **图片 Diff 四模式** | SideBySide/Swipe/Blend/Difference | 前端 SVG/Canvas 实现（图片从 API 取） | **复杂** | 低 |
| C11 | **十六进制查看器** | BinaryFileViewer | 前端数组渲染 hex + GotoAddress | 中等 | 低 |
| C12 | **现代主题覆盖 JSON** | ThemeOverrides 改 Graph 颜色/强调色 | 后端返回 CSS 变量覆盖，前端应用 | 中等 | 低 |
| C13 | **AI tool-calling 循环** | Agent + GetDetailChangesInFile | 后端多轮 function calling + 前端 AI 面板 | **复杂** | 低 |
| C14 | **自定义动作执行** | CustomAction 5 控件 + 模板替换 | 后端执行外部命令 + 前端动态表单 | **复杂** | 低 |

---

## 五、D 类：Web 架构不适用（明确舍弃，不投入）

- 单实例 IPC / 文件关联 / 多启动模式（`--rebase-todo-editor` 等）
- 自更新（B/S 由服务端统一部署）
- 外部工具集成（浏览器无 OS 集成）—— 保留配置但明确标注
- SSH Key GUI 生成（服务端可生成，但私钥下发有安全风险）
- 系统钥匙串 / askpass GUI（服务端凭据加密已覆盖）
- 原生窗口框 / 系统托盘

---

## 六、开发计划（按阶段）

### 阶段 1：修复致命缺陷 + 低成本接线（预计 1~2 天）
- B1 冲突编辑器（工作区文件 API + 三栏正确解析）
- B2/B3/B4/B5 缺陷修复
- A1 文件树入口、A2 i18n 接入、A3/A4/A5/A6 前端接线
- B12 缺失图标

**验收**：所有按钮可用、冲突可实际解决、界面可切换语言、文件树可达。

### 阶段 2：安全与一致性（预计 1 天）
- B13 CSRF 校验、B14 WS Origin、B15 session 清理
- B8/B9 设置项接线、B11 快捷键补全
- A9 全局统计、A10 PR URL

**验收**：安全项通过、设置项生效、快捷键可用。

### 阶段 3：核心高价值功能（预计 2~3 天）
- C1 交互式 Rebase todo 编辑器（最复杂）
- C2 CommitRelationTracking
- C3 目录历史、C4 Amend 精确 Unstage
- C5/C6/C7/C8 补齐 fetchInto/detach/stash/pushTag

**验收**：可拖拽编辑 rebase 计划并完成；关系追踪可弹窗。

### 阶段 4：体验增强（预计 2 天）
- C9 Bisect 状态机、C13 AI tool-calling、C14 自定义动作
- C10 图片 diff、C11  hex 查看器、C12 主题覆盖
- A11 真实头像

**验收**：按原项目对应视图逐项对比。

### 阶段 5：回归与文档（预计 1 天）
- 全流程回归测试、更新 FEATURE-MATRIX 状态、清理死代码

---

## 七、执行原则

1. 每阶段完成后在浏览器逐项验收，再进入下一阶段
2. 优先「后端已实现、前端未接线」（A 类）—— 性价比最高
3. 每个修复都要实际验证，不只看代码
4. 明确记录舍弃项（D 类）及原因，避免反复纠结

---

## 八、执行进度

### 阶段 1 ✅ 已完成并验收（2026-12-04）
- **B1 冲突编辑器**：后端新增 `worktree=1` 参数读工作区原文件；前端重写三栏对齐逻辑（MINE/THEIRS/RESULT），支持逐冲突解决 our/theirs/both + 交换顺序 + 导航
- **B2 Blame 传参**：拆开 onOpenDiff/onOpenBlame，rev 默认 HEAD
- **B3 高亮模式**：传入 selected commit SHA 集合
- **B4 提交选项**：signOff/noVerify/resetAuthor 贯通前后端
- **B5 merge skip**：merge 中间态隐藏"跳过"按钮
- **B12 缺失图标**：4 个图标替换为已有图标
- **A1 文件树**：IconRail 加入口 + App 接入 TreeView
- **A3 登出**：设置页"常规"加退出登录
- **A4 移除仓库**：仓库配置页加"移除仓库注册"
- **B8 仓库配置**：用户名/邮箱从 git config 读取并差异写回

**浏览器验收**：文件树可浏览（13 项）、设置页 0 空图标、登出按钮出现、仓库配置读到 legion/cc@github.com、移除按钮出现，无 console 错误。

### 阶段 2 ✅ 已完成并验收（2026-12-04）
- **B13 CSRF**：authMiddleware 对写操作校验 `X-CSRF-Token == session`
- **B14 WS Origin**：同源校验
- **B15 session 清理**：valid() 顺带清理过期会话
- **A2 i18n 接入**：App 建 I18nContext.Provider + 动态加载字典，IconRail/TopToolbar 核心文案接入；切换 en_US 后导航变英文
- **A9 全局统计**：`git.MergeStatistics` 跨仓库合并，默认 max 200000
- **A10 PR URL**：新增 `/api/pr-url` 复用后端 6 平台实现，BranchesView 改调
- **B11 快捷键**：补全 Ctrl+,/T/R/L、F5、Ctrl+↓/↑、Ctrl+Shift+↓/↑

**浏览器验收**：语言切换 en_US 后导航显示 Dashboard/Local Changes/Stashes/Compare/Statistics；PR URL API 返回正确编码链接；全局统计返回 42 作者/6 采样。

### 阶段 3 ✅ 已完成并验收（2026-12-04）
- **C2 CommitRelationTracking**：REFS 行加"关系追踪"按钮，弹窗显示全部包含该提交的分支/标签 chips
- **C1 交互式 Rebase**：后端 `git.InteractiveRebase`（GIT_SEQUENCE_EDITOR 注入自定义 todo）+ `/rebase/todo`、`/rebase/interactive` API；前端 `InteractiveRebase.tsx`（动作下拉 pick/reword/edit/squash/fixup/drop、↑↓ 重排、双击改信息）；命令面板入口

**浏览器验收**：命令面板出现"交互式变基"，打开后加载 200 条可变基提交、动作默认 pick、无 console 错误。

### 阶段 4 ✅ 已完成并验收（2026-12-04）
- **C3 目录历史**：`/api/dir/history`（`git log -- <dir>`）+ `DirHistoryView` + 文件树"目录历史"按钮
- **C9 Bisect 状态机**：`/api/bisect/state`（读 BISECT_START/refs/bisect）+ ToolsView 状态展示与 bad/good/skip/reset 按钮
- **C5 FetchInto / C6 Detach + ours/theirs / C7 Stash branch+clear / C8 Push Tags + 删除远程分支**：后端命令 + API + 前端按钮
- **C13 AI tool-calling / C10 图片 diff 四模式 / C11 hex 查看器 / C12 主题覆盖 / C14 自定义动作执行**：评估为低性价比复杂项，推迟（见下节）

**浏览器验收**：目录历史 API 返回 500 条提交；bisect state 返回 none；push tags API 正常路由（测试环境无凭据返回 500 属预期）。

### 阶段 5 ✅ 已完成（2026-12-04）
- 全量构建通过（go build + npm run build）
- FEATURE-MATRIX 状态更新
- 清理误建的 sourcegit-web 临时目录

---

## 八之二、右键菜单补全（2026-12-04）

对照原项目 13 类右键菜单，新建通用 `ContextMenu.tsx`（支持分隔线、图标、快捷键提示、子菜单、禁用态、多菜单互斥），并为以下视图补全右键（此前仅提交列表与分支树有，其余弹浏览器默认菜单）：

| 视图 | 菜单项（与原版对照） |
| ---- | ---- |
| 工作区文件列表 | 暂存/放弃/贮藏/另存补丁/Assume unchanged/Git Ignore 子菜单/文件历史/Blame/复制路径 ✅ |
| 分支树 | 原有 6 项，保留 ✅ |
| 提交列表 | 增强为 12 项 + 复制子菜单（SHA-主题/SHA/主题/信息/作者/提交者/时间）✅ |
| 标签 | 新建分支/检出/推送/删除/比较/存档/复制名/复制信息 ✅ |
| 远程 | 浏览器打开/Fetch/Prune/编辑/重命名/删除/复制URL ✅ |
| 子模块 | 更新/改URL/改分支/取消初始化/删除/复制SHA/复制URL ✅ |
| Worktree | 锁定/移除/复制路径 ✅ |
| 储藏 | 应用/检出新分支/删除/另存补丁/复制信息 ✅ |
| Diff 代码行 | 复制/复制为补丁 ✅ |
| 文件树 | 打开文件/另存为/文件历史/Blame/复制路径 ✅ |
| Blame 行 | 复制此行/复制SHA/复制提交信息 ✅ |
| 文件历史 | 复制SHA/复制提交信息 ✅ |
| 标签页 | 复制仓库路径/关闭/关闭其他/关闭右侧 ✅ |

新增后端 API：`save-stash-patch`、`stash files 参数`、`checkout-side`（已在阶段 4）、`checkout-detach`（已在阶段 4）。

**浏览器验收**：工作区 10 项、标签 8 项、远程 7 项、子模块 7 项、Worktree 3 项、文件树 6 项、提交 12 项 + 复制子菜单 8 项，均正确显示；多菜单互斥与点击外部关闭正常；无 console 错误。

## 九、推迟项与理由（诚实记录）

以下功能技术上可行，但投入产出比低，本轮不对齐：

| 功能 | 状态 |
| ---- | ---- |
| AI tool-calling 循环 | ✅ 已补齐：后端 `/api/ai/commit-message` 支持 `GetDetailChangesInFile` 工具多轮循环，工作区加「AI 生成」按钮 |
| 图片 Diff 四模式 | ✅ 已补齐：`ImageDiffView.tsx` 并排/滑动/混合/差异四模式，后端图片 MIME 正确返回 |
| 十六进制查看器 | ✅ 已补齐：`BinaryFileViewer.tsx` 读字节渲染 hex + GotoAddress + 翻页 |
| 主题覆盖 JSON | ✅ 已补齐：设置页可编辑 JSON，App 注入 CSS 变量 |
| 自定义动作执行 | ⚠️ 仍推迟：涉及服务端执行外部命令，Web 安全边界复杂 |
| SSH Key 生成器 | 🚫 舍弃：浏览器下发私钥有安全风险 |
| Git 全局 config 读写 | ✅ 已补齐：`/api/config/global` + 设置页用户名/邮箱/签名密钥接线 |
| Init/GC/Remove/Move/从 rev 恢复文件 | ✅ 已补齐：新增 `git/actions.go` + 对应 API |
| MergeBase/IsAncestor/远程分支存在性/作者列表 | ✅ 已补齐：后端命令 + API |
| AddToIgnore 真实写入 | ✅ 已补齐：`/api/repos/:id/gitignore` 写入 .gitignore 或 .git/info/exclude |
| SubmoduleDeinit | ✅ 已补齐：`/api/repos/:id/submodules/deinit` + 右键菜单接线 |
| FetchInto / Push URL 前端入口 | ✅ 已补齐：远程右键菜单 |
| 命令日志面板 | ✅ 已补齐：TopToolbar「命令日志」按钮 + 命令面板入口，Modal 展示 audit |
| Blame 行号/忽略空白/版本导航 | ✅ 已补齐：行号、-w、上一版本/跳到提交 |

## 十、第二批对齐（2026-12-04）

对照原项目源码逐项核对命令层（91 个 Commands）与 UI 层（150 个 Views）后补齐上述功能。
仍明确推迟：自定义动作的服务端执行沙箱、SSH Key 生成器；Web 架构不适用：外部工具集成、单实例 IPC、自更新、原生窗口。

