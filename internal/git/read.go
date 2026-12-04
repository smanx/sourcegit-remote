package git

import (
	"context"
	"fmt"
	"strconv"
	"strings"
	"time"

	"sourcegit-remote/internal/model"
)

const (
	fieldSep  = "\x1f"
	recordSep = "\x1e"
	// for-each-ref 不支持 %x1f 转义，使用真实的 TAB 作为分隔符。
	refSep = "\t"
)

// logFormat 定制的 log 输出格式，字段以 \x1f 分隔，记录以 \x1e 分隔。
const logFormat = "%H%x1f%P%x1f%an%x1f%ae%x1f%aI%x1f%cn%x1f%ce%x1f%cI%x1f%s%x1f%b%x1e"

// LogOptions log 查询参数。
type LogOptions struct {
	Rev     string
	Paths   []string
	Limit   int
	Offset  int
	All     bool
	FirstParent bool
}

// Log 返回提交列表。
func Log(ctx context.Context, path string, opt LogOptions) ([]model.Commit, error) {
	if opt.Limit <= 0 {
		opt.Limit = 200
	}
	if opt.Limit > 2000 {
		opt.Limit = 2000
	}

	args := []string{"log", "--no-show-signature", "--pretty=format:" + logFormat}
	if opt.FirstParent {
		args = append(args, "--first-parent")
	}
	if opt.All {
		args = append(args, "--all")
	}
	if opt.Offset > 0 {
		args = append(args, "--skip", strconv.Itoa(opt.Offset))
	}
	args = append(args, "-n", strconv.Itoa(opt.Limit))
	if opt.Rev != "" {
		if err := ValidateName(strings.TrimPrefix(opt.Rev, "refs/")); err != nil && !strings.HasPrefix(opt.Rev, "HEAD") {
			// 允许完整 hash 与 HEAD~n 形式
			if !isRevSpec(opt.Rev) {
				return nil, err
			}
		}
		args = append(args, opt.Rev)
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

	commits := parseLog(out)
	refs := AllRefs(ctx, path)
	for i := range commits {
		if r, ok := refs[commits[i].SHA]; ok {
			commits[i].Refs = r
		}
	}
	return commits, nil
}

func isRevSpec(s string) bool {
	if len(s) >= 4 && len(s) <= 40 && strings.IndexFunc(s, func(r rune) bool {
		return !((r >= '0' && r <= '9') || (r >= 'a' && r <= 'f') || (r >= 'A' && r <= 'F'))
	}) == -1 {
		return true
	}
	return strings.HasPrefix(s, "HEAD") || strings.Contains(s, "~") || strings.Contains(s, "^")
}

func parseLog(data string) []model.Commit {
	data = strings.ReplaceAll(data, "\r\n", "\n")
	records := strings.Split(data, recordSep)
	commits := make([]model.Commit, 0, len(records))
	for _, rec := range records {
		rec = strings.TrimSpace(rec)
		if rec == "" {
			continue
		}
		fields := strings.Split(rec, fieldSep)
		if len(fields) < 10 {
			continue
		}
		c := model.Commit{
			SHA:       strings.TrimSpace(fields[0]),
			Parents:   []string{},
			Author:    parseSignature(fields[2], fields[3], fields[4]),
			Committer: parseSignature(fields[5], fields[6], fields[7]),
			Subject:   strings.TrimSpace(fields[8]),
			Body:      strings.TrimSpace(fields[9]),
		}
		if p := strings.TrimSpace(fields[1]); p != "" {
			c.Parents = strings.Fields(p)
		}
		commits = append(commits, c)
	}
	return commits
}

func parseSignature(name, email, ts string) model.Signature {
	s := model.Signature{
		Name:  strings.TrimSpace(name),
		Email: strings.TrimSpace(email),
		Time:  strings.TrimSpace(ts),
	}
	if t, err := time.Parse(time.RFC3339, s.Time); err == nil {
		s.Time = t.UTC().Format(time.RFC3339)
	}
	return s
}

// AllRefs 返回 hash → refs 的映射，用于提交图上的标签展示。
func AllRefs(ctx context.Context, path string) map[string][]model.Ref {
	result := make(map[string][]model.Ref)
	out, _, err := Run(ctx, path, "for-each-ref",
		"--format=%(objectname)"+refSep+"%(refname)"+refSep+"%(HEAD)",
		"refs/heads", "refs/remotes", "refs/tags")
	if err != nil {
		return result
	}
	for _, line := range SplitLines(out) {
		f := strings.Split(line, refSep)
		if len(f) < 2 {
			continue
		}
		hash := strings.TrimSpace(f[0])
		refName := strings.TrimSpace(f[1])
		var typ string
		switch {
		case strings.HasPrefix(refName, "refs/heads/"):
			typ = "branch"
		case strings.HasPrefix(refName, "refs/remotes/"):
			typ = "remote"
		case strings.HasPrefix(refName, "refs/tags/"):
			typ = "tag"
		default:
			continue
		}
		name := strings.TrimPrefix(refName, map[string]string{
			"branch": "refs/heads/", "remote": "refs/remotes/", "tag": "refs/tags/",
		}[typ])
		ref := model.Ref{Name: name, Hash: hash, Type: typ}
		if len(f) > 2 && strings.TrimSpace(f[2]) == "*" {
			ref.IsHead = true
		}
		result[hash] = append(result[hash], ref)
	}
	// HEAD 单独附加
	if hash, _, err := Run(ctx, path, "rev-parse", "HEAD"); err == nil {
		h := strings.TrimSpace(hash)
		result[h] = append(result[h], model.Ref{Name: "HEAD", Hash: h, Type: "head", IsHead: true})
	}
	return result
}

// Branches 返回分支列表。
func Branches(ctx context.Context, path string) ([]model.Branch, error) {
	out, _, err := Run(ctx, path, "for-each-ref",
		"--sort=-committerdate",
		"--format=%(objectname)"+refSep+"%(refname:short)"+refSep+"%(HEAD)"+refSep+"%(upstream:short)"+refSep+"%(upstream:track)",
		"refs/heads")
	if err != nil {
		return nil, err
	}
	branches := make([]model.Branch, 0)
	for _, line := range SplitLines(out) {
		f := strings.Split(line, refSep)
		if len(f) < 3 {
			continue
		}
		b := model.Branch{
			Hash:   strings.TrimSpace(f[0]),
			Name:   strings.TrimSpace(f[1]),
			IsHead: strings.TrimSpace(f[2]) == "*",
		}
		if len(f) > 3 {
			b.Upstream = strings.TrimSpace(f[3])
		}
		if len(f) > 4 {
			track := strings.TrimSpace(f[4])
			fmt.Sscanf(track, "[ahead %d", &b.Ahead)
			if i := strings.Index(track, "behind "); i >= 0 {
				fmt.Sscanf(track[i:], "behind %d", &b.Behind)
			}
		}
		branches = append(branches, b)
	}
	return branches, nil
}

// Tags 返回标签列表。
func Tags(ctx context.Context, path string) ([]model.Tag, error) {
	out, _, err := Run(ctx, path, "for-each-ref",
		"--sort=-creatordate",
		"--format=%(objectname)"+refSep+"%(refname:short)"+refSep+"%(objecttype)"+refSep+"%(contents:subject)"+refSep+"%(taggername)"+refSep+"%(taggeremail)"+refSep+"%(taggerdate:iso-strict)"+refSep+"%(*objectname)",
		"refs/tags")
	if err != nil {
		return nil, err
	}
	tags := make([]model.Tag, 0)
	for _, line := range SplitLines(out) {
		f := strings.Split(line, refSep)
		if len(f) < 3 {
			continue
		}
		t := model.Tag{
			Hash:        strings.TrimSpace(f[0]),
			Name:        strings.TrimSpace(f[1]),
			IsAnnotated: strings.TrimSpace(f[2]) == "tag",
		}
		// annotated tag 使用其指向的 commit hash（与原项目一致）
		if len(f) > 7 && strings.TrimSpace(f[7]) != "" {
			t.Hash = strings.TrimSpace(f[7])
		}
		if len(f) > 3 {
			t.Message = strings.TrimSpace(f[3])
		}
		if len(f) > 6 {
			t.Tagger = parseSignature(f[4], strings.Trim(f[5], "<>"), f[6])
		}
		tags = append(tags, t)
	}
	return tags, nil
}

// Remotes 返回远程仓库列表。
func Remotes(ctx context.Context, path string) ([]model.Remote, error) {
	out, _, err := Run(ctx, path, "remote", "-v")
	if err != nil {
		return nil, err
	}
	remotes := make([]model.Remote, 0)
	seen := map[string]int{}
	for _, line := range SplitLines(out) {
		f := strings.Fields(line)
		if len(f) < 3 {
			continue
		}
		name, url, kind := f[0], f[1], f[2]
		idx, ok := seen[name]
		if !ok {
			idx = len(remotes)
			seen[name] = idx
			remotes = append(remotes, model.Remote{Name: name})
		}
		if strings.Contains(kind, "fetch") && remotes[idx].URL == "" {
			remotes[idx].URL = url
		}
		if strings.Contains(kind, "push") && remotes[idx].PushURL == "" {
			remotes[idx].PushURL = url
		}
	}
	return remotes, nil
}

// Stashes 返回储藏列表。
func Stashes(ctx context.Context, path string) ([]model.Stash, error) {
	out, _, err := Run(ctx, path, "log", "-g", "refs/stash",
		"--pretty=format:%H%x1f%gd%x1f%gs%x1f%aI")
	if err != nil {
		return []model.Stash{}, nil
	}
	stashes := make([]model.Stash, 0)
	for _, line := range SplitLines(out) {
		f := strings.Split(line, fieldSep)
		if len(f) < 3 {
			continue
		}
		idx := 0
		gd := strings.TrimSpace(f[1])
		fmt.Sscanf(gd, "stash@{%d}", &idx)
		stashes = append(stashes, model.Stash{
			Index:   idx,
			SHA:     strings.TrimSpace(f[0]),
			Message: strings.TrimSpace(f[2]),
			Time:    strings.TrimSpace(f[3]),
		})
	}
	return stashes, nil
}

// Submodules 返回子模块列表。
func Submodules(ctx context.Context, path string) ([]model.Submodule, error) {
	out, _, err := Run(ctx, path, "submodule", "status")
	if err != nil {
		return []model.Submodule{}, nil
	}
	subs := make([]model.Submodule, 0)
	for _, line := range SplitLines(out) {
		line = strings.TrimPrefix(line, " ")
		f := strings.Fields(line)
		if len(f) < 2 {
			continue
		}
		s := model.Submodule{Hash: f[0], Path: f[1]}
		s.Name = filepathBase(s.Path)
		if len(f) > 2 {
			s.Status = f[2]
		}
		if url, _, err := Run(ctx, path, "config", "--get", "submodule."+s.Name+".url"); err == nil {
			s.URL = strings.TrimSpace(url)
		}
		subs = append(subs, s)
	}
	return subs, nil
}

func filepathBase(p string) string {
	if i := strings.LastIndexAny(p, `/\`); i >= 0 {
		return p[i+1:]
	}
	return p
}

// CommitDetail 返回单个提交详情（含 numstat）。
func CommitDetail(ctx context.Context, path, sha string) (*model.Commit, []model.CommitStat, error) {
	if err := ValidateName(strings.TrimPrefix(sha, "refs/")); err != nil && !isRevSpec(sha) {
		return nil, nil, err
	}
	out, _, err := Run(ctx, path, "show", "--no-ext-diff", "--no-color",
		"--pretty=format:"+logFormat, "--numstat", "-z", sha)
	if err != nil {
		return nil, nil, err
	}
	// show --numstat -z 用 NUL 分隔路径，这里简化处理
	parts := strings.SplitN(out, recordSep, 2)
	commits := parseLog(parts[0])
	if len(commits) == 0 {
		return nil, nil, fmt.Errorf("无法解析提交 %s", sha)
	}
	c := commits[0]
	stats := make([]model.CommitStat, 0)
	if len(parts) > 1 {
		body := strings.Trim(parts[1], "\x00")
		for _, line := range strings.Split(body, "\n") {
			line = strings.Trim(line, "\x00")
			if line == "" {
				continue
			}
			f := strings.Split(line, "\t")
			if len(f) < 3 {
				continue
			}
			add, _ := strconv.Atoi(f[0])
			del, _ := strconv.Atoi(f[1])
			stats = append(stats, model.CommitStat{Path: f[2], Additions: add, Deletions: del})
		}
	}
	return &c, stats, nil
}

// Tree 返回某个 rev 下的文件树（递归）。
func Tree(ctx context.Context, path, rev, prefix string) ([]model.TreeEntry, error) {
	if rev == "" {
		rev = "HEAD"
	}
	if !isRevSpec(rev) {
		if err := ValidateName(rev); err != nil {
			return nil, err
		}
	}
	out, _, err := Run(ctx, path, "ls-tree", "-r", "-z", "--long", rev)
	if err != nil {
		return nil, err
	}
	entries := make([]model.TreeEntry, 0)
	for _, rec := range strings.Split(out, "\x00") {
		if rec == "" {
			continue
		}
		// "100644 blob <hash> <size>\t<path>"
		tab := strings.Index(rec, "\t")
		if tab < 0 {
			continue
		}
		meta := strings.Fields(rec[:tab])
		if len(meta) < 4 {
			continue
		}
		fullPath := rec[tab+1:]
		if prefix != "" {
			if !strings.HasPrefix(fullPath, prefix+"/") {
				continue
			}
			fullPath = strings.TrimPrefix(fullPath, prefix+"/")
		}
		if fullPath == "" || strings.Contains(fullPath, "/") {
			// 只返回当前目录下的直接条目
			continue
		}
		typ := meta[1]
		if typ == "commit" {
			typ = "submodule"
		}
		var size int64
		fmt.Sscanf(meta[3], "%d", &size)
		entries = append(entries, model.TreeEntry{
			Path: rec[tab+1:],
			Name: fullPath,
			Type: typ,
			Mode: meta[0],
			Size: size,
			Hash: meta[2],
		})
	}
	return entries, nil
}

// FileContent 返回某个 rev 下的文件内容。
func FileContent(ctx context.Context, path, rev, filePath string) ([]byte, string, error) {
	if err := ValidatePath(filePath); err != nil {
		return nil, "", err
	}
	if rev == "" {
		rev = "HEAD"
	}
	out, _, err := RunBytes(ctx, path, "show", rev+":"+filePath)
	if err != nil {
		return nil, "", err
	}
	ext := strings.ToLower(filepathExt(filePath))
	return out, ext, nil
}

func filepathExt(p string) string {
	i := strings.LastIndex(p, ".")
	if i < 0 {
		return ""
	}
	return p[i:]
}
