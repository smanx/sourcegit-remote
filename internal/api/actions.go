package api

import (
	"context"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"sourcegit-remote/internal/git"
)

// initRepo 初始化新仓库（对应原项目 Init）。
func (s *Server) initRepo(c *gin.Context) {
	var req struct {
		Path string `json:"path" binding:"required"`
		Bare bool   `json:"bare"`
	}
	if err := c.ShouldBindJSON(&req); err != nil { badRequest(c, "请求格式错误"); return }
	abs, err := normalizeAbsPath(req.Path)
	if err != nil { badRequest(c, err.Error()); return }
	if err := git.Init(c.Request.Context(), abs, req.Bare); err != nil {
		internalError(c, err); return
	}
	s.audit(c, "repo.init", "", req.Path)
	c.JSON(http.StatusOK, gin.H{"ok": true, "path": abs})
}

// gcRepo 回收垃圾对象。
func (s *Server) gcRepo(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	s.withLock(c, repo.ID, "gc", "", func(ctx context.Context) error {
		return git.GC(ctx, repo.AbsPath)
	})
}

// removeFiles 从工作区和索引删除文件。
func (s *Server) removeFiles(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	var req struct {
		Files  []string `json:"files" binding:"required"`
		Cached bool     `json:"cached"`
	}
	if err := c.ShouldBindJSON(&req); err != nil { badRequest(c, "请求格式错误"); return }
	s.withLock(c, repo.ID, "remove", "", func(ctx context.Context) error {
		return git.RemoveFiles(ctx, repo.AbsPath, req.Files, req.Cached)
	})
}

// moveFile 重命名/移动文件。
func (s *Server) moveFile(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	var req struct {
		Old   string `json:"old" binding:"required"`
		New   string `json:"new" binding:"required"`
		Force bool   `json:"force"`
	}
	if err := c.ShouldBindJSON(&req); err != nil { badRequest(c, "请求格式错误"); return }
	s.withLock(c, repo.ID, "move", req.Old, func(ctx context.Context) error {
		return git.MoveFile(ctx, repo.AbsPath, req.Old, req.New, req.Force)
	})
}

// restoreFromRevision 从指定 revision 恢复文件。
func (s *Server) restoreFromRevision(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	var req struct {
		Rev   string   `json:"rev" binding:"required"`
		Files []string `json:"files" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil { badRequest(c, "请求格式错误"); return }
	s.withLock(c, repo.ID, "restore", req.Rev, func(ctx context.Context) error {
		return git.RestoreFromRevision(ctx, repo.AbsPath, req.Rev, req.Files)
	})
}

// mergeBase 求最近公共祖先。
func (s *Server) mergeBase(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	rev1, rev2 := c.Query("rev1"), c.Query("rev2")
	sha, err := git.MergeBase(c.Request.Context(), repo.AbsPath, rev1, rev2)
	if err != nil { internalError(c, err); return }
	writeJSON(c, http.StatusOK, gin.H{"sha": sha})
}

// isAncestor 判断祖先关系。
func (s *Server) isAncestor(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	rev1, rev2 := c.Query("rev1"), c.Query("rev2")
	ok2, err := git.IsAncestor(c.Request.Context(), repo.AbsPath, rev1, rev2)
	if err != nil { internalError(c, err); return }
	writeJSON(c, http.StatusOK, gin.H{"result": ok2})
}

// branchExistsOnRemote 判断远程分支是否存在。
func (s *Server) branchExistsOnRemote(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	remote, branch := c.Query("remote"), c.Query("branch")
	exists, err := git.DoesBranchExistOnRemote(c.Request.Context(), repo.AbsPath, remote, branch)
	if err != nil { internalError(c, err); return }
	writeJSON(c, http.StatusOK, gin.H{"exists": exists})
}

// authors 返回去重作者列表（供筛选器使用）。
func (s *Server) authors(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	list, err := git.QueryAuthors(c.Request.Context(), repo.AbsPath)
	if err != nil { internalError(c, err); return }
	writeJSON(c, http.StatusOK, list)
}

// addToGitignore 把忽略规则写入 .gitignore 或 .git/info/exclude。
func (s *Server) addToGitignore(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	var req struct {
		Patterns  []string `json:"patterns" binding:"required"`
		LocalOnly bool     `json:"localOnly"`
	}
	if err := c.ShouldBindJSON(&req); err != nil { badRequest(c, "请求格式错误"); return }
	if err := git.AddToGitignore(c.Request.Context(), repo.AbsPath, req.Patterns, req.LocalOnly); err != nil {
		internalError(c, err); return
	}
	s.audit(c, "gitignore.add", repo.ID, strings.Join(req.Patterns, ","))
	c.JSON(http.StatusOK, gin.H{"ok": true})
}
