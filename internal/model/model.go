// Package model 定义前后端共享的数据结构。
package model

// Repo 表示一个已注册的 Git 仓库。
type Repo struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Path     string `json:"path"`
	AbsPath  string `json:"absPath"`
	Branch   string `json:"branch,omitempty"`
	IsBare   bool   `json:"isBare,omitempty"`
	HasError bool   `json:"hasError,omitempty"`
	Error    string `json:"error,omitempty"`
}

// Signature 提交作者/提交者。
type Signature struct {
	Name  string `json:"name"`
	Email string `json:"email"`
	Time  string `json:"time"` // RFC3339
}

// Ref 引用（分支/标签/远程/HEAD）。
type Ref struct {
	Name     string `json:"name"`
	Hash     string `json:"hash"`
	Type     string `json:"type"` // head | branch | remote | tag | stash
	IsHead   bool   `json:"isHead,omitempty"`
	Upstream string `json:"upstream,omitempty"`
}

// Commit 提交记录。
type Commit struct {
	SHA        string      `json:"sha"`
	Parents    []string    `json:"parents"`
	Tree       string      `json:"tree,omitempty"`
	Author     Signature   `json:"author"`
	Committer  Signature   `json:"committer"`
	Subject    string      `json:"subject"`
	Body       string      `json:"body,omitempty"`
	Refs       []Ref       `json:"refs,omitempty"`
	Additions  int         `json:"additions,omitempty"`
	Deletions  int         `json:"deletions,omitempty"`
	HasSignature bool      `json:"hasSignature,omitempty"`
}

// Branch 分支。
type Branch struct {
	Name     string `json:"name"`
	Hash     string `json:"hash"`
	IsHead   bool   `json:"isHead"`
	Upstream string `json:"upstream,omitempty"`
	Ahead    int    `json:"ahead,omitempty"`
	Behind   int    `json:"behind,omitempty"`
}

// Tag 标签。
type Tag struct {
	Name       string    `json:"name"`
	Hash       string    `json:"hash"`
	Message    string    `json:"message,omitempty"`
	IsAnnotated bool     `json:"isAnnotated,omitempty"`
	Tagger     Signature `json:"tagger,omitempty"`
}

// Remote 远程仓库。
type Remote struct {
	Name    string `json:"name"`
	URL     string `json:"url"`
	PushURL string `json:"pushURL,omitempty"`
}

// Submodule 子模块。
type Submodule struct {
	Name   string `json:"name"`
	Path   string `json:"path"`
	URL    string `json:"url"`
	Hash   string `json:"hash,omitempty"`
	Status string `json:"status,omitempty"`
}

// StatusEntry 工作区状态条目。
type StatusEntry struct {
	Path       string `json:"path"`
	OldPath    string `json:"oldPath,omitempty"`
	Index      string `json:"index"`    // ?:untracked M:modified A:added D:deleted R:renamed C:copied U:conflict
	Worktree   string `json:"worktree"` // 同上
	IsSubmodule bool  `json:"isSubmodule,omitempty"`
}

// Status 工作区整体状态。
type Status struct {
	Branch     string        `json:"branch"`
	Upstream   string        `json:"upstream,omitempty"`
	Ahead      int           `json:"ahead,omitempty"`
	Behind     int           `json:"behind,omitempty"`
	Entries    []StatusEntry `json:"entries"`
	StashCount int           `json:"stashCount,omitempty"`
	Conflicts  []string      `json:"conflicts,omitempty"`
	Rebase     *RebaseState  `json:"rebase,omitempty"`
}

// RebaseState 变基/合并中间态。
type RebaseState struct {
	Type      string `json:"type"` // rebase | merge | cherry-pick | revert
	Head      string `json:"head,omitempty"`
	Onto      string `json:"onto,omitempty"`
	StoppedAt string `json:"stoppedAt,omitempty"`
}

// DiffLine diff 中的一行。
type DiffLine struct {
	OldLine int    `json:"oldLine,omitempty"`
	NewLine int    `json:"newLine,omitempty"`
	Kind    string `json:"kind"` // context | add | del | meta
	Content string `json:"content"`
}

// DiffHunk diff 的一个 hunk。
type DiffHunk struct {
	Header string     `json:"header"`
	Lines  []DiffLine `json:"lines"`
}

// DiffFile 一个文件的 diff。
type DiffFile struct {
	Path       string     `json:"path"`
	OldPath    string     `json:"oldPath,omitempty"`
	Status     string     `json:"status"`
	IsBinary   bool       `json:"isBinary,omitempty"`
	OldHash    string     `json:"oldHash,omitempty"`
	NewHash    string     `json:"newHash,omitempty"`
	OldMode    string     `json:"oldMode,omitempty"`
	NewMode    string     `json:"newMode,omitempty"`
	Additions  int        `json:"additions,omitempty"`
	Deletions  int        `json:"deletions,omitempty"`
	Hunks      []DiffHunk `json:"hunks,omitempty"`
	Content    string     `json:"content,omitempty"` // 新建/删除文件的全文
}

// DiffResult 一次 diff 请求的结果。
type DiffResult struct {
	Files     []DiffFile `json:"files"`
	Truncated bool       `json:"truncated,omitempty"`
}

// BlameLine blame 结果的一行。
type BlameLine struct {
	Line    int    `json:"line"`
	SHA     string `json:"sha"`
	Author  string `json:"author"`
	Email   string `json:"email,omitempty"`
	Time    string `json:"time,omitempty"`
	Summary string `json:"summary,omitempty"`
	Content string `json:"content"`
	Boundary bool  `json:"boundary,omitempty"`
}

// TreeEntry 文件树条目。
type TreeEntry struct {
	Path   string `json:"path"`
	Name   string `json:"name"`
	Type   string `json:"type"` // tree | blob | submodule
	Mode   string `json:"mode"`
	Size   int64  `json:"size,omitempty"`
	Hash   string `json:"hash"`
}

// Stash 储藏条目。
type Stash struct {
	Index   int    `json:"index"`
	SHA     string `json:"sha"`
	Message string `json:"message"`
	Time    string `json:"time,omitempty"`
	Files   int    `json:"files,omitempty"`
}

// CommitStat 提交的文件统计。
type CommitStat struct {
	Path      string `json:"path"`
	Additions int    `json:"additions"`
	Deletions int    `json:"deletions"`
	Status    string `json:"status"`
}

// Progress 长任务进度事件。
type Progress struct {
	ID      string `json:"id"`
	Type    string `json:"type"` // command | progress | result | error
	RepoID  string `json:"repoId,omitempty"`
	Message string `json:"message,omitempty"`
	Percent int    `json:"percent,omitempty"`
	Done    bool   `json:"done,omitempty"`
	Failed  bool   `json:"failed,omitempty"`
}

// APIError 统一错误响应。
type APIError struct {
	Error   string `json:"error"`
	Details string `json:"details,omitempty"`
}

// CommitSignInfo GPG/SSH 签名验证结果。
type CommitSignInfo struct {
	VerifyResult string `json:"verifyResult"` // G | U | X | Y | R | B | E | N
	Signer       string `json:"signer,omitempty"`
	Key          string `json:"key,omitempty"`
}

// FileVersion 文件版本历史条目。
type FileVersion struct {
	SHA       string      `json:"sha"`
	HasParent bool        `json:"hasParent"`
	Author    Signature   `json:"author"`
	Subject   string      `json:"subject"`
	Status    string      `json:"status,omitempty"`
	Path      string      `json:"path,omitempty"`
}

// IssueTracker issue 链接规则（来自 git config issuetracker.*）。
type IssueTracker struct {
	Name        string `json:"name"`
	RegexString string `json:"regex"`
	URLTemplate string `json:"url"`
}

// Credential 凭据类型。
type Credential struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Type     string `json:"type"` // ssh | https
	Username string `json:"username,omitempty"`
	Content  string `json:"content,omitempty"` // 私钥或 token（加密存储，返回时脱敏）
	HasValue bool   `json:"hasValue,omitempty"`
}
