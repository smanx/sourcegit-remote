package api

import (
	"net/http"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	"sourcegit-remote/internal/git"
	"sourcegit-remote/internal/model"
)

// rebaseTodoList 返回可交互式变基的提交列表（基于 onto..HEAD）。
func (s *Server) rebaseTodoList(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok { return }
	onto := c.Query("onto")
	if onto == "" { onto = "HEAD~10" }
	limit := 200

	args := []string{"log", "--topo-order", "--cherry-pick", "--right-only", "--no-merges",
		"--no-show-signature", "-n", strconv.Itoa(limit),
		"--format=%H%x1f%s%x1e", onto + "..HEAD"}
	out, _, err := git.Run(c.Request.Context(), repo.AbsPath, args...)
	if err != nil { internalError(c, err); return }
	items := make([]model.Commit, 0)
	for _, rec := range strings.Split(out, "\x1e") {
		rec = strings.TrimSpace(rec)
		if rec == "" { continue }
		f := strings.Split(rec, "\x1f")
		if len(f) < 2 { continue }
		items = append(items, model.Commit{SHA: strings.TrimSpace(f[0]), Subject: strings.TrimSpace(f[1])})
	}
	writeJSON(c, http.StatusOK, items)
}

// interactiveRebase 用自定义 todo 列表执行交互式变基。
func (s *Server) interactiveRebase(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok { return }
	var req struct {
		Onto  string                 `json:"onto"`
		Items []git.RebaseTodoItem   `json:"items" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil { badRequest(c, "请求格式错误"); return }
	unlock := s.Locks.Lock(repo.ID)
	defer unlock()
	out, err := git.InteractiveRebase(c.Request.Context(), repo.AbsPath, req.Onto, req.Items,
		s.progressReporter(repo.ID, "rebase"))
	if err != nil { internalError(c, err); return }
	c.JSON(http.StatusOK, gin.H{"output": out})
}
