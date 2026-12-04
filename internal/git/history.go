package git

import (
	"context"
	"strconv"
	"strings"
	"time"

	"sourcegit-remote/internal/model"
)

// SearchMethod 提交搜索方式。
type SearchMethod string

const (
	SearchByMessage SearchMethod = "message"
	SearchByAuthor  SearchMethod = "author"
	SearchBySHA     SearchMethod = "sha"
	SearchByPath    SearchMethod = "path"
	SearchByContent SearchMethod = "content"
)

// SearchCommits 按多种方式搜索提交。
func SearchCommits(ctx context.Context, path string, method SearchMethod, query string, limit int) ([]model.Commit, error) {
	if query == "" {
		return nil, nil
	}
	if limit <= 0 {
		limit = 200
	}
	args := []string{"log", "--no-show-signature", "--pretty=format:" + logFormat}

	switch method {
	case SearchByMessage:
		args = append(args, "--extended-regexp", "--regexp-ignore-case", "--grep="+query)
	case SearchByAuthor:
		args = append(args, "--regexp-ignore-case", "--author="+query)
	case SearchBySHA:
		hash, err := ResolveRef(ctx, path, query)
		if err != nil {
			return []model.Commit{}, nil
		}
		args = append(args, "-n", "1", hash)
	case SearchByPath:
		args = append(args, "--follow", "--", query)
	case SearchByContent:
		args = append(args, "-S", query, "--pickaxe-regex")
	default:
		return nil, nil
	}

	if method != SearchBySHA {
		args = append(args, "-n", strconv.Itoa(limit))
	}
	out, _, err := Run(ctx, path, args...)
	if err != nil {
		// 搜索无结果时 git 可能返回错误，视为空结果
		return []model.Commit{}, nil
	}
	commits := parseLog(out)
	refs := AllRefs(ctx, path)
	for i := range commits {
		if r, ok := refs[commits[i].SHA]; ok {
			commits[i].Refs = r
		}
	}
	return commits, nil
}

// CommitSignature 查询提交签名验证结果。
func CommitSignature(ctx context.Context, path, sha string) (*model.CommitSignInfo, error) {
	if !isRevSpec(sha) {
		if err := ValidateName(sha); err != nil {
			return nil, err
		}
	}
	out, _, err := Run(ctx, path, "show", "--no-show-signature", "--format=%G?%n%GS%n%GK", "-s", sha)
	if err != nil {
		return nil, err
	}
	lines := SplitLines(out)
	info := &model.CommitSignInfo{VerifyResult: "N"}
	if len(lines) > 0 && len(lines[0]) > 0 {
		info.VerifyResult = lines[0][:1]
	}
	if len(lines) > 1 {
		info.Signer = lines[1]
	}
	if len(lines) > 2 {
		info.Key = lines[2]
	}
	return info, nil
}

// RefsContains 返回包含该 commit 的所有引用。
func RefsContains(ctx context.Context, path, sha string) ([]model.Ref, error) {
	if !isRevSpec(sha) {
		if err := ValidateName(sha); err != nil {
			return nil, err
		}
	}
	out, _, err := Run(ctx, path, "for-each-ref", "--format=%(refname)", "--contains", sha)
	if err != nil {
		return nil, err
	}
	refs := make([]model.Ref, 0)
	for _, line := range SplitLines(out) {
		line = strings.TrimSpace(line)
		if strings.HasSuffix(line, "/HEAD") {
			continue
		}
		var typ, name string
		switch {
		case strings.HasPrefix(line, "refs/heads/"):
			typ, name = "branch", strings.TrimPrefix(line, "refs/heads/")
		case strings.HasPrefix(line, "refs/remotes/"):
			typ, name = "remote", strings.TrimPrefix(line, "refs/remotes/")
		case strings.HasPrefix(line, "refs/tags/"):
			typ, name = "tag", strings.TrimPrefix(line, "refs/tags/")
		default:
			continue
		}
		refs = append(refs, model.Ref{Name: name, Type: typ})
	}
	return refs, nil
}

// FileHistory 返回文件的版本历史（--follow）。
func FileHistory(ctx context.Context, path, filePath, head string) ([]model.FileVersion, error) {
	if err := ValidatePath(filePath); err != nil {
		return nil, err
	}
	args := []string{"log", "--no-show-signature", "--date-order", "-n", "500",
		"--format=%H%x1f%P%x1f%an%x1f%ae%x1f%at%x1f%s", "--follow", "--name-status"}
	if head != "" {
		args = append(args, head)
	}
	args = append(args, "--", filePath)

	out, _, err := Run(ctx, path, args...)
	if err != nil {
		return []model.FileVersion{}, nil
	}
	versions := make([]model.FileVersion, 0)
	var current *model.FileVersion
	for _, line := range SplitLines(out) {
		if strings.Contains(line, fieldSep) {
			f := strings.Split(line, fieldSep)
			if len(f) < 6 {
				continue
			}
			ts, _ := strconv.ParseInt(strings.TrimSpace(f[4]), 10, 64)
			current = &model.FileVersion{
				SHA:       strings.TrimSpace(f[0]),
				HasParent: strings.TrimSpace(f[1]) != "",
				Author:    parseSignature(f[2], f[3], ""),
				Subject:   strings.TrimSpace(f[5]),
			}
			current.Author.Time = time.Unix(ts, 0).UTC().Format(time.RFC3339)
			versions = append(versions, *current)
		} else if current != nil {
			f := strings.Fields(line)
			if len(f) >= 2 {
				idx := len(versions) - 1
				versions[idx].Status = f[0]
				versions[idx].Path = f[len(f)-1]
			}
		}
	}
	return versions, nil
}

// IssueTrackers 从 git config 读取 issuetracker.<name>.regex / .url。
func IssueTrackers(ctx context.Context, path string) ([]model.IssueTracker, error) {
	out, _, err := Run(ctx, path, "config", "--get-regexp", "^issuetracker\\..*\\.(regex|url)$")
	if err != nil {
		return []model.IssueTracker{}, nil
	}
	trackers := map[string]*model.IssueTracker{}
	for _, line := range SplitLines(out) {
		parts := strings.SplitN(line, " ", 2)
		if len(parts) < 2 {
			continue
		}
		key := strings.ToLower(parts[0])
		value := strings.TrimSpace(parts[1])
		if !strings.HasPrefix(key, "issuetracker.") {
			continue
		}
		rest := strings.TrimPrefix(key, "issuetracker.")
		idx := strings.LastIndex(rest, ".")
		if idx < 0 {
			continue
		}
		name, field := rest[:idx], rest[idx+1:]
		t, ok := trackers[name]
		if !ok {
			t = &model.IssueTracker{Name: name}
			trackers[name] = t
		}
		if field == "regex" {
			t.RegexString = value
		} else if field == "url" {
			t.URLTemplate = value
		}
	}
	result := make([]model.IssueTracker, 0, len(trackers))
	for _, t := range trackers {
		if t.RegexString != "" && t.URLTemplate != "" {
			result = append(result, *t)
		}
	}
	return result, nil
}
