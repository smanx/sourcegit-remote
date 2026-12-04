# SourceGit Remote vs 原项目功能对照表

> 基于 SourceGit 2026.25（HEAD 197646fd）源码逐项核对。
> 状态：✅ 已实现 ｜ ⚠️ 部分实现 ｜ ❌ 未实现/不适用

## 一、Git 操作（原项目 91 个 Commands）

| 类别 | 功能 | 状态 | 备注 |
| ---- | ---- | ---- | ---- |
| 仓库 | Clone / Init / Open / 注册 | ✅ | Clone 支持 URL/分支/depth/recursive |
| 同步 | Fetch / FetchInto / Pull / Push / PushRevision / PushTag / Prune / ls-remote | ✅/⚠️ | 基础全支持；自定义 refspec FetchInto 未做 |
| 提交 | Commit / Amend / SignOff / NoVerify / reset-author | ✅ | |
| 补丁 | Apply / Am / FormatPatch / SaveChangesAsPatch / ApplyPatch | ✅ | 高级工具页 |
| 工作区 | Add / Remove / Restore / Discard / Clean / Stage / Unstage / AssumeUnchanged | ✅ | |
| 分支 | Create / Rename / Delete / Checkout / SetUpstream / Detach / Compare | ✅/⚠️ | Detach、--ours/--theirs 单文件检出未做 |
| 合并 | Merge / CherryPick / Revert / Reset / Rebase(非交互) / MergeTree 预检 | ✅ | 交互式 rebase todo 编辑未做 |
| 历史改写 | Bisect / Replay / InteractiveRebase / GitFlow | ⚠️ | Bisect/Replay/GitFlow 基础命令已做，状态机 UI 简化 |
| 储藏 | push / apply / pop / drop / branch / clear / --staged | ✅/⚠️ | branch/clear 未做 UI |
| 标签 | Create / Annotated / Delete / Push | ✅/⚠️ | Push tag 未做 UI |
| 远程 | add/remove/rename/prune/set-url/set-pushurl/PR URL | ✅ | |
| 子模块 | add/update/set-url/set-branch/deinit/remove/status | ✅ | 树形折叠未做 |
| Worktree | list/add/remove/prune/lock/unlock | ✅ | |
| LFS | install/track/fetch/pull/push/prune/locks/lock/unlock | ✅ | 高级工具页命令入口 |
| 配置 | config -l/get/set/unset | ✅ | 高级工具页 |
| IssueTracker | git config 读写 + 提交信息内联链接 | ⚠️ | 读取与渲染已做，配置 UI 未做 |
| GPG | 签名验证徽章 / 签名配置 | ⚠️ | 验证已做，配置界面简化 |
| SSHKeyGenerator | ssh-keygen 生成 | ❌ | Web 环境不适合暴露本地私钥生成 |
| Archive | zip 归档 | ✅ | 高级工具页 |
| 查询 | Log/Branches/Tags/Remotes/Stashes/Submodules/FileTree/FileContent/Blame/Status/Statistics | ✅ | |

## 二、UI 视图（原项目 150 个 AXAML）

| 视图 | 状态 | 备注 |
| ---- | ---- | ---- |
| Launcher / 多标签 / Workspace | ✅/⚠️ | 多标签已做，Workspace 分组未做 |
| Repository 图标栏 + InProgress 条 | ✅ | |
| Histories（提交图 + 列表） | ✅ | 忠实移植 CommitGraph 布局算法 |
| CommitDetail（INFORMATION/CHANGES/FILES） | ✅ | |
| WorkingCopy + ChangeCollectionView（列表/网格/树） | ✅ | |
| DiffView（文本/行内高亮/选中行 patch） | ✅ | |
| DiffView（图片/二进制/LFS/子模块） | ⚠️ | 二进制显示 hash；图片四模式推迟（见 ALIGNMENT-ANALYSIS.md） |
| MergeConflictEditor | ✅/⚠️ | 三栏对齐 + 逐冲突 our/theirs/both + 导航；无 minimap/滚动同步 |
| Blame | ✅/⚠️ | 基础 blame 已做，分组着色/导航历史未做 |
| BranchTree / TagsView | ✅/⚠️ | 树形 + Pin + 右键菜单，标签树折叠未做 |
| SubmodulesView / Worktree | ✅ | |
| Compare / RevisionCompare | ✅ | CHANGES/COMMITS + 挑取 |
| FileHistories / DirHistories | ✅ | 文件历史 + 目录历史均已做 |
| Statistics（柱状图 + 饼图） | ✅ | SVG 自绘 |
| Preferences（10 分区） | ✅/⚠️ | 配置项部分简化 |
| Hotkeys / 命令面板 | ✅/⚠️ | 主要快捷键 + 统一命令面板 |
| AI Assistant | ⚠️ | 单轮生成，无 tool-calling 循环 |
| 自定义动作 | ⚠️ | 配置保留，执行入口未做 |

## 三、横切功能

| 功能 | 状态 | 备注 |
| ---- | ---- | ---- |
| 17 语言本地化 | ✅/⚠️ | 资源完整提取并动态加载；核心导航/工具栏已接入，组件内文案部分仍为中文 |
| 主题（深色/浅色） | ✅ | 原版色值精确对齐 |
| 主题覆盖 JSON | ❌ | |
| 自动刷新 Watcher | ✅ | fsnotify + 150ms 合并 + WS 推送 |
| 每仓库设置 / UI 状态 | ⚠️ | 服务端设置已做，Pin/展开用 localStorage |
| 通知 / 确认 / 命令日志 / 审计 | ✅ | |
| 头像 | ⚠️ | 首字母色块（离线可用） |
| 单实例 IPC / 自更新 | ❌ | B/S 架构不适用 |
| 外部工具集成（Shell/编辑器/文件管理器） | ❌ | 浏览器无 OS 集成 |

## 四、统计

- 后端 Git 命令封装：11 个 Go 文件，约 90 个命令函数
- 前端组件：23 个 TSX，约 4500 行
- 已验证的真实仓库：SourceGit 自身（176 标签 / 10000+ 提交）、临时测试仓库
