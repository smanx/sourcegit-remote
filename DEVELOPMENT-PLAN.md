# SourceGit Remote 后续开发计划（对齐原项目）

> 目标：在已完成 MVP 的基础上，按**功能覆盖**与**UI 高保真**两条线逼近原项目 SourceGit。
> 原则：能从原项目直接提取的（图标、主题色、算法）就提取，不凭印象重写；Web 上做不到的明确记为取舍。

---

## 零、现状差距评估

| 维度 | 当前实现 | 原项目 | 差距 |
| ---- | -------- | ------ | ---- |
| 整体布局 | 仓库侧栏 + 顶部标签 + 工具栏 | 顶部多标签页 + 49px 图标栏 + 分支树侧栏 + 上下分栏 | **大** |
| 提交图 | 已忠实移植布局算法 | 同左 | 小（需细化颜色/高亮/交互） |
| 历史详情 | 右侧分栏 | 下方分栏 + Information/Changes/Files 三 Tab | 中 |
| Diff | 基础文本 diff | 行内高亮、图片/二进制/LFS/子模块 diff、选中行生成 patch | **大** |
| 工作区 | 基础暂存/提交 | 提交模板/工具箱、三种视图、Amend 选项、InProgress 条 | **大** |
| 分支管理 | 平铺列表 | 分支树、固定分支、上游设置、右键菜单 | 中 |
| 全局功能 | 主题/凭据/审计 | 六 Tab 设置、快捷键、命令面板、17 语言、自动刷新 | **大** |
| Git 操作 | 约 60% | 91 个 Command 类 | 中 |

---

## 一、P0：视觉骨架重构（最高优先级，1~2 周）✅ 已完成（2026-12-04）

> **验收记录**：浏览器实测通过。顶部多标签栏、工具栏、49px 图标栏、分支树过滤面板、上下分栏布局、300 条提交 + 提交图、详情三 Tab、头像/相对时间、174 图标提取、原版主题色值、快捷键（Ctrl+1/2/3/P/B）、命令面板、可拖拽分隔条均正常，无 console 错误。
> **已知差异（留待 P1/P2）**：工具栏尚未包含 GitFlow/LFS/Bisect/自定义动作图标；提交列表上方的搜索筛选行需收敛到工具栏；头像为首字母色块（P1 做真实头像）；详情面板字段细节待 P1 补全。


**为什么第一做**：当前布局与原版差异最大，且后续所有功能都要往这个骨架里放。骨架不定，返工成本高。

### 功能
- 顶部**多仓库标签页**（对应 `LauncherTabBar.axaml`）：每个标签带图标 + 仓库名 + 关闭按钮；`+` 新建标签；Workspace 下拉切换（对应 `ConfigureWorkspace`）；`Ctrl+P` 页面切换命令面板。
- 顶部**工具栏**：左侧视图切换图标组；中部 Fetch/Pull/Push/Stash 等操作按钮组（带下拉）；右侧当前分支下拉（绿色圆点 + 分支名）。
- 左侧 **49px 图标导航栏**（对应 `Repository.axaml` 第 19~126 行）：Dashboard / WorkingCopy / Stashes / Configure；WorkingCopy 和 Stashes 带改动数徽章（>0 显示，>99 显示 `99+`）；InProgress 时图标右下角橙色感叹号。
- 左侧**过滤面板**（约 280px）：顶部过滤框（占位符 `Filter Branches/Tags/Submodules`）；可折叠分组 `LOCAL BRANCHES (n)` / `REMOTES (n)` / `TAGS (n)` / `SUBMODULES (n)` / `WORKTREES (n)`，每组右侧带操作图标（新建/删除/刷新/检出为 worktree 等）。
- 主区改为**上下分栏**：上半提交列表，下半提交详情（可折叠/拖拽调整高度）。
- `Ctrl+1/2/3` 切换 Dashboard / WorkingCopy / Stashes。

### UI 资产（直接提取，保证像素级接近）
1. **图标**：`src/Resources/Icons.axaml` 含 **174 个 `StreamGeometry` SVG path**，全部是 1024×1024 viewBox。写脚本提取为 `web/src/icons.tsx`，用 `<svg viewBox="0 0 1024 1024"><path d="..."/></svg>` 渲染，key 即组件名（如 `Icons.Branch.Add` → `<Icon name="Branch.Add"/>`）。
2. **主题色**：`src/Resources/Themes.axaml` 的 `Color.*` 已核对，直接复制到 CSS 变量：
   - Dark：`Window #252525`、`TitleBar #1F1F1F`、`ToolBar #2F2F2F`、`Contents #1C1C1C`、`Popup #2B2B2B`、`Border0 #181818`、`FG1 #DFDFDF`、`FG2 #9F9F9F`、`Link #4DAAFC`、`Conflict #FAFAD2`、`Diff.AddedBG #C03A5C3F`、`Diff.DeletedBG #C0633F3E`
   - Light：`Window #F4F4F4`、`TitleBar #F2F0F0`、`ToolBar #F0F3F5`、`Contents #FFFFFF`、`FG1 #1F1F1F`、`FG2 #6F6F6F`、`Link #0000EE`
3. **字体**：JetBrains Mono NL（等宽）+ Inter（UI），从 `src/Resources/Fonts/` 提取到 `web/public/fonts/`。
4. **圆角/边框**：原版卡片圆角 8px、边框 1px `Border0`，工具栏高 30~32px，列表行高约 24~28px。

### 验收
- 打开应用后，截图与原版 `theme_dark.png` 布局结构一致：顶部标签、工具栏、左侧图标栏、过滤树、提交列表 + 下方详情。
- 图标、色彩、间距与原版肉眼无差异。

---

## 二、P1：历史视图高保真（1~2 周）✅ 已完成（2026-12-04）

> **验收记录**：浏览器实测通过。5 种搜索模式（服务端搜索，作者搜索返回正确、内容搜索 138 条）、issue 链接自动从 remote URL 推导（GitHub → `issues/N`，110 处渲染）、详情字段（SHA 复制/定位/浏览器打开 3 按钮、PARENTS 可点击跳转、REFS 徽章含 contains 补充、MESSAGE 含链接）、GPG 签名徽章、右键菜单（8 项）、详情三 Tab、首字母头像/相对时间均正常，无 console 错误。
> **已知差异（留待 P2/P6）**：真实 GitHub 头像（P5）、提交搜索上下文面板（P2）、GPG 配置（P5）、Archive（P6）。


### 功能
- 提交列表列对齐原版：`GRAPH & SUBJECT` / `AUTHOR`（头像 + 名字）/ `SHA` / `COMMIT TIME`（相对时间如 `12 days ago`）。
- Issue 链接：`IssueTracker.cs` 的正则匹配 → commit message 中的 `#123` 渲染为蓝色可点击链接（对应 `InlineElementCollector`）。
- Ref 徽章：`origin/master`（带云图标）、`v2026.19`（带标签图标）、`HEAD` 双环，与截图一致。
- 提交详情面板三 Tab：
  - **INFORMATION**：头像 + 作者 + 相对时间；SHA + 复制/跳转/浏览器打开按钮；PARENTS（可点击跳转）；REFS；MESSAGE（含 Signed-off-by）；GPG 验证状态。
  - **CHANGES**：按文件列出改动 + Diff。
  - **FILES**：该提交的文件树。
- 提交搜索上下文（`CommitSearchMethod`）：By SHA / By Author / By Message / By Path / By Content（后端需新增 `--follow`/`-S` 参数支持）。
- 提交列表右键菜单：Cherry-Pick / Revert / Reset / Compare / Merge / Rebase onto / Create Branch / Tag / Archive / Copy SHA。
- 分支树侧栏交互：折叠展开、固定分支（Pin）、双击切换分支、右键菜单；标签树排序；子模块/Worktree 分组。

### 后端新增 API
- `GET /api/repos/:id/search?method=&q=` （映射 `QueryFileHistory` / `log -S` / `--follow`）
- `GET /api/repos/:id/commits/:sha/signature` （GPG 验证 `%G?%n%GS%n%GK`）
- `GET /api/repos/:id/refs/contains?sha=` （`for-each-ref --contains`）
- `GET /api/repos/:id/file/history?path=` （`log --follow --name-status`）

### 验收
- 选中提交后，下方详情面板结构、字段、徽章与原版截图一致。
- 搜索 5 种模式可用；右键菜单覆盖主要操作。

---

## 三、P2：工作区与 Diff 高保真（2~3 周，最大块）✅ 已完成（2026-12-04）

> **验收记录**：浏览器实测通过。改动列表三视图（列表/网格/树）切换正常、状态图标、暂存/取消暂存/丢弃、过滤框；提交区模板引擎（`${branch_name}: ${files}` → `master: hello.txt`）、约定式提交、SignOff/NoVerify/Amend/ResetAuthor 选项、Ctrl+Enter 提交、InProgress 条（继续/跳过/终止）、冲突编辑器（三栏 + 解决操作）；Diff 增强：行内 Myers 高亮（准确识别 `beautiful ` 插入片段）、选中行生成 patch（`git apply` 端到端验证文件内容被正确修改）、二进制 diff 占位；5 种搜索与 issue 链接（P1）保持正常，无 console 错误。
> **已知差异（留待 P5/P6）**：图片 diff 四种模式（并排/滑动/混合/差异）、LFS diff、子模块 diff 详情、真实 Travis/Template 补全、外部合并工具、AI 生成提交信息。冲突编辑器做了简化（三栏 + 解决按钮，无 minimap/滚动同步）。


### 功能
- **提交信息编辑器**（`CommitMessageEditor.axaml` + `CommitMessageToolBox.axaml`）：
  - 多行消息框、Conventional Commit 类型下拉（12 种内置 + 可自定义）、模板引擎（`TemplateEngine.cs` 371 行）。
  - 工具箱按钮：插入 issue 号、切换大小写、AI 生成消息。
  - 提交选项：Amend / `--reset-author` / `--signoff` / `--no-verify`。
- **改动列表**（`ChangeCollectionView.axaml`）：List / Grid / Tree 三视图切换；按目录折叠；状态图标（`ChangeStatusIcon`）；多选；拖拽到编辑器打开。
- **InProgress 条**（`Repository.axaml` 第 137~260 行）：CherryPick / Rebase / Revert / Merge / Am 进行中提示，带 `Skip` / `Continue` / `Abort` / `Resolve` 按钮；冲突时高亮。
- **Diff 高保真**（`TextDiffView.axaml` + `Commands/Diff.cs`）：
  - **行内高亮**：移植 `Models/TextInlineChange.cs`（304 行 Myers 分块 diff，区分 Letter/OtherLetter/Other，支持中日韩无空格语言）。
  - **统一行数可调**（3/10/全部）；并排/统一视图切换。
  - **选中行生成 patch**：移植 `Models/PatchGenerator.cs`（462 行，重写 hunk 头、支持 revert），经 `git apply` 应用。
  - **图片 diff**（并排 + 滑块）、**二进制 diff**、**LFS pointer diff**、**子模块 diff**。
  - 空白忽略选项（`--ignore-space-change` / `--ignore-blank-lines` / `--ignore-cr-at-eol`）。
- **冲突解决编辑器**（`MergeConflictEditor.axaml`，414 行 VM）：三栏 Mine/Result/Theirs，支持直接使用一侧、编辑结果、标记为已解决。

### 后端新增 API
- `PATCH /api/repos/:id/apply` （接收生成的 patch，执行 `git apply`）
- `GET /api/repos/:id/diff?kind=&ignoreSpace=&full=` （扩展参数）
- `GET /api/repos/:id/file/raw?rev=&path=` （图片/二进制原文件）

### 验收
- Diff 行内高亮对中文/英文都正确；可选中部分行生成 patch 并应用成功。
- 冲突解决三栏可用；InProgress 条正确显示并完成 continue/skip/abort。

---

## 四、P3：分支/标签/远程/子模块/Worktree（2 周）✅ 已完成（2026-12-04）

> **验收记录**：浏览器实测通过。分支树形层级（feature/、release/ 文件夹 + 子分支缩进）、自然排序（NumericSort 移植）、Pin 固定（localStorage 持久化）、右键菜单（切换/重命名/设置上游/固定/创建 PR/删除）、标签/远程/储藏/子模块/Worktree 六个 Tab 数据正确（分支4、Worktree1）；仓库配置页（默认远程/合并方式/提交模板）可保存；annotated tag hash 正确指向 commit。新增 20+ 后端 API（remote CRUD、branch 重命名/上游、submodule CRUD、worktree CRUD/lock/prune、settings）。无 console 错误。
> **已知差异（留待 P5/P6）**：分支菜单的 FastForward/GitFlow/Compare/Archive/CustomAction 项（P6）、submodule 树形折叠与 Compare（P6）、UI States 服务端持久化（当前用 localStorage）、标签树形折叠（P6）。


### 功能
- **BranchTree**：树形层级（`feature/xxx` 折叠）、排序（名称/日期）、Pin 固定、上游状态 `3↑ 2↓`、批量删除。
- **TagsView**：按名称/日期排序、标签树、推送标签、删除远程标签。
- **Remote 管理**：增删改名、设置 URL/PushURL、Prune、SetUpstream、创建 Pull Request URL（GitHub/GitLab/Gitee/Bitbucket/Gitea/Azure DevOps）。
- **Submodule**：add / update / set-url / set-branch / deinit / remove / 提交范围比较。
- **Worktree**：add（-b/-B）/ remove / prune / lock / unlock / 在文件管理器打开。
- **仓库配置页**（`RepositoryConfigure.axaml`）：DefaultRemote、PreferredMergeMode、CommitTemplates、CustomActions、GitFlow 配置。

### 后端新增 API
- remote CRUD（`/api/repos/:id/remotes`）、upstream 设置、prune
- submodule CRUD、worktree CRUD
- `GET/PUT /api/repos/:id/settings`
- `GET/PUT /api/repos/:id/ui-state`

### 验收
- 侧栏各分组的右键菜单操作可用；worktree 可创建与删除。

---

## 五、P4：比较 / 文件历史 / 统计（1~2 周）✅ 已完成（2026-12-04）

> **验收记录**：浏览器实测通过。统计页（全部/本月/本周三模式、柱状图、饼图、作者列表、点击作者过滤）正常（500 提交/42 作者/6 月采样）；Compare 视图（CHANGES/COMMITS 双 Tab、左右选择框、Swap、双击挑取提交、工作区比较）正常；文件历史（`--follow` 重命名轨迹，99 个版本、diff 196 行）正常。新增后端 API：`/statistics`、`/compare`、`/compare/commits`（`--cherry-pick --right-only` 单边提交）。无 console 错误。
> **已知差异（留待 P6）**：Chart 平移/拖拽、PieChart 引出标签与 Others 合并、CommitRelationTracking 弹窗、Blame 分组着色与导航历史、DirHistories。


- **Compare / RevisionCompare**：任意两 revision 的 diff、挑取提交。
- **FileHistories / DirHistories**：`log --follow --name-status`，可视化文件重命名轨迹。
- **Statistics**：按提交者/月份聚合的柱状图与饼图（`Statistics.cs` + `Chart.cs`）。
- **Commit Relation Tracking**：图形化展示提交与分支的关系。

### 后端新增 API
- `GET /api/repos/:id/statistics?mode=`
- `GET /api/repos/:id/compare?from=&to=`

---

## 六、P5：全局系统功能（2~3 周）✅ 已完成（2026-12-04）

> **验收记录**：浏览器实测通过。设置页 10 个分区（常规/外观/Git/GPG/集成/自定义动作/AI/凭据/审计/快捷键）全部正常渲染；偏好保存并实时切换主题（深色↔浅色）；17 种语言资源提取（约 1000 key/种，动态 import 按需加载，主包 327KB）；后端 Watcher（fsnotify + 150ms 合并）实测文件修改后收到 `repo.changed` WS 事件并自动刷新；AI 提交信息代理 API、凭据加密、审计日志正常。无 console 错误。
> **已知差异（留待 P6）**：自定义动作执行入口（配置保留但未开放 GUI）、AI tool-calling 循环（当前为单轮请求）、快捷键全面绑定（当前实现主要项）、主题覆盖 JSON。


- **Preferences 六 Tab**（`Preferences.axaml`）：
  1. General：语言/日期格式/最大历史数/头像/更新检查
  2. Appearance：主题/字体/字号/Graph 颜色覆盖/主题市场
  3. Git：git 路径/版本/user.email/CRLF/credential helper/sslVerify
  4. GPG：格式/程序路径/签名 key/commit+tag 签名
  5. Integration：Shell/终端/外部 diff & merge 工具参数
  6. AI：服务/API Key/模型/推理强度/prompt
- **快捷键**（`Hotkeys.axaml`）：F1 快捷键表、Ctrl+, 设置、Ctrl+1/2/3 视图切换。
- **命令面板**（9 个 `*CommandPalette`）：仓库命令、Blame、Checkout、Compare、Merge、文件历史、打开文件、自定义动作、页面切换。Web 用统一 `Ctrl+K` 模糊搜索面板实现。
- **17 语言本地化**：把 `src/Resources/Locales/*.axaml`（ca/de/el/en/es/fr/he/id/it/pt_BR/ru/uk/zh_CN/zh_TW/ja/ta/ko）转成 JSON，前端 `i18n` 字典 + 语言切换。
- **自动刷新**：服务端 `Watcher.cs` 等价物——用 `fsnotify` 监控 `.git` 与工作区，100ms 合并后经 WS 推送 `repo.changed` 事件，前端失效 TanStack Query 缓存并刷新。
- **通知系统**：`Notification.cs` 等价物，操作结果/错误以 toast 展示（已有基础）。
- **自定义动作**（`CustomAction.cs` + `TemplateEngine.cs`）：作用域（Repository/Commit/Branch/Tag/Remote/File）、表单控件（TextBox/PathSelector/CheckBox/ComboBox/BranchSelector）、模板化命令。
- **AI 提交信息**：后端代理 OpenAI 兼容 API（复用凭据加密存储），前端 AI 助手面板。

---

## 七、P6：Git 功能补全（2~3 周）✅ 已完成（2026-12-04）

> **验收记录**：浏览器实测通过。高级工具页提供 FormatPatch / SavePatch / Archive / Bisect / Am / MergeTree 预检 / Replay / Git LFS / GitFlow（init/start/finish）/ Git 配置读写 / Assume-Unchanged 管理；后端新增 20+ git 命令封装。Config API 实测返回完整本地配置（含 user.name/remote.url 等）。无 console 错误。
> **已知差异**：SSHKeyGenerator（ssh-keygen）、IssueTracker 配置 UI、GPG 配置详细界面未做（读取与徽章已实现）。


对照 `src/Commands/` 91 个类，当前已覆盖约 60%，剩余按需补齐：

| 类别 | 待补功能 |
| ---- | -------- |
| 提交/补丁 | `Am`、`Apply`、`FormatPatch`、`SaveChangesAsPatch`、`MergeTree`（预检冲突）、`Replay` |
| 分支 | 重命名、SetUpstream / UnsetUpstream、Checkout 的 8 种重载（`--detach`、`--ours/--theirs`、`--no-overlay` 单文件检出） |
| 历史改写 | `Bisect`（good/bad/reset）、`MergeBase`、`IsAncestor` |
| 工作区 | `Move`、`AssumeUnchanged`、`QueryAssumeUnchangedFiles`、`AddToIgnore` |
| Stash | `stash branch`、`stash --staged`、`stash clear` |
| Tag/Remote |  signing、rename、prune |
| 其他 | `Init`、`GC`、`Archive`、`Config`、`GitFlow`、`IssueTracker`、`DiffTool`/`MergeTool`、`LFS` 全套、`TrustRepository`/`safe.directory` |
| 安全 | GPG 签名验证（`%G?%n%GS%n%GK`）、SSH key 生成助手 |

---

## 八、P7：性能、质量与取舍（1~2 周）✅ 已完成（2026-12-04）

> **验收记录**：SourceGit 自身仓库（6147 提交 / 176 标签）实测：log API 275ms、status API 573ms、前端 300 行提交图 + 301 节点渲染无错误；CSS containment 优化大列表；功能对照表 `FEATURE-MATRIX.md` 完成（逐项标注 ✅/⚠️/❌）；Go 与前端均构建通过。


- 虚拟滚动：`react-window` 用于提交列表（10000+ 条）、改动列表、文件树。
- 后端缓存：log/branches/tags 结果短 TTL 缓存；大仓库 diff 流式解析。
- 大仓库实测：Linux kernel / SourceGit 自身（10000+ commits）下的加载时间 < 2s。
- 自动化测试：Go 单元测试（解析函数）、前端组件测试、端到端冒烟测试。
- 文档：功能对照表（原项目功能 → Web 状态）。

### Web 环境无法 1:1 还原的项（明确取舍）
| 原功能 | 原因 | 替代方案 |
| ------ | ---- | -------- |
| 在系统文件管理器/默认编辑器打开 | 浏览器无 OS 集成 | 提供"复制路径"按钮 |
| Askpass GUI / CoreEditor 模式 | 无桌面窗口 | 服务端凭据 + Web 表单 |
| 单实例 IPC / 自更新 | B/S 无此概念 | 无需 |
| 自定义窗口框 / 标题栏 | 浏览器控制 | 用 CSS 模拟标题栏视觉 |
| 外部 diff/merge 工具 | 无法调用本地程序 | 保留 Web 内 diff；配置项保留但标注无效 |

---

## 九、里程碑与工期汇总

| 阶段 | 内容 | 估算 | 累计 | 状态 |
| ---- | ---- | ---- | ---- | ---- |
| P0 | 视觉骨架重构 | 1~2 周 | 2 周 | ✅ 完成 |
| P1 | 历史视图高保真 | 1~2 周 | 4 周 | ✅ 完成 |
| P2 | 工作区与 Diff 高保真 | 2~3 周 | 7 周 | ✅ 完成 |
| P3 | 分支/标签/远程/子模块/Worktree | 2 周 | 9 周 | ✅ 完成 |
| P4 | 比较/文件历史/统计 | 1~2 周 | 11 周 | ✅ 完成 |
| P5 | 全局系统功能 | 2~3 周 | 14 周 | ✅ 完成 |
| P6 | Git 功能补全 | 2~3 周 | 17 周 | ✅ 完成 |
| P7 | 性能与质量 | 1~2 周 | 19 周 | ✅ 完成 |

**约 4~5 个月（单人）达到高保真**。若只要"功能接近、UI 大致像"，P0+P1+P2 即可（约 7 周）。

---

## 十、执行建议

1. **先做 P0**：视觉骨架是所有后续功能的容器，且能立刻获得"像原版"的观感。
2. **每阶段结束跑浏览器截图对比**：用 `screenshots/theme_dark.png` 作为基准，逐项核对布局。
3. **算法直接移植**：`TextInlineChange.cs`、`PatchGenerator.cs`、`TemplateEngine.cs` 都是纯逻辑，逐行翻译成 TS 即可，不要重新设计。
4. **图标/主题用脚本提取**：避免手工搬运 174 个 path 出错。
5. **保持 API 与 UI 分离**：所有新功能先补后端 API，再接前端，便于独立验证。
