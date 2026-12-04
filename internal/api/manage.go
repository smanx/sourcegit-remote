package api

import (
	"context"
	"net/http"
	"path/filepath"

	"github.com/gin-gonic/gin"
	"sourcegit-remote/internal/git"
	"sourcegit-remote/internal/model"
)

// ---------- 远程 ----------

type remoteReq struct {
	Name    string `json:"name" binding:"required"`
	URL     string `json:"url"`
	NewName string `json:"newName"`
	Push    bool   `json:"push"`
	Delete  bool   `json:"delete"`
}

func (s *Server) remoteAdd(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	var req remoteReq
	if err := c.ShouldBindJSON(&req); err != nil { badRequest(c, "请求格式错误"); return }
	s.withLock(c, repo.ID, "remote.add", req.Name, func(ctx context.Context) error {
		return git.RemoteAdd(ctx, repo.AbsPath, req.Name, req.URL)
	})
}

func (s *Server) remoteRemove(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	name := c.Query("name")
	s.withLock(c, repo.ID, "remote.remove", name, func(ctx context.Context) error {
		return git.RemoteRemove(ctx, repo.AbsPath, name)
	})
}

func (s *Server) remoteRename(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	var req remoteReq
	if err := c.ShouldBindJSON(&req); err != nil { badRequest(c, "请求格式错误"); return }
	s.withLock(c, repo.ID, "remote.rename", req.Name+"->"+req.NewName, func(ctx context.Context) error {
		return git.RemoteRename(ctx, repo.AbsPath, req.Name, req.NewName)
	})
}

func (s *Server) remotePrune(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	name := c.Query("name")
	s.withLock(c, repo.ID, "remote.prune", name, func(ctx context.Context) error {
		return git.RemotePrune(ctx, repo.AbsPath, name)
	})
}

func (s *Server) remoteSetURL(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	var req remoteReq
	if err := c.ShouldBindJSON(&req); err != nil { badRequest(c, "请求格式错误"); return }
	s.withLock(c, repo.ID, "remote.setURL", req.Name, func(ctx context.Context) error {
		return git.RemoteSetURL(ctx, repo.AbsPath, req.Name, req.URL, req.Push, req.Delete)
	})
}

// ---------- 分支增强 ----------

type renameBranchReq struct { OldName string `json:"oldName" binding:"required"`; NewName string `json:"newName" binding:"required"` }
func (s *Server) renameBranch(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	var req renameBranchReq
	if err := c.ShouldBindJSON(&req); err != nil { badRequest(c, "请求格式错误"); return }
	s.withLock(c, repo.ID, "branch.rename", req.OldName+"->"+req.NewName, func(ctx context.Context) error {
		return git.BranchRename(ctx, repo.AbsPath, req.OldName, req.NewName)
	})
}

type upstreamReq struct { Name string `json:"name" binding:"required"`; Upstream string `json:"upstream"` }
func (s *Server) setUpstream(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	var req upstreamReq
	if err := c.ShouldBindJSON(&req); err != nil { badRequest(c, "请求格式错误"); return }
	s.withLock(c, repo.ID, "branch.upstream", req.Name, func(ctx context.Context) error {
		return git.BranchSetUpstream(ctx, repo.AbsPath, req.Name, req.Upstream)
	})
}

// ---------- 子模块 ----------

type submoduleReq struct {
	Name string `json:"name" binding:"required"`
	URL  string `json:"url"`
	Path string `json:"path"`
	Branch string `json:"branch"`
}
func (s *Server) submoduleAdd(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	var req submoduleReq
	if err := c.ShouldBindJSON(&req); err != nil { badRequest(c, "请求格式错误"); return }
	s.withLock(c, repo.ID, "submodule.add", req.URL, func(ctx context.Context) error {
		return git.SubmoduleAdd(ctx, repo.AbsPath, req.URL, req.Path, req.Branch)
	})
}
func (s *Server) submoduleRemove(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	name := c.Query("name")
	s.withLock(c, repo.ID, "submodule.remove", name, func(ctx context.Context) error {
		return git.SubmoduleRemove(ctx, repo.AbsPath, name)
	})
}
func (s *Server) submoduleSetURL(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	var req submoduleReq
	if err := c.ShouldBindJSON(&req); err != nil { badRequest(c, "请求格式错误"); return }
	s.withLock(c, repo.ID, "submodule.setURL", req.Name, func(ctx context.Context) error {
		return git.SubmoduleSetURL(ctx, repo.AbsPath, req.Name, req.URL)
	})
}
func (s *Server) submoduleSetBranch(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	var req submoduleReq
	if err := c.ShouldBindJSON(&req); err != nil { badRequest(c, "请求格式错误"); return }
	s.withLock(c, repo.ID, "submodule.setBranch", req.Name, func(ctx context.Context) error {
		return git.SubmoduleSetBranch(ctx, repo.AbsPath, req.Name, req.Branch)
	})
}

// submoduleDeinit 反初始化子模块（对应原项目 DeinitSubmodule）。
func (s *Server) submoduleDeinit(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	name := c.Query("name")
	force := c.Query("force") == "1"
	s.withLock(c, repo.ID, "submodule.deinit", name, func(ctx context.Context) error {
		return git.SubmoduleDeinit(ctx, repo.AbsPath, name, force)
	})
}

// ---------- Worktree ----------

func (s *Server) worktrees(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	list, err := git.Worktrees(c.Request.Context(), repo.AbsPath)
	if err != nil { internalError(c, err); return }
	writeJSON(c, http.StatusOK, list)
}

type worktreeReq struct {
	Path string `json:"path" binding:"required"`
	Branch string `json:"branch"`
	Force bool `json:"force"`
}
func (s *Server) worktreeAdd(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	var req worktreeReq
	if err := c.ShouldBindJSON(&req); err != nil { badRequest(c, "请求格式错误"); return }
	target := req.Path
	if !filepath.IsAbs(target) { target = filepath.Join(repo.AbsPath, target) }
	s.withLock(c, repo.ID, "worktree.add", target, func(ctx context.Context) error {
		return git.WorktreeAdd(ctx, repo.AbsPath, target, req.Branch, req.Force)
	})
}
func (s *Server) worktreeRemove(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	target := c.Query("path")
	force := c.Query("force") == "1"
	s.withLock(c, repo.ID, "worktree.remove", target, func(ctx context.Context) error {
		return git.WorktreeRemove(ctx, repo.AbsPath, target, force)
	})
}
func (s *Server) worktreePrune(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	s.withLock(c, repo.ID, "worktree.prune", "", func(ctx context.Context) error {
		return git.WorktreePrune(ctx, repo.AbsPath)
	})
}
func (s *Server) worktreeLock(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	target := c.Query("path")
	lock := c.Query("lock") == "1"
	s.withLock(c, repo.ID, "worktree.lock", target, func(ctx context.Context) error {
		return git.WorktreeLock(ctx, repo.AbsPath, target, lock)
	})
}

// ---------- 仓库设置 ----------

func (s *Server) getSettings(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	settings := git.RepoSettings{
		DefaultRemote: s.Store.Setting(repo.ID+".defaultRemote", "origin"),
		PreferredMergeMode: s.Store.Setting(repo.ID+".mergeMode", "merge"),
	}
	writeJSON(c, http.StatusOK, settings)
}
func (s *Server) putSettings(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	var settings git.RepoSettings
	if err := c.ShouldBindJSON(&settings); err != nil { badRequest(c, "请求格式错误"); return }
	s.Store.SetSetting(repo.ID+".defaultRemote", settings.DefaultRemote)
	s.Store.SetSetting(repo.ID+".mergeMode", settings.PreferredMergeMode)
	s.audit(c, "settings.save", repo.ID, "")
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// unused import guard
var _ = model.Repo{}
