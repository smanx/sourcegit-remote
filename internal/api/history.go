package api

import (
	"net/http"
	"strconv"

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
