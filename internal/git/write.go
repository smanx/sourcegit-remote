package git

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

// ApplyPatch 应用 unified patch 文件（路径需在仓库内）。
func ApplyPatch(ctx context.Context, path, patchFile string, ignoreWhitespace bool) error {
	if err := ValidatePath(filepath.Base(patchFile)); err != nil {
		return err
	}
	if !IsInside(path, patchFile) {
		return fmt.Errorf("patch 文件不在工作区内")
	}
	args := []string{"apply"}
	if ignoreWhitespace {
		args = append(args, "--ignore-whitespace")
	}
	args = append(args, patchFile)
	_, _, err := Run(ctx, path, args...)
	return err
}

// ApplyPatchContent 从内容应用 patch（写入临时文件后 git apply）。
func ApplyPatchContent(ctx context.Context, path, content string, reverse, ignoreWhitespace bool) error {
	tmp, err := os.CreateTemp("", "sg-patch-*.patch")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if _, err := tmp.WriteString(content); err != nil {
		tmp.Close()
		return err
	}
	tmp.Close()

	args := []string{"apply"}
	if reverse {
		args = append(args, "--reverse")
	}
	if ignoreWhitespace {
		args = append(args, "--ignore-whitespace")
	}
	args = append(args, tmp.Name())
	_, _, err = Run(ctx, path, args...)
	return err
}

// Clone 克隆仓库。
func Clone(ctx context.Context, url, target, branch string, depth int, recursive bool) error {
	if strings.TrimSpace(url) == "" || strings.TrimSpace(target) == "" {
		return fmt.Errorf("URL 和目标路径不能为空")
	}
	args := []string{"clone", "--no-checkout"}
	if depth > 0 {
		args = append(args, "--depth", strconv.Itoa(depth))
	}
	if recursive {
		args = append(args, "--recurse-submodules")
	}
	if branch != "" {
		if err := ValidateName(branch); err != nil {
			return err
		}
		args = append(args, "--branch", branch)
	}
	args = append(args, url, target)
	_, _, err := Run(ctx, "", args...)
	return err
}

// Fetch 拉取远程引用。
func Fetch(ctx context.Context, path, remote string, prune, all bool, onLine func(string)) error {
	args := []string{"fetch", "--no-tags"}
	if prune {
		args = append(args, "--prune")
	}
	if all {
		args = append(args, "--all")
	} else {
		if remote == "" {
			remote = "origin"
		}
		if err := ValidateName(remote); err != nil {
			return err
		}
		args = append(args, remote)
	}
	_, err := RunProgress(ctx, path, onLine, args...)
	return err
}

// Pull 拉取并合并。
func Pull(ctx context.Context, path, remote, branch string, rebase bool, onLine func(string)) error {
	args := []string{"pull", "--no-edit"}
	if remote != "" {
		if err := ValidateName(remote); err != nil {
			return err
		}
		args = append(args, remote)
	}
	if branch != "" {
		if err := ValidateName(branch); err != nil {
			return err
		}
		args = append(args, branch)
	}
	if rebase {
		args = append(args, "--rebase")
	}
	_, err := RunProgress(ctx, path, onLine, args...)
	return err
}

// Push 推送。
func Push(ctx context.Context, path, remote, branch string, force, forceWithLease, delete, tags bool, onLine func(string)) error {
	args := []string{"push"}
	if remote == "" {
		remote = "origin"
	}
	if err := ValidateName(remote); err != nil {
		return err
	}
	args = append(args, remote)
	if branch != "" {
		if err := ValidateName(branch); err != nil {
			return err
		}
		args = append(args, branch)
	}
	if force {
		args = append(args, "--force")
	}
	if forceWithLease {
		args = append(args, "--force-with-lease")
	}
	if delete {
		args = append(args, "--delete")
	}
	if tags {
		args = append(args, "--tags")
	}
	_, err := RunProgress(ctx, path, onLine, args...)
	return err
}

// CreateBranch 创建分支。
func CreateBranch(ctx context.Context, path, name, startPoint string, checkout bool) error {
	if err := ValidateName(name); err != nil {
		return err
	}
	args := []string{"branch", name}
	if startPoint != "" {
		if err := ValidateName(strings.TrimPrefix(startPoint, "refs/")); err != nil && !isRevSpec(startPoint) {
			return err
		}
		args = append(args, startPoint)
	}
	if _, _, err := Run(ctx, path, args...); err != nil {
		return err
	}
	if checkout {
		return Checkout(ctx, path, name, false)
	}
	return nil
}

// DeleteBranch 删除分支。
func DeleteBranch(ctx context.Context, path, name string, force bool) error {
	if err := ValidateName(name); err != nil {
		return err
	}
	flag := "-d"
	if force {
		flag = "-D"
	}
	_, _, err := Run(ctx, path, "branch", flag, name)
	return err
}

// Checkout 切换分支/提交。
func Checkout(ctx context.Context, path, ref string, force bool) error {
	if err := ValidateName(strings.TrimPrefix(ref, "refs/")); err != nil && !isRevSpec(ref) {
		return err
	}
	args := []string{"checkout", "--no-guess"}
	if force {
		args = append(args, "--force")
	}
	args = append(args, ref)
	_, _, err := Run(ctx, path, args...)
	return err
}

// CreateTag 创建标签。
func CreateTag(ctx context.Context, path, name, target, message string, annotated bool) error {
	if err := ValidateName(name); err != nil {
		return err
	}
	args := []string{"tag"}
	if annotated {
		args = append(args, "-a", "-m", message)
	}
	args = append(args, name)
	if target != "" {
		if err := ValidateName(strings.TrimPrefix(target, "refs/")); err != nil && !isRevSpec(target) {
			return err
		}
		args = append(args, target)
	}
	_, _, err := Run(ctx, path, args...)
	return err
}

// DeleteTag 删除标签。
func DeleteTag(ctx context.Context, path, name string) error {
	if err := ValidateName(name); err != nil {
		return err
	}
	_, _, err := Run(ctx, path, "tag", "-d", name)
	return err
}

// StashSave 储藏。
func StashSave(ctx context.Context, path, message string, includeUntracked bool, files ...string) error {
	args := []string{"stash", "push"}
	if message != "" {
		args = append(args, "-m", message)
	}
	if includeUntracked {
		args = append(args, "-u")
	}
	if len(files) > 0 {
		args = append(args, "--")
		for _, f := range files {
			if err := ValidatePath(f); err != nil { return err }
			args = append(args, f)
		}
	}
	_, _, err := Run(ctx, path, args...)
	return err
}

// StashApply 应用/弹出储藏。
func StashApply(ctx context.Context, path string, index int, pop bool) error {
	action := "apply"
	if pop {
		action = "pop"
	}
	_, _, err := Run(ctx, path, "stash", action, fmt.Sprintf("stash@{%d}", index))
	return err
}

// StashDrop 删除储藏。
func StashDrop(ctx context.Context, path string, index int) error {
	_, _, err := Run(ctx, path, "stash", "drop", fmt.Sprintf("stash@{%d}", index))
	return err
}

// Merge 合并。
func Merge(ctx context.Context, path, ref, message string, noFF, squash bool) (string, error) {
	if err := ValidateName(strings.TrimPrefix(ref, "refs/")); err != nil && !isRevSpec(ref) {
		return "", err
	}
	args := []string{"merge", "--no-edit", "--no-verify"}
	if noFF {
		args = append(args, "--no-ff")
	}
	if squash {
		args = append(args, "--squash")
	}
	if message != "" {
		args = append(args, "-m", message)
	}
	args = append(args, ref)
	out, _, err := Run(ctx, path, args...)
	return out, err
}

// MergeAbort 终止合并。
func MergeAbort(ctx context.Context, path string) error {
	_, _, err := Run(ctx, path, "merge", "--abort")
	return err
}

// MergeContinue 继续合并。
func MergeContinue(ctx context.Context, path string) error {
	_, _, err := Run(ctx, path, "commit", "--no-edit", "--no-verify")
	return err
}

// CherryPick 挑拣提交。
func CherryPick(ctx context.Context, path, sha string, noCommit bool) (string, error) {
	if !isRevSpec(sha) {
		if err := ValidateName(sha); err != nil {
			return "", err
		}
	}
	args := []string{"cherry-pick"}
	if noCommit {
		args = append(args, "-n")
	}
	args = append(args, sha)
	out, _, err := Run(ctx, path, args...)
	return out, err
}

// Revert 回滚提交。mainline>0 时对合并提交加 -m <n>（原项目默认 -m 1）。
func Revert(ctx context.Context, path, sha string, noCommit bool, mainline int) (string, error) {
	if !isRevSpec(sha) { if err := ValidateName(sha); err != nil { return "", err } }
	args := []string{"revert", "--no-edit"}
	if noCommit { args = append(args, "-n") }
	if mainline > 0 { args = append(args, "-m", strconv.Itoa(mainline)) }
	args = append(args, sha)
	out, _, err := Run(ctx, path, args...)
	return out, err
}

// SequenceAction 继续/终止 cherry-pick / revert。
func SequenceAction(ctx context.Context, path, kind, action string) error {
	if action != "continue" && action != "abort" && action != "skip" {
		return fmt.Errorf("未知操作: %s", action)
	}
	_, _, err := Run(ctx, path, kind, "--"+action)
	return err
}

// SequenceAbort 终止 cherry-pick / revert。
func SequenceAbort(ctx context.Context, path, kind string) error {
	_, _, err := Run(ctx, path, kind, "--abort")
	return err
}

// SequenceContinue 继续 cherry-pick / revert。
func SequenceContinue(ctx context.Context, path, kind string) error {
	args := []string{kind}
	if kind == "revert" {
		args = append(args, "--continue")
	} else {
		args = append(args, "--continue")
	}
	_, _, err := Run(ctx, path, args...)
	return err
}

// Reset 重置 HEAD。mode: soft | mixed | hard | keep。
func Reset(ctx context.Context, path, rev, mode string) error {
	if !isRevSpec(rev) {
		if err := ValidateName(rev); err != nil {
			return err
		}
	}
	flag := "--mixed"
	switch mode {
	case "soft":
		flag = "--soft"
	case "hard":
		flag = "--hard"
	case "keep":
		flag = "--keep"
	}
	_, _, err := Run(ctx, path, "reset", flag, rev)
	return err
}

// Rebase 变基（非交互）。
func Rebase(ctx context.Context, path, onto, branch string, onLine func(string)) (string, error) {
	if onto != "" {
		if err := ValidateName(strings.TrimPrefix(onto, "refs/")); err != nil && !isRevSpec(onto) {
			return "", err
		}
	}
	args := []string{"rebase", "--no-autostash"}
	if onto != "" {
		args = append(args, "--onto", onto)
	}
	if branch != "" {
		if err := ValidateName(branch); err != nil {
			return "", err
		}
		args = append(args, branch)
	}
	out, err := RunProgress(ctx, path, onLine, args...)
	return out, err
}

// RebaseContinue 继续/跳过/终止变基。
func RebaseContinue(ctx context.Context, path, action string) error {
	switch action {
	case "abort", "skip":
		_, _, err := Run(ctx, path, "rebase", "--"+action)
		return err
	case "continue":
		_, _, err := Run(ctx, path, "rebase", "--continue")
		return err
	default:
		return fmt.Errorf("未知变基操作: %s", action)
	}
}

// Clean 清理未跟踪文件。
func Clean(ctx context.Context, path string, directories, force bool) error {
	args := []string{"clean"}
	if force {
		args = append(args, "-ffd")
	} else if directories {
		args = append(args, "-fd")
	} else {
		args = append(args, "-f")
	}
	_, _, err := Run(ctx, path, args...)
	return err
}

// SubmoduleUpdate 更新子模块。
func SubmoduleUpdate(ctx context.Context, path string, recursive, init bool) error {
	args := []string{"submodule", "update"}
	if init {
		args = append(args, "--init")
	}
	if recursive {
		args = append(args, "--recursive")
	}
	_, _, err := Run(ctx, path, args...)
	return err
}
