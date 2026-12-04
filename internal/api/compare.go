package api

import (
	"context"
	"net/http"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	"sourcegit-remote/internal/git"
	"sourcegit-remote/internal/model"
)

// CompareChange 比较结果中的一个文件变更。
type CompareChange struct {
	Path        string `json:"path"`
	OldPath     string `json:"oldPath,omitempty"`
	Index       string `json:"index"`
	Worktree    string `json:"worktree"`
	Status      string `json:"status"` // M | A | D | T | R | C
}

func (s *Server) compareChanges(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok { return }
	base := c.Query("base") // 空表示工作区
	to := c.Query("to")
	if to == "" { badRequest(c, "缺少 to 参数"); return }
	path := c.Query("path")

	args := []string{"diff", "--name-status"}
	if base == "" { args = append(args, "-R") } else { args = append(args, base) }
	args = append(args, to)
	if path != "" { args = append(args, "--", path) }

	out, _, err := git.Run(c.Request.Context(), repo.AbsPath, args...)
	if err != nil { internalError(c, err); return }
	changes := make([]CompareChange, 0)
	for _, line := range git.SplitLines(out) {
		f := strings.Split(line, "\t")
		if len(f) < 2 { continue }
		code := strings.TrimSpace(f[0])
		ch := CompareChange{Index: code, Worktree: " ", Status: code}
		p := f[len(f)-1]
		if (strings.HasPrefix(code, "R") || strings.HasPrefix(code, "C")) && len(f) >= 3 {
			ch.OldPath = f[1]
			ch.Path = f[2]
		} else {
			ch.Path = p
		}
		changes = append(changes, ch)
	}
	writeJSON(c, http.StatusOK, changes)
}

func (s *Server) compareCommits(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok { return }
	base, to := c.Query("base"), c.Query("to")
	if base == "" || to == "" { badRequest(c, "缺少 base/to 参数"); return }
	limit, _ := strconv.Atoi(c.DefaultQuery("limit", "200"))

	// 左独有 / 右独有
	left, err := pickable(c.Request.Context(), repo.AbsPath, to, base, limit)
	if err != nil { internalError(c, err); return }
	right, err := pickable(c.Request.Context(), repo.AbsPath, base, to, limit)
	if err != nil { internalError(c, err); return }
	writeJSON(c, http.StatusOK, gin.H{"leftOnly": left, "rightOnly": right})
}

func pickable(ctx context.Context, path, base, target string, limit int) ([]model.Commit, error) {
	args := []string{"log", "--topo-order", "--cherry-pick", "--right-only", "--no-merges",
		"--no-show-signature", "-n", strconv.Itoa(limit),
		"--format=%H%x1f%P%x1f%an%x1f%ae%x1f%aI%x1f%s",
		base + "..." + target}
	out, _, err := git.Run(ctx, path, args...)
	if err != nil { return []model.Commit{}, err }
	commits := make([]model.Commit, 0)
	for _, line := range git.SplitLines(out) {
		f := strings.Split(line, "\x1f")
		if len(f) < 6 { continue }
		parents := []string{}
		if strings.TrimSpace(f[1]) != "" { parents = strings.Fields(f[1]) }
		commits = append(commits, model.Commit{
			SHA: strings.TrimSpace(f[0]), Parents: parents,
			Author: model.Signature{Name: strings.TrimSpace(f[2]), Email: strings.TrimSpace(f[3]), Time: strings.TrimSpace(f[4])},
			Subject: strings.TrimSpace(f[5]),
		})
	}
	return commits, nil
}
