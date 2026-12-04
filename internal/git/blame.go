package git

import (
	"context"
	"strconv"
	"strings"
	"time"

	"sourcegit-remote/internal/model"
)

// Blame 返回文件的逐行归属。ignoreWhitespace 对应原项目 -w（忽略空白变化）。
func Blame(ctx context.Context, path, rev, filePath string, ignoreWhitespace bool) ([]model.BlameLine, error) {
	if err := ValidatePath(filePath); err != nil { return nil, err }
	if rev == "" { rev = "HEAD" }
	args := []string{"blame", "--line-porcelain"}
	if ignoreWhitespace { args = append(args, "-w") }
	args = append(args, rev, "--", filePath)
	out, _, err := Run(ctx, path, args...)
	if err != nil { return nil, err }
	return ParseBlame(out), nil
}

// ParseBlame 解析 --line-porcelain 输出。
func ParseBlame(data string) []model.BlameLine {
	data = strings.ReplaceAll(data, "\r\n", "\n")
	lines := strings.Split(data, "\n")
	result := make([]model.BlameLine, 0)

	var cur *model.BlameLine
	flush := func() {
		if cur != nil {
			result = append(result, *cur)
			cur = nil
		}
	}

	for _, line := range lines {
		if line == "" {
			continue
		}
		// 新的归属块: "<sha> <orig> <final> [<num>]"
		if isBlameHeader(line) {
			flush()
			f := strings.Fields(line)
			sha := f[0]
			boundary := strings.HasPrefix(sha, "^")
			sha = strings.TrimPrefix(sha, "^")
			finalLine, _ := strconv.Atoi(f[2])
			cur = &model.BlameLine{SHA: sha, Line: finalLine, Boundary: boundary}
			continue
		}
		if cur == nil {
			continue
		}
		switch {
		case strings.HasPrefix(line, "author "):
			cur.Author = strings.TrimPrefix(line, "author ")
		case strings.HasPrefix(line, "author-mail "):
			cur.Email = strings.Trim(strings.TrimPrefix(line, "author-mail "), "<>")
		case strings.HasPrefix(line, "author-time "):
			ts, _ := strconv.ParseInt(strings.TrimPrefix(line, "author-time "), 10, 64)
			cur.Time = time.Unix(ts, 0).UTC().Format(time.RFC3339)
		case strings.HasPrefix(line, "summary "):
			cur.Summary = strings.TrimPrefix(line, "summary ")
		case strings.HasPrefix(line, "\t"):
			cur.Content = strings.TrimPrefix(line, "\t")
			flush()
		}
	}
	flush()
	return result
}

func isBlameHeader(line string) bool {
	f := strings.Fields(line)
	if len(f) < 3 || len(f) > 4 {
		return false
	}
	sha := strings.TrimPrefix(f[0], "^")
	if len(sha) != 40 {
		return false
	}
	for _, r := range sha {
		if !((r >= '0' && r <= '9') || (r >= 'a' && r <= 'f')) {
			return false
		}
	}
	if _, err := strconv.Atoi(f[1]); err != nil {
		return false
	}
	if _, err := strconv.Atoi(f[2]); err != nil {
		return false
	}
	return true
}
