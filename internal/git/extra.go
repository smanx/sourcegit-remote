package git

import (
	"context"
	"fmt"
	"os"
	"strings"
)

// ---------- Apply / Am / FormatPatch ----------

// ApplyFile 应用 patch 文件（对应 Commands/Apply.cs）。
func ApplyFile(ctx context.Context, path, patchFile, whitespaceMode string, ignoreWhitespace bool, extra string) error {
	args := []string{"apply"}
	if ignoreWhitespace {
		args = append(args, "--ignore-whitespace")
	} else if whitespaceMode != "" {
		args = append(args, "--whitespace="+whitespaceMode)
	}
	if extra != "" {
		args = append(args, extra)
	}
	args = append(args, patchFile)
	_, _, err := Run(ctx, path, args...)
	return err
}

// Am 应用邮箱补丁系列（对应 Commands/Am.cs）。
func Am(ctx context.Context, path, patchFile, whitespaceMode, extra string, continueOp, skip, abort bool) error {
	args := []string{"am"}
	if continueOp {
		args = append(args, "--continue")
	} else if skip {
		args = append(args, "--skip")
	} else if abort {
		args = append(args, "--abort")
	} else {
		if whitespaceMode != "" {
			args = append(args, "--whitespace="+whitespaceMode)
		}
		if extra != "" {
			args = append(args, extra)
		}
		args = append(args, patchFile)
	}
	_, _, err := Run(ctx, path, args...)
	return err
}

// FormatPatch 导出提交为 patch 文件（对应 Commands/FormatPatch.cs）。
func FormatPatch(ctx context.Context, path, sha, outputDir string) error {
	if err := ValidateName(sha); err != nil && !isRevSpec(sha) {
		return err
	}
	args := []string{"format-patch", "-1", "--output-directory", outputDir, sha}
	_, _, err := Run(ctx, path, args...)
	return err
}

// SaveChangesAsPatch 将工作区改动保存为 patch（对应 Commands/SaveChangesAsPatch.cs）。
func SaveChangesAsPatch(ctx context.Context, path, outputFile string, staged bool, paths []string) error {
	args := []string{"diff", "--no-color", "--no-ext-diff", "--full-index", "--patch", "--binary"}
	if staged {
		args = append(args, "--cached")
	}
	args = append(args, "--output", outputFile)
	if len(paths) > 0 {
		args = append(args, "--")
		args = append(args, paths...)
	}
	_, _, err := Run(ctx, path, args...)
	return err
}

// SaveStashPatch 将储藏保存为 patch 文件（git stash show -p）。
func SaveStashPatch(ctx context.Context, path string, index int, outputFile string) error {
	out, _, err := Run(ctx, path, "stash", "show", "-p", fmt.Sprintf("stash@{%d}", index))
	if err != nil { return err }
	return os.WriteFile(outputFile, []byte(out), 0o644)
}

// ---------- Archive ----------

func Archive(ctx context.Context, path, rev, output, format string) error {
	if !isRevSpec(rev) {
		if err := ValidateName(rev); err != nil { return err }
	}
	if format == "" { format = "zip" }
	args := []string{"archive", "--format="+format, "--output="+output, rev}
	_, _, err := Run(ctx, path, args...)
	return err
}

// ---------- Bisect ----------

func Bisect(ctx context.Context, path, action string) (string, error) {
	switch action {
	case "start", "bad", "good", "reset", "skip", "view", "log":
	default:
		return "", fmt.Errorf("未知 bisect 操作: %s", action)
	}
	out, _, err := Run(ctx, path, "bisect", action)
	return out, err
}

// ---------- Config ----------

func ConfigGet(ctx context.Context, path, key string) (string, error) {
	out, _, err := Run(ctx, path, "config", "--get", key)
	return strings.TrimSpace(out), err
}

func ConfigSet(ctx context.Context, path, key, value string, global bool) error {
	args := []string{"config"}
	if global { args = append(args, "--global") } else { args = append(args, "--local") }
	if value == "" {
		args = append(args, "--unset", key)
	} else {
		args = append(args, key, value)
	}
	_, _, err := Run(ctx, path, args...)
	return err
}

// ConfigList 返回所有 git config 键值（对应 Commands/Config.cs）。
func ConfigList(ctx context.Context, path string) (map[string]string, error) {
	out, _, err := Run(ctx, path, "config", "-l")
	if err != nil { return nil, err }
	return parseConfig(out), nil
}

// GlobalConfigList 返回全局 git config（--global），用于设置页读取 user.name/user.email 等。
// 没有 ~/.gitconfig 时 git 会报错，此时视为空配置（而非错误）。
func GlobalConfigList(ctx context.Context) (map[string]string, error) {
	out, stderr, err := Run(ctx, "", "config", "--global", "-l")
	if err != nil {
		if strings.Contains(stderr, "unable to read config file") || strings.Contains(stderr, "No such file") {
			return map[string]string{}, nil
		}
		return nil, err
	}
	return parseConfig(out), nil
}

func parseConfig(out string) map[string]string {
	result := map[string]string{}
	for _, line := range SplitLines(out) {
		parts := strings.SplitN(line, "=", 2)
		if len(parts) == 2 { result[parts[0]] = parts[1] }
	}
	return result
}

// ---------- Assume Unchanged ----------

func AssumeUnchanged(ctx context.Context, path, file string, assume bool) error {
	if err := ValidatePath(file); err != nil { return err }
	flag := "--no-assume-unchanged"
	if assume { flag = "--assume-unchanged" }
	_, _, err := Run(ctx, path, "update-index", flag, "--", file)
	return err
}

func AssumeUnchangedFiles(ctx context.Context, path string) ([]string, error) {
	out, _, err := Run(ctx, path, "ls-files", "-v")
	if err != nil { return nil, err }
	files := []string{}
	for _, line := range SplitLines(out) {
		if strings.HasPrefix(line, "h ") {
			files = append(files, strings.TrimSpace(line[2:]))
		}
	}
	return files, nil
}

// ---------- LFS ----------

func LFS(ctx context.Context, path, action string, extra ...string) (string, error) {
	args := append([]string{"lfs", action}, extra...)
	out, _, err := Run(ctx, path, args...)
	return out, err
}

// ---------- MergeTree 预检 ----------

// MergeTreeCheck 预检合并是否冲突（对应 Commands/MergeTree.cs）。
func MergeTreeCheck(ctx context.Context, path, ours, theirs string) (int, string, error) {
	out, stderr, err := RunBytes(ctx, path, "merge-tree", "--write-tree", "--name-only", "-z", ours, theirs)
	if err != nil {
		return 1, string(stderr), nil // 冲突时退出码非 0
	}
	return 0, string(out), nil
}

// ---------- 补充操作 ----------

// FetchInto 拉取指定远程分支到本地分支（自定义 refspec）。
func FetchInto(ctx context.Context, path, remote, remoteBranch, localBranch string) error {
	if err := ValidateName(remote); err != nil { return err }
	if err := ValidateName(localBranch); err != nil { return err }
	refspec := remoteBranch + ":" + localBranch
	_, _, err := Run(ctx, path, "fetch", remote, refspec)
	return err
}

// CheckoutDetach 以 detached HEAD 检出某个提交。
func CheckoutDetach(ctx context.Context, path, sha string, force bool) error {
	if !isRevSpec(sha) {
		if err := ValidateName(sha); err != nil { return err }
	}
	args := []string{"checkout", "--detach", "--no-guess"}
	if force { args = append(args, "--force") }
	args = append(args, sha)
	_, _, err := Run(ctx, path, args...)
	return err
}

// CheckoutSide 用 ours/theirs 解决冲突文件。
func CheckoutSide(ctx context.Context, path string, files []string, ours bool) error {
	side := "--theirs"
	if ours { side = "--ours" }
	args := []string{"checkout", side, "--"}
	for _, f := range files {
		if err := ValidatePath(f); err != nil { return err }
		args = append(args, f)
	}
	_, _, err := Run(ctx, path, args...)
	return err
}

// StashBranch 从储藏创建分支。
func StashBranch(ctx context.Context, path, name string, index int) error {
	if err := ValidateName(name); err != nil { return err }
	_, _, err := Run(ctx, path, "stash", "branch", name, fmt.Sprintf("stash@{%d}", index))
	return err
}

// StashClear 清空所有储藏。
func StashClear(ctx context.Context, path string) error {
	_, _, err := Run(ctx, path, "stash", "clear")
	return err
}

// PushTags 推送所有标签。
func PushTags(ctx context.Context, path, remote string, onLine func(string)) error {
	if err := ValidateName(remote); err != nil { return err }
	_, err := RunProgress(ctx, path, onLine, "push", remote, "--tags")
	return err
}

// DeleteRemoteBranch 删除远程分支。
func DeleteRemoteBranch(ctx context.Context, path, remote, branch string, onLine func(string)) error {
	if err := ValidateName(remote); err != nil { return err }
	if err := ValidateName(strings.TrimPrefix(branch, "refs/heads/")); err != nil { return err }
	ref := branch
	if !strings.HasPrefix(ref, "refs/") { ref = "refs/heads/" + branch }
	_, err := RunProgress(ctx, path, onLine, "push", "--delete", remote, ref)
	return err
}

// ---------- GitFlow ----------

// GitFlowInit 初始化 git-flow（旧版兼容写法）。
func GitFlowInit(ctx context.Context, path, production, develop, feature, release, hotfix string) error {
	configs := map[string]string{
		"gitflow.branch.master": production, "gitflow.branch.develop": develop,
		"gitflow.prefix.feature": feature, "gitflow.prefix.release": release,
		"gitflow.prefix.hotfix": hotfix,
	}
	for k, v := range configs {
		if _, _, err := Run(ctx, path, "config", "--local", k, v); err != nil { return err }
	}
	_, _, err := Run(ctx, path, "flow", "init", "-d")
	return err
}

// GitFlowAction 开始/结束 feature/release/hotfix。
func GitFlowAction(ctx context.Context, path, kind, action, name, base string, rebase, squash, keep bool) error {
	args := []string{"flow", kind, action}
	if action == "start" {
		args = append(args, name)
		if base != "" { args = append(args, base) }
	} else {
		if rebase { args = append(args, "--rebase") }
		if squash { args = append(args, "--squash") }
		if keep { args = append(args, "--keep") }
		args = append(args, name)
	}
	_, _, err := Run(ctx, path, args...)
	return err
}

// GitFlowConfig 读取 git-flow 配置。
func GitFlowConfig(ctx context.Context, path string) (map[string]string, error) {
	cfg, err := ConfigList(ctx, path)
	if err != nil { return nil, err }
	result := map[string]string{}
	for k, v := range cfg {
		if strings.HasPrefix(k, "gitflow.") { result[k] = v }
	}
	return result, nil
}

// ---------- Replay ----------

func Replay(ctx context.Context, path, onto, revisions string) (string, error) {
	if !isRevSpec(onto) {
		if err := ValidateName(onto); err != nil { return "", err }
	}
	args := []string{"replay", "--onto", onto}
	if revisions != "" { args = append(args, revisions) }
	out, _, err := Run(ctx, path, args...)
	return out, err
}
