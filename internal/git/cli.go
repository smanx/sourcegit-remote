// Package git 封装所有 Git 操作：CLI wrapper 与安全配置注入。
package git

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

var (
	// 分支/标签/远程名的安全字符集合（禁止以 - 开头）。
	safeName = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._/\-]*$`)
	// 相对路径的安全字符。
	safePath = regexp.MustCompile(`^[^\x00-\x1f][^\x00]*$`)
)

// CommandTimeout 默认命令超时。
var CommandTimeout = 10 * time.Minute

// secureArgs 为每条 git 命令注入固定安全参数，阻断 hooks / filter / 协议逃逸。
// 注意：这些参数必须放在子命令之前。
func secureArgs() []string {
	return []string{
		"-c", "core.hooksPath=/dev/null",
		"-c", "core.attributesFile=/dev/null",
		// Docker 挂载卷属主常与运行用户不一致，需放行 git 的 dubious ownership 检查
		"-c", "safe.directory=*",
		"-c", "protocol.file.allow=never",
		"-c", "protocol.ext.allow=never",
		"-c", "diff.external=",
		"-c", "filter.lfs.smudge=",
		"-c", "filter.lfs.clean=",
		"-c", "core.quotePath=false",
		"-c", "color.ui=false",
		"-c", "i18n.logOutputEncoding=UTF-8",
	}
}

// Env 返回 git 命令的统一环境变量。
func baseEnv() []string {
	return append(os.Environ(),
		"GIT_CONFIG_NOSYSTEM=1",
		"GIT_TERMINAL_PROMPT=0",
		"GIT_ASKPASS=/bin/true",
		"GIT_OPTIONAL_LOCKS=0",
		"LC_ALL=C.UTF-8",
	)
}

// Run 执行 git 命令，返回 stdout、stderr。所有写操作必须经过这里。
func Run(ctx context.Context, repoPath string, args ...string) (string, string, error) {
	stdout, stderr, err := RunBytes(ctx, repoPath, args...)
	return string(stdout), string(stderr), err
}

// RunBytes 执行 git 命令，返回原始字节。
func RunBytes(ctx context.Context, repoPath string, args ...string) ([]byte, []byte, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if _, ok := ctx.Deadline(); !ok {
		var cancel context.CancelFunc
		ctx, cancel = context.WithTimeout(ctx, CommandTimeout)
		defer cancel()
	}

	full := append(secureArgs(), args...)
	cmd := exec.CommandContext(ctx, "git", full...)
	if repoPath != "" {
		cmd.Dir = repoPath
	}
	cmd.Env = baseEnv()

	var out, errOut bytes.Buffer
	cmd.Stdout = &out
	cmd.Stderr = &errOut

	err := cmd.Run()
	if err != nil {
		detail := strings.TrimSpace(errOut.String())
		if detail == "" {
			detail = err.Error()
		}
		return out.Bytes(), errOut.Bytes(), fmt.Errorf("%s", detail)
	}
	return out.Bytes(), errOut.Bytes(), nil
}

// RunAt 在指定路径执行 git 命令（路径即工作目录）。
func RunAt(ctx context.Context, path string, args ...string) (string, string, error) {
	return Run(ctx, path, args...)
}

// RunProgress 执行命令并逐行回调 stderr（用于 fetch/push 等进度推送）。
func RunProgress(ctx context.Context, repoPath string, onLine func(string), args ...string) (string, error) {
	return RunProgressWithEnv(ctx, repoPath, onLine, nil, args...)
}

// RunProgressWithEnv 在额外环境变量下执行命令并逐行回调 stderr。
func RunProgressWithEnv(ctx context.Context, repoPath string, onLine func(string), extraEnv []string, args ...string) (string, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	full := append(secureArgs(), args...)
	cmd := exec.CommandContext(ctx, "git", full...)
	if repoPath != "" {
		cmd.Dir = repoPath
	}
	cmd.Env = append(baseEnv(), extraEnv...)

	var out bytes.Buffer
	cmd.Stdout = &out
	stderr, err := cmd.StderrPipe()
	if err != nil {
		return "", err
	}
	if err := cmd.Start(); err != nil {
		return "", err
	}
	done := make(chan struct{})
	go func() {
		defer close(done)
		scanner := bufio.NewScanner(stderr)
		scanner.Buffer(make([]byte, 64*1024), 1024*1024)
		for scanner.Scan() {
			if onLine != nil {
				onLine(scanner.Text())
			}
		}
	}()
	err = cmd.Wait()
	<-done
	if err != nil {
		return out.String(), fmt.Errorf("git 命令失败: %w", err)
	}
	return out.String(), nil
}

// runProgressWithEnv 是包内别名（供 interactive.go 使用）。
func runProgressWithEnv(ctx context.Context, repoPath string, onLine func(string), extraEnv []string, args ...string) (string, error) {
	return RunProgressWithEnv(ctx, repoPath, onLine, extraEnv, args...)
}

// RunRaw 执行任意目录下的命令（非 git），用于初始化目录等。
func RunRaw(ctx context.Context, dir, name string, args ...string) (string, error) {
	cmd := exec.CommandContext(ctx, name, args...)
	if dir != "" {
		cmd.Dir = dir
	}
	cmd.Env = baseEnv()
	out, err := cmd.CombinedOutput()
	return string(out), err
}

// ReadAll 读取 io.Reader 全部内容。
func ReadAll(r io.Reader) []byte {
	b, _ := io.ReadAll(r)
	return b
}

// ValidateName 校验分支/标签/远程名，防止参数注入。
func ValidateName(name string) error {
	if name == "" || len(name) > 255 || !safeName.MatchString(name) || strings.HasPrefix(name, "-") {
		return fmt.Errorf("非法名称: %q", name)
	}
	if strings.Contains(name, "..") || strings.Contains(name, "//") || strings.HasSuffix(name, ".") || strings.HasSuffix(name, "/") {
		return fmt.Errorf("非法名称: %q", name)
	}
	return nil
}

// ValidatePath 校验仓库内相对路径。
func ValidatePath(p string) error {
	if p == "" || !safePath.MatchString(p) || strings.HasPrefix(p, "-") {
		return fmt.Errorf("非法路径: %q", p)
	}
	if strings.Contains(p, ".."+string(filepath.Separator)) || strings.HasPrefix(p, "/") || filepath.IsAbs(p) {
		return fmt.Errorf("非法路径: %q", p)
	}
	return nil
}

// IsInside 校验 target 是否位于 root 之内，防止路径穿越。
func IsInside(root, target string) bool {
	rootAbs, err := filepath.Abs(root)
	if err != nil {
		return false
	}
	targetAbs, err := filepath.Abs(target)
	if err != nil {
		return false
	}
	rel, err := filepath.Rel(rootAbs, targetAbs)
	if err != nil {
		return false
	}
	return rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator)) && !filepath.IsAbs(rel)
}

// IsGitRepo 判断路径是否是 Git 仓库。
func IsGitRepo(ctx context.Context, path string) bool {
	_, _, err := Run(ctx, path, "rev-parse", "--git-dir")
	return err == nil
}

// GitVersion 返回 git 版本字符串。
func GitVersion(ctx context.Context) string {
	v, _, err := Run(ctx, "", "--version")
	if err != nil {
		return "unknown"
	}
	return strings.TrimSpace(v)
}

// HeadBranch 返回当前 HEAD 分支名。
func HeadBranch(ctx context.Context, path string) string {
	v, _, err := Run(ctx, path, "symbolic-ref", "--short", "HEAD")
	if err != nil {
		return ""
	}
	return strings.TrimSpace(v)
}

// ResolveRef 解析引用为完整 hash。
func ResolveRef(ctx context.Context, path, ref string) (string, error) {
	v, _, err := Run(ctx, path, "rev-parse", "--verify", ref+"^{commit}")
	if err != nil {
		return "", err
	}
	return strings.TrimSpace(v), nil
}

// ErrNotFound 表示对象不存在。
var ErrNotFound = errors.New("not found")

// SplitLines 按行分割并去除空行。
func SplitLines(s string) []string {
	s = strings.ReplaceAll(s, "\r\n", "\n")
	lines := strings.Split(s, "\n")
	out := make([]string, 0, len(lines))
	for _, l := range lines {
		if l != "" {
			out = append(out, l)
		}
	}
	return out
}
