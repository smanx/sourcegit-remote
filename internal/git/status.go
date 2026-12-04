package git

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"sourcegit-remote/internal/model"
)

// Status 返回工作区状态。
func Status(ctx context.Context, path string) (*model.Status, error) {
	out, _, err := RunBytes(ctx, path, "status", "--porcelain=v1", "-z", "-b", "--untracked-files=all")
	if err != nil {
		return nil, err
	}
	result := &model.Status{Entries: []model.StatusEntry{}}
	records := strings.Split(string(out), "\x00")

	// 解析分支行
	if len(records) > 0 && strings.HasPrefix(records[0], "## ") {
		line := strings.TrimPrefix(records[0], "## ")
		result.Branch, result.Upstream, result.Ahead, result.Behind = parseBranchLine(line)
		records = records[1:]
	}

	pendingRename := false
	var current model.StatusEntry
	for _, rec := range records {
		if rec == "" {
			continue
		}
		if pendingRename {
			current.OldPath = rec
			result.Entries = append(result.Entries, current)
			pendingRename = false
			continue
		}
		if len(rec) < 4 {
			continue
		}
		x, y := rec[0], rec[1]
		p := rec[3:]
		entry := model.StatusEntry{
			Path:       p,
			Index:      string(x),
			Worktree:   string(y),
			IsSubmodule: false,
		}
		if x == 'R' || x == 'C' || y == 'R' || y == 'C' {
			pendingRename = true
			current = entry
			continue
		}
		if x == 'U' || y == 'U' || (x == 'A' && y == 'A') || (x == 'D' && y == 'D') {
			result.Conflicts = append(result.Conflicts, p)
		}
		result.Entries = append(result.Entries, entry)
	}

	// stash 数量
	if s, _, err := Run(ctx, path, "stash", "list", "--format=%H"); err == nil {
		result.StashCount = len(SplitLines(s))
	}

	// 中间态
	result.Rebase = detectInProgress(path)

	return result, nil
}

func parseBranchLine(line string) (branch, upstream string, ahead, behind int) {
	// "main...origin/main [ahead 1, behind 2]"
	if i := strings.Index(line, " ["); i >= 0 {
		track := line[i+2:]
		track = strings.TrimSuffix(track, "]")
		for _, part := range strings.Split(track, ", ") {
			if strings.HasPrefix(part, "ahead ") {
				ahead, _ = strconv.Atoi(strings.TrimPrefix(part, "ahead "))
			} else if strings.HasPrefix(part, "behind ") {
				behind, _ = strconv.Atoi(strings.TrimPrefix(part, "behind "))
			}
		}
		line = line[:i]
	}
	if i := strings.Index(line, "..."); i >= 0 {
		branch = line[:i]
		upstream = line[i+3:]
	} else {
		branch = line
	}
	return
}

func detectInProgress(path string) *model.RebaseState {
	gitDir, _, err := Run(context.Background(), path, "rev-parse", "--git-dir")
	if err != nil {
		return nil
	}
	gd := strings.TrimSpace(gitDir)
	if !filepath.IsAbs(gd) {
		gd = filepath.Join(path, gd)
	}
	check := func(name string) bool {
		_, err := os.Stat(filepath.Join(gd, name))
		return err == nil
	}
	read := func(name string) string {
		b, err := os.ReadFile(filepath.Join(gd, name))
		if err != nil {
			return ""
		}
		return strings.TrimSpace(string(b))
	}
	if check("rebase-merge") || check("rebase-apply") {
		st := &model.RebaseState{Type: "rebase"}
		if h := read(filepath.Join("rebase-merge", "head-name")); h != "" {
			st.Head = h
		}
		if o := read(filepath.Join("rebase-merge", "onto")); o != "" {
			st.Onto = o[:min(len(o), 12)]
		}
		if s := read(filepath.Join("rebase-merge", "stopped-sha")); s != "" {
			st.StoppedAt = s
		}
		return st
	}
	if check("MERGE_HEAD") {
		return &model.RebaseState{Type: "merge", Head: read("MERGE_HEAD")[:min(len(read("MERGE_HEAD")), 12)]}
	}
	if check("CHERRY_PICK_HEAD") {
		return &model.RebaseState{Type: "cherry-pick"}
	}
	if check("REVERT_HEAD") {
		return &model.RebaseState{Type: "revert"}
	}
	return nil
}

func min(a, b int) int {
	if a < b {
		return a
	}
	return b
}

// Stage 暂存文件。
func Stage(ctx context.Context, path string, files []string) error {
	if len(files) == 0 {
		return fmt.Errorf("没有文件")
	}
	args := []string{"add", "--"}
	for _, f := range files {
		if err := ValidatePath(strings.TrimPrefix(f, "./")); err != nil {
			return err
		}
		args = append(args, f)
	}
	_, _, err := Run(ctx, path, args...)
	return err
}

// Unstage 取消暂存（回到 HEAD）。
func Unstage(ctx context.Context, path string, files []string) error {
	if len(files) == 0 {
		return fmt.Errorf("没有文件")
	}
	args := []string{"reset", "HEAD", "--"}
	for _, f := range files {
		if err := ValidatePath(strings.TrimPrefix(f, "./")); err != nil {
			return err
		}
		args = append(args, f)
	}
	_, _, err := Run(ctx, path, args...)
	return err
}

// Discard 丢弃工作区改动。
func Discard(ctx context.Context, path string, files []string) error {
	if len(files) == 0 {
		return fmt.Errorf("没有文件")
	}
	args := []string{"restore", "--worktree", "--"}
	for _, f := range files {
		if err := ValidatePath(strings.TrimPrefix(f, "./")); err != nil {
			return err
		}
		args = append(args, f)
	}
	_, _, err := Run(ctx, path, args...)
	return err
}

// CommitChanges 提交。
func CommitChanges(ctx context.Context, path, message string, amend, stageAll, signOff, noVerify, resetAuthor bool) (string, error) {
	if strings.TrimSpace(message) == "" && !amend {
		return "", fmt.Errorf("提交信息不能为空")
	}
	args := []string{"commit"}
	if noVerify {
		args = append(args, "--no-verify")
	}
	if signOff {
		args = append(args, "--signoff")
	}
	args = append(args, "-m", message)
	if amend {
		args = append(args, "--amend")
		if resetAuthor {
			args = append(args, "--reset-author")
		}
	}
	if stageAll {
		args = append(args, "-a")
	}
	_, _, err := Run(ctx, path, args...)
	if err != nil {
		return "", err
	}
	sha, _, err := Run(ctx, path, "rev-parse", "HEAD")
	return strings.TrimSpace(sha), err
}
