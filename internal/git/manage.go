package git

import (
	"context"
	"fmt"
	"strings"
)

// ---------- Remote ----------

func RemoteAdd(ctx context.Context, path, name, url string) error {
	if err := ValidateName(name); err != nil {
		return err
	}
	if strings.TrimSpace(url) == "" {
		return fmt.Errorf("URL 不能为空")
	}
	_, _, err := Run(ctx, path, "remote", "add", name, url)
	return err
}

func RemoteRemove(ctx context.Context, path, name string) error {
	if err := ValidateName(name); err != nil {
		return err
	}
	_, _, err := Run(ctx, path, "remote", "remove", name)
	return err
}

func RemoteRename(ctx context.Context, path, oldName, newName string) error {
	if err := ValidateName(oldName); err != nil { return err }
	if err := ValidateName(newName); err != nil { return err }
	_, _, err := Run(ctx, path, "remote", "rename", oldName, newName)
	return err
}

func RemotePrune(ctx context.Context, path, name string) error {
	if err := ValidateName(name); err != nil { return err }
	_, _, err := Run(ctx, path, "remote", "prune", name)
	return err
}

func RemoteSetURL(ctx context.Context, path, name, url string, push, delete bool) error {
	if err := ValidateName(name); err != nil { return err }
	args := []string{"remote", "set-url"}
	if delete { args = append(args, "--delete") }
	if push { args = append(args, "--push") }
	args = append(args, name, url)
	_, _, err := Run(ctx, path, args...)
	return err
}

// ---------- Branch ----------

func BranchRename(ctx context.Context, path, oldName, newName string) error {
	if err := ValidateName(oldName); err != nil { return err }
	if err := ValidateName(newName); err != nil { return err }
	_, _, err := Run(ctx, path, "branch", "-M", oldName, newName)
	return err
}

func BranchSetUpstream(ctx context.Context, path, name, upstream string) error {
	if err := ValidateName(name); err != nil { return err }
	if upstream == "" {
		_, _, err := Run(ctx, path, "branch", name, "--unset-upstream")
		return err
	}
	if !strings.Contains(upstream, "/") {
		if err := ValidateName(upstream); err != nil { return err }
	}
	_, _, err := Run(ctx, path, "branch", name, "-u", upstream)
	return err
}

// ---------- Submodule ----------

func SubmoduleAdd(ctx context.Context, path, url, location, branch string) error {
	if strings.TrimSpace(url) == "" || strings.TrimSpace(location) == "" {
		return fmt.Errorf("URL 和路径不能为空")
	}
	args := []string{"submodule", "add"}
	if branch != "" {
		if err := ValidateName(branch); err != nil { return err }
		args = append(args, "-b", branch)
	}
	args = append(args, url, location)
	_, _, err := Run(ctx, path, args...)
	return err
}

func SubmoduleSetURL(ctx context.Context, path, name, url string) error {
	if err := ValidateName(name); err != nil { return err }
	_, _, err := Run(ctx, path, "config", "submodule."+name+".url", url)
	return err
}

func SubmoduleSetBranch(ctx context.Context, path, name, branch string) error {
	if err := ValidateName(name); err != nil { return err }
	if err := ValidateName(branch); err != nil { return err }
	_, _, err := Run(ctx, path, "config", "submodule."+name+".branch", branch)
	return err
}

func SubmoduleDeinit(ctx context.Context, path, name string, force bool) error {
	if err := ValidateName(name); err != nil { return err }
	args := []string{"submodule", "deinit"}
	if force { args = append(args, "-f") }
	args = append(args, name)
	_, _, err := Run(ctx, path, args...)
	return err
}

func SubmoduleRemove(ctx context.Context, path, name string) error {
	if err := ValidateName(name); err != nil { return err }
	if _, _, err := Run(ctx, path, "submodule", "deinit", "-f", name); err != nil {
		return err
	}
	if _, _, err := Run(ctx, path, "rm", "-f", name); err != nil {
		return err
	}
	return nil
}

// ---------- Worktree ----------

type WorktreeInfo struct {
	Path      string `json:"path"`
	Head      string `json:"head"`
	Branch    string `json:"branch"`
	Bare      bool   `json:"bare"`
	Detached  bool   `json:"detached"`
	Locked    bool   `json:"locked"`
}

func Worktrees(ctx context.Context, path string) ([]WorktreeInfo, error) {
	out, _, err := Run(ctx, path, "worktree", "list", "--porcelain")
	if err != nil {
		return nil, err
	}
	result := make([]WorktreeInfo, 0)
	var cur *WorktreeInfo
	for _, line := range SplitLines(out) {
		switch {
		case strings.HasPrefix(line, "worktree "):
			if cur != nil { result = append(result, *cur) }
			cur = &WorktreeInfo{Path: strings.TrimSpace(strings.TrimPrefix(line, "worktree "))}
		case cur == nil:
			continue
		case line == "bare":
			cur.Bare = true
		case strings.HasPrefix(line, "HEAD "):
			cur.Head = strings.TrimSpace(strings.TrimPrefix(line, "HEAD "))
		case strings.HasPrefix(line, "branch "):
			cur.Branch = strings.TrimPrefix(strings.TrimPrefix(line, "branch "), "refs/heads/")
		case line == "detached":
			cur.Detached = true
		case strings.HasPrefix(line, "locked"):
			cur.Locked = true
		}
	}
	if cur != nil { result = append(result, *cur) }
	return result, nil
}

func WorktreeAdd(ctx context.Context, path, target, branch string, force bool) error {
	if strings.TrimSpace(target) == "" { return fmt.Errorf("目标路径不能为空") }
	args := []string{"worktree", "add"}
	if branch != "" {
		if err := ValidateName(branch); err != nil { return err }
		if force { args = append(args, "-B", branch) } else { args = append(args, "-b", branch) }
	}
	args = append(args, target)
	_, _, err := Run(ctx, path, args...)
	return err
}

func WorktreeRemove(ctx context.Context, path, target string, force bool) error {
	if target == "" { return fmt.Errorf("路径不能为空") }
	args := []string{"worktree", "remove"}
	if force { args = append(args, "-f") }
	args = append(args, target)
	_, _, err := Run(ctx, path, args...)
	return err
}

func WorktreePrune(ctx context.Context, path string) error {
	_, _, err := Run(ctx, path, "worktree", "prune", "-v")
	return err
}

func WorktreeLock(ctx context.Context, path, target string, lock bool) error {
	if target == "" { return fmt.Errorf("路径不能为空") }
	action := "unlock"
	if lock { action = "lock" }
	_, _, err := Run(ctx, path, "worktree", action, target)
	return err
}

// RemoteVisitURL 根据 remote URL 推导网页访问地址（对应 Remote.TryGetVisitURL）。
func RemoteVisitURL(url string) string {
	u := strings.TrimSpace(url)
	u = strings.TrimSuffix(u, ".git")
	if strings.HasPrefix(u, "git@") {
		u = strings.Replace(u, ":", "/", 1)
		u = "https://" + strings.TrimPrefix(u, "git@")
	}
	if strings.HasPrefix(u, "http://") || strings.HasPrefix(u, "https://") {
		return u
	}
	return ""
}

// PullRequestURL 生成创建 Pull Request 的 URL（对应 Remote.TryGetCreatePullRequestURL）。
func PullRequestURL(url, branch string) string {
	base := RemoteVisitURL(url)
	if base == "" { return "" }
	enc := urlQueryEscape(branch)
	switch {
	case strings.Contains(base, "github.com"):
		return base + "/compare/" + enc + "?expand=1"
	case strings.Contains(base, "gitlab"):
		return base + "/-/merge_requests/new?merge_request%5Bsource_branch%5D=" + enc
	case strings.Contains(base, "gitee.com"):
		return base + "/pulls/new?source=" + enc
	case strings.Contains(base, "bitbucket.org"):
		return base + "/pull-requests/new?source=" + enc
	case strings.Contains(base, "gitea.org"):
		return base + "/compare/" + enc
	case strings.Contains(base, "azure.com") || strings.Contains(base, "visualstudio.com"):
		return base + "/pullrequestcreate?sourceRef=" + enc
	default:
		return base
	}
}

func urlQueryEscape(s string) string {
	var b strings.Builder
	for _, r := range s {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '-' || r == '_' || r == '.' || r == '~' {
			b.WriteRune(r)
		} else if r == ' ' {
			b.WriteByte('+')
		} else {
			fmt.Fprintf(&b, "%%%02X", r)
		}
	}
	return b.String()
}

// RepoSettings 仓库设置，保存在 .git/sourcegit.settings（Web 版用 JSON 文件）。
type RepoSettings struct {
	DefaultRemote     string   `json:"defaultRemote"`
	PreferredMergeMode string  `json:"preferredMergeMode"`
	CommitTemplates   []string `json:"commitTemplates"`
	CustomActions     []any    `json:"customActions"`
}
