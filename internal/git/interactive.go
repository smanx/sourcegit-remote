package git

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// RebaseTodoItem 交互式变基计划中的一项。
type RebaseTodoItem struct {
	Action  string `json:"action"` // pick | reword | edit | squash | fixup | drop | break | exec
	SHA     string `json:"sha"`
	Message string `json:"message"`
}

// InteractiveRebase 用自定义的 todo 列表执行交互式变基。
// 通过 GIT_SEQUENCE_EDITOR 注入脚本，把临时 todo 文件复制给 git。
func InteractiveRebase(ctx context.Context, path, onto string, items []RebaseTodoItem, onLine func(string)) (string, error) {
	if len(items) == 0 {
		return "", fmt.Errorf("变基计划为空")
	}

	// 构建 todo 文件内容
	var sb strings.Builder
	for _, item := range items {
		action := strings.ToLower(item.Action)
		switch action {
		case "pick", "reword", "edit", "squash", "fixup", "drop":
			sb.WriteString(fmt.Sprintf("%s %s %s\n", action, item.SHA, item.Message))
		case "break":
			sb.WriteString("break\n")
		case "exec":
			sb.WriteString(fmt.Sprintf("exec %s\n", item.Message))
		default:
			return "", fmt.Errorf("未知变基动作: %s", item.Action)
		}
	}

	// 写临时 todo 文件
	todoFile, err := os.CreateTemp("", "sg-rebase-todo-*")
	if err != nil {
		return "", err
	}
	todoPath := todoFile.Name()
	defer os.Remove(todoPath)
	if _, err := todoFile.WriteString(sb.String()); err != nil {
		todoFile.Close()
		return "", err
	}
	todoFile.Close()

	// 写 sequence editor 脚本（把我们的 todo 覆盖 git 提供的 todo）
	scriptFile, err := os.CreateTemp("", "sg-seq-editor-*")
	if err != nil {
		return "", err
	}
	scriptPath := scriptFile.Name()
	defer os.Remove(scriptPath)
	// 使用 cp，todoPath 与脚本路径都是安全的临时路径
	script := fmt.Sprintf("#!/bin/sh\ncp %q \"$1\"\n", todoPath)
	if _, err := scriptFile.WriteString(script); err != nil {
		scriptFile.Close()
		return "", err
	}
	scriptFile.Close()
	if err := os.Chmod(scriptPath, 0o755); err != nil {
		return "", err
	}

	args := []string{"rebase", "-i", "--no-autostash"}
	if onto != "" {
		args = append(args, "--onto", onto)
	}
	args = append(args, "--root") // 允许从根提交开始

	// 通过扩展环境注入 GIT_SEQUENCE_EDITOR
	out, err := runWithEnv(ctx, path, onLine, []string{"GIT_SEQUENCE_EDITOR=" + scriptPath}, args...)
	return out, err
}

// runWithEnv 在额外环境变量下执行 git 命令（供交互式编辑器注入使用）。
func runWithEnv(ctx context.Context, path string, onLine func(string), extraEnv []string, args ...string) (string, error) {
	full := append(secureArgs(), args...)
	return runProgressWithEnv(ctx, path, onLine, extraEnv, full...)
}

// RebaseTodo 读取当前的变基 todo（用于断点后续编辑）。
func RebaseTodo(ctx context.Context, path string) (string, error) {
	gitDir, _, err := Run(ctx, path, "rev-parse", "--git-dir")
	if err != nil {
		return "", err
	}
	gd := strings.TrimSpace(gitDir)
	if !filepath.IsAbs(gd) {
		gd = filepath.Join(path, gd)
	}
	data, err := os.ReadFile(filepath.Join(gd, "rebase-merge", "git-rebase-todo"))
	if err != nil {
		return "", err
	}
	return string(data), nil
}
