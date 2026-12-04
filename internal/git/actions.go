package git

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// Init 在指定目录初始化新仓库（对应原项目 Commands/Init）。
func Init(ctx context.Context, path string, bare bool) error {
	args := []string{"init", "-q"}
	if bare {
		args = append(args, "--bare")
	}
	_, _, err := Run(ctx, path, args...)
	return err
}

// GC 立即回收垃圾对象（对应原项目 Commands/GC）。
func GC(ctx context.Context, path string) error {
	_, _, err := Run(ctx, path, "gc", "--prune=now")
	return err
}

// RemoveFiles 从工作区和索引删除文件（对应原项目 Commands/Remove，git rm -f）。
func RemoveFiles(ctx context.Context, path string, files []string, cached bool) error {
	if len(files) == 0 {
		return fmt.Errorf("文件列表为空")
	}
	args := []string{"rm", "-f"}
	if cached {
		args = append(args, "--cached")
	}
	args = append(args, "--")
	for _, f := range files {
		if err := ValidatePath(f); err != nil {
			return err
		}
		args = append(args, f)
	}
	_, _, err := Run(ctx, path, args...)
	return err
}

// MoveFile 重命名/移动文件并暂存（对应原项目 Commands/Move，git mv）。
func MoveFile(ctx context.Context, path, oldPath, newPath string, force bool) error {
	if err := ValidatePath(oldPath); err != nil { return err }
	if err := ValidatePath(newPath); err != nil { return err }
	args := []string{"mv"}
	if force { args = append(args, "-f") }
	args = append(args, oldPath, newPath)
	_, _, err := Run(ctx, path, args...)
	return err
}

// RestoreFromRevision 从指定 revision 恢复文件到工作区（对应原项目 Checkout --no-overlay <rev> -- <file>）。
func RestoreFromRevision(ctx context.Context, path, rev string, files []string) error {
	if !isRevSpec(rev) {
		return fmt.Errorf("非法 revision: %q", rev)
	}
	if len(files) == 0 {
		return fmt.Errorf("文件列表为空")
	}
	args := []string{"restore", "--source", rev, "--worktree", "--"}
	for _, f := range files {
		if err := ValidatePath(f); err != nil { return err }
		args = append(args, f)
	}
	_, _, err := Run(ctx, path, args...)
	return err
}

// MergeBase 求两提交的最近公共祖先（对应原项目 Commands/MergeBase）。
func MergeBase(ctx context.Context, path, rev1, rev2 string) (string, error) {
	if !isRevSpec(rev1) || !isRevSpec(rev2) {
		return "", fmt.Errorf("非法 revision")
	}
	out, _, err := Run(ctx, path, "merge-base", rev1, rev2)
	return strings.TrimSpace(out), err
}

// IsAncestor 判断 rev1 是否为 rev2 的祖先（对应原项目 Commands/IsAncestor）。
func IsAncestor(ctx context.Context, path, rev1, rev2 string) (bool, error) {
	if !isRevSpec(rev1) || !isRevSpec(rev2) {
		return false, fmt.Errorf("非法 revision")
	}
	_, _, err := Run(ctx, path, "merge-base", "--is-ancestor", rev1, rev2)
	if err != nil {
		// git merge-base --is-ancestor 退出码 1 表示不是祖先，非错误
		if strings.Contains(err.Error(), "exit status 1") {
			return false, nil
		}
		return false, err
	}
	return true, nil
}

// DoesBranchExistOnRemote 判断远程分支是否存在（对应原项目 Commands/DoesBranchExistOnRemote）。
func DoesBranchExistOnRemote(ctx context.Context, path, remote, branch string) (bool, error) {
	if err := ValidateName(remote); err != nil { return false, err }
	if err := ValidateName(branch); err != nil { return false, err }
	out, _, err := Run(ctx, path, "ls-remote", "--exit-code", remote, "refs/heads/"+branch)
	if err != nil {
		// 退出码 2 表示无匹配
		if strings.Contains(err.Error(), "exit status 2") {
			return false, nil
		}
		return false, err
	}
	return strings.TrimSpace(out) != "", nil
}

// QueryAuthors 收集去重作者列表（对应原项目 Commands/QueryAuthors）。
func QueryAuthors(ctx context.Context, path string) ([]string, error) {
	out, _, err := Run(ctx, path, "log", "-100000", "--all", "--format=%aN\x1f%aE")
	if err != nil { return nil, err }
	seen := map[string]bool{}
	result := []string{}
	for _, line := range SplitLines(out) {
		line = strings.TrimSpace(line)
		if line == "" || seen[line] { continue }
		seen[line] = true
		result = append(result, line)
	}
	return result, nil
}

// FileChangeForAI 返回某文件相对暂存区的 minimal diff（对应原项目 GetFileChangeForAI）。
func FileChangeForAI(ctx context.Context, repoPath, file, originalFile string) (string, error) {
	if err := ValidatePath(file); err != nil { return "", err }
	args := []string{"diff", "--no-color", "--no-ext-diff", "--diff-algorithm=minimal", "--cached"}
	args = append(args, "--")
	if originalFile != "" && originalFile != file {
		if err := ValidatePath(originalFile); err != nil { return "", err }
		args = append(args, originalFile)
	}
	args = append(args, file)
	out, _, err := Run(ctx, repoPath, args...)
	return out, err
}

// AddToGitignore 把若干 pattern 追加到 .gitignore（对应原项目 AddToIgnore）。
// localOnly=true 时写入 .git/info/exclude，不污染共享的 .gitignore。
func AddToGitignore(ctx context.Context, repoPath string, patterns []string, localOnly bool) error {
	if len(patterns) == 0 { return fmt.Errorf("忽略规则为空") }
	target := filepath.Join(repoPath, ".gitignore")
	if localOnly {
		gitDir, _, err := Run(ctx, repoPath, "rev-parse", "--git-dir")
		if err != nil { return err }
		target = filepath.Join(repoPath, strings.TrimSpace(gitDir), "info", "exclude")
	}
	existing := ""
	if data, err := os.ReadFile(target); err == nil { existing = string(data) }
	lines := strings.Split(existing, "\n")
	have := map[string]bool{}
	for _, l := range lines { have[strings.TrimSpace(l)] = true }
	var add []string
	for _, p := range patterns {
		p = strings.TrimSpace(p)
		if p == "" || strings.ContainsAny(p, "\r\n") { continue }
		if !have[p] { add = append(add, p); have[p] = true }
	}
	if len(add) == 0 { return nil }
	if existing != "" && !strings.HasSuffix(existing, "\n") { add = append([]string{""}, add...) }
	f, err := os.OpenFile(target, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	if err != nil { return err }
	defer f.Close()
	if _, err := f.WriteString(strings.Join(add, "\n") + "\n"); err != nil { return err }
	return nil
}
