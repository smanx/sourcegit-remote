package api

import (
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	"sourcegit-remote/internal/git"
	"sourcegit-remote/internal/model"
)

func (s *Server) searchCommits(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	method := git.SearchMethod(c.DefaultQuery("method", "message"))
	q := c.Query("q")
	if q == "" {
		writeJSON(c, http.StatusOK, []model.Commit{})
		return
	}
	limit, _ := strconv.Atoi(c.DefaultQuery("limit", "200"))
	commits, err := git.SearchCommits(c.Request.Context(), repo.AbsPath, method, q, limit)
	if err != nil {
		internalError(c, err)
		return
	}
	writeJSON(c, http.StatusOK, commits)
}

func (s *Server) commitSignature(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	info, err := git.CommitSignature(c.Request.Context(), repo.AbsPath, c.Param("sha"))
	if err != nil {
		internalError(c, err)
		return
	}
	writeJSON(c, http.StatusOK, info)
}

func (s *Server) refsContains(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	sha := c.Query("sha")
	if sha == "" {
		badRequest(c, "缺少 sha 参数")
		return
	}
	refs, err := git.RefsContains(c.Request.Context(), repo.AbsPath, sha)
	if err != nil {
		internalError(c, err)
		return
	}
	writeJSON(c, http.StatusOK, refs)
}

// dirHistory 返回目录的提交历史（git log -- <dir>）。
// bisectState 返回 git bisect 的当前状态（对应原项目 Histories.UpdateBisectInfo）。
func (s *Server) bisectState(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok { return }
	gitDir, _, err := git.Run(c.Request.Context(), repo.AbsPath, "rev-parse", "--git-dir")
	if err != nil { internalError(c, err); return }
	gd := strings.TrimSpace(gitDir)
	if !filepath.IsAbs(gd) { gd = filepath.Join(repo.AbsPath, gd) }

	state := "none"
	head := ""
	if _, err := os.Stat(filepath.Join(gd, "BISECT_START")); err == nil {
		headB, _ := os.ReadFile(filepath.Join(gd, "BISECT_START"))
		head = strings.TrimSpace(string(headB))
		bads, goods, skips := 0, 0, 0
		bisectDir := filepath.Join(gd, "refs", "bisect")
		if entries, err := os.ReadDir(bisectDir); err == nil {
			for _, e := range entries {
				name := e.Name()
				if strings.HasPrefix(name, "bad") {
					bads++
				} else if strings.HasPrefix(name, "good") {
					goods++
				} else if strings.HasPrefix(name, "skip") {
					skips++
				}
			}
		}
		if bads == 0 {
			state = "waiting-first-bad"
		} else if goods == 0 {
			state = "waiting-first-good"
		} else {
			state = "waiting-mark"
		}
		_ = skips
	}
	writeJSON(c, http.StatusOK, gin.H{"state": state, "head": head})
}

func (s *Server) dirHistory(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok { return }
	dir := c.Query("path")
	if dir == "" { badRequest(c, "缺少 path 参数"); return }
	limit := 500
	out, _, err := git.Run(c.Request.Context(), repo.AbsPath, "log", "--no-show-signature",
		"--date-order", "-n", strconv.Itoa(limit),
		"--format=%H%x1f%an%x1f%ae%x1f%aI%x1f%s", "--", dir)
	if err != nil { internalError(c, err); return }
	commits := make([]model.Commit, 0)
	for _, rec := range strings.Split(out, "\x1e") {
		for _, line := range strings.Split(rec, "\n") {
			line = strings.TrimSpace(line)
			if line == "" { continue }
			f := strings.Split(line, "\x1f")
			if len(f) < 5 { continue }
			commits = append(commits, model.Commit{
				SHA: strings.TrimSpace(f[0]),
				Author: model.Signature{Name: strings.TrimSpace(f[1]), Email: strings.TrimSpace(f[2]), Time: strings.TrimSpace(f[3])},
				Subject: strings.TrimSpace(f[4]),
			})
		}
	}
	writeJSON(c, http.StatusOK, commits)
}

func (s *Server) fileHistory(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	path := c.Query("path")
	if path == "" {
		badRequest(c, "缺少 path 参数")
		return
	}
	versions, err := git.FileHistory(c.Request.Context(), repo.AbsPath, path, c.Query("rev"))
	if err != nil {
		internalError(c, err)
		return
	}
	writeJSON(c, http.StatusOK, versions)
}

func (s *Server) issueTrackers(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	trackers, err := git.IssueTrackers(c.Request.Context(), repo.AbsPath)
	if err != nil {
		internalError(c, err)
		return
	}
	writeJSON(c, http.StatusOK, trackers)
}
