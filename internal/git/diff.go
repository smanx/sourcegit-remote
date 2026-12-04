package git

import (
	"context"
	"fmt"
	"strconv"
	"strings"

	"sourcegit-remote/internal/model"
)

// DiffOptions diff 查询参数。
type DiffOptions struct {
	// Kind: unstaged | staged | commit | compare
	Kind              string
	Rev               string   // commit 的 hash 或 compare 的起点
	Rev2              string   // compare 的终点
	Paths             []string
	Context           int
	IgnoreSpaceChange bool
	IgnoreBlankLines  bool
	IgnoreCRAtEOL     bool
	FullFile          bool // 全文 diff（--unified=999999）
}

// Diff 计算 diff。
func Diff(ctx context.Context, path string, opt DiffOptions) (*model.DiffResult, error) {
	if opt.Context <= 0 {
		opt.Context = 3
	}
	if opt.FullFile {
		opt.Context = 999999
	}
	common := []string{"--no-ext-diff", "--no-color", "--no-renames", "--full-index",
		fmt.Sprintf("--unified=%d", opt.Context)}
	if opt.IgnoreSpaceChange {
		common = append(common, "--ignore-space-change")
	}
	if opt.IgnoreBlankLines {
		common = append(common, "--ignore-blank-lines")
	}
	if opt.IgnoreCRAtEOL {
		common = append(common, "--ignore-cr-at-eol")
	}
	var args []string

	switch opt.Kind {
	case "staged":
		args = append([]string{"diff", "--cached"}, common...)
	case "commit":
		if opt.Rev == "" {
			return nil, fmt.Errorf("缺少 commit hash")
		}
		args = append([]string{"diff-tree", "-p", "--no-commit-id", "-r", opt.Rev}, common...)
	case "compare":
		if opt.Rev == "" || opt.Rev2 == "" {
			return nil, fmt.Errorf("缺少比较的 rev")
		}
		args = append([]string{"diff", opt.Rev, opt.Rev2}, common...)
	case "unstaged":
		args = append([]string{"diff"}, common...)
	default:
		return nil, fmt.Errorf("未知 diff 类型: %s", opt.Kind)
	}
	if len(opt.Paths) > 0 {
		args = append(args, "--")
		for _, p := range opt.Paths {
			if err := ValidatePath(p); err != nil {
				return nil, err
			}
			args = append(args, p)
		}
	}
	out, _, err := Run(ctx, path, args...)
	if err != nil {
		return nil, err
	}
	return ParseDiff(out), nil
}

// ParseDiff 解析 unified diff 文本。
func ParseDiff(data string) *model.DiffResult {
	result := &model.DiffResult{Files: []model.DiffFile{}}
	data = strings.ReplaceAll(data, "\r\n", "\n")
	if strings.TrimSpace(data) == "" {
		return result
	}
	blocks := strings.Split(data, "diff --git ")
	for _, block := range blocks {
		if strings.TrimSpace(block) == "" {
			continue
		}
		block = "diff --git " + block
		file := parseDiffBlock(block)
		if file != nil {
			result.Files = append(result.Files, *file)
		}
	}
	return result
}

func parseDiffBlock(block string) *model.DiffFile {
	lines := strings.Split(block, "\n")
	if len(lines) == 0 {
		return nil
	}
	// 第一行: diff --git a/xxx b/xxx
	header := strings.TrimPrefix(lines[0], "diff --git ")
	parts := strings.Fields(header)
	if len(parts) < 2 {
		return nil
	}
	oldPath, newPath := parts[0], parts[1]
	oldPath = strings.TrimPrefix(oldPath, "a/")
	newPath = strings.TrimPrefix(newPath, "b/")

	file := &model.DiffFile{
		Path:     newPath,
		OldPath:  oldPath,
		Status:   "M",
		Hunks:    []model.DiffHunk{},
	}
	if strings.Contains(block, "new file mode") {
		file.Status = "A"
	} else if strings.Contains(block, "deleted file mode") {
		file.Status = "D"
	} else if strings.Contains(block, "rename from ") {
		file.Status = "R"
	}
	// index <old>..<new> [mode]
	for _, line := range lines {
		if strings.HasPrefix(line, "index ") && file.OldHash == "" {
			parts := strings.Fields(line)
			if len(parts) >= 2 {
				hashes := strings.SplitN(parts[1], "..", 2)
				if len(hashes) == 2 {
					file.OldHash = hashes[0]
					file.NewHash = hashes[1]
				}
			}
		}
		if strings.HasPrefix(line, "old mode ") {
			file.OldMode = strings.TrimPrefix(line, "old mode ")
		}
		if strings.HasPrefix(line, "new mode ") {
			file.NewMode = strings.TrimPrefix(line, "new mode ")
		}
	}
	if strings.Contains(block, "Binary files ") || strings.Contains(block, "GIT binary patch") {
		file.IsBinary = true
		return file
	}

	var current *model.DiffHunk
	oldLine, newLine := 0, 0
	for i := 1; i < len(lines); i++ {
		line := lines[i]
		if strings.HasPrefix(line, "@@ ") {
			if current != nil {
				file.Hunks = append(file.Hunks, *current)
			}
			current = &model.DiffHunk{Header: line, Lines: []model.DiffLine{}}
			// @@ -oldStart,oldCount +newStart,newCount @@
			meta := strings.SplitN(line, " ", 4)
			if len(meta) >= 4 {
				oldRange := strings.TrimPrefix(meta[1], "-")
				newRange := strings.TrimPrefix(meta[2], "+")
				oldLine, _ = strconv.Atoi(strings.Split(oldRange, ",")[0])
				newLine, _ = strconv.Atoi(strings.Split(newRange, ",")[0])
			}
			continue
		}
		if current == nil {
			continue
		}
		if line == "" && i == len(lines)-1 {
			continue
		}
		prefix := " "
		if len(line) > 0 {
			prefix = line[:1]
		}
		switch prefix {
		case "+":
			file.Additions++
			current.Lines = append(current.Lines, model.DiffLine{Kind: "add", NewLine: newLine, Content: line[1:]})
			newLine++
		case "-":
			file.Deletions++
			current.Lines = append(current.Lines, model.DiffLine{Kind: "del", OldLine: oldLine, Content: line[1:]})
			oldLine++
		case "\\":
			// "\ No newline at end of file"
			continue
		default:
			current.Lines = append(current.Lines, model.DiffLine{Kind: "context", OldLine: oldLine, NewLine: newLine, Content: line[1:]})
			oldLine++
			newLine++
		}
	}
	if current != nil {
		file.Hunks = append(file.Hunks, *current)
	}
	return file
}
