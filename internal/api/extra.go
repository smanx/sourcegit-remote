package api

import (
	"context"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"sourcegit-remote/internal/git"
)

type extraReq struct {
	Value     string   `json:"value"`
	File      string   `json:"file"`
	Rev       string   `json:"rev"`
	Action    string   `json:"action"`
	Extra     string   `json:"extra"`
	Whitespace string  `json:"whitespace"`
	Paths     []string `json:"paths"`
	Assumе    bool     `json:"assume"`
	Force     bool     `json:"force"`
}

func (s *Server) am(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	var req extraReq
	if err := c.ShouldBindJSON(&req); err != nil { badRequest(c, "请求格式错误"); return }
	s.withLock(c, repo.ID, "am", req.Value, func(ctx context.Context) error {
		return git.Am(ctx, repo.AbsPath, req.Value, req.Whitespace, req.Extra,
			req.Action == "continue", req.Action == "skip", req.Action == "abort")
	})
}

func (s *Server) formatPatch(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	var req extraReq
	if err := c.ShouldBindJSON(&req); err != nil { badRequest(c, "请求格式错误"); return }
	target := req.Value
	if !isAbs(target) { target = repo.AbsPath + "/" + target }
	if err := git.FormatPatch(c.Request.Context(), repo.AbsPath, req.Rev, target); err != nil { internalError(c, err); return }
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func isAbs(p string) bool { return len(p) > 0 && (p[0] == '/' || (len(p) > 2 && p[1] == ':')) }

func (s *Server) savePatch(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	var req extraReq
	if err := c.ShouldBindJSON(&req); err != nil { badRequest(c, "请求格式错误"); return }
	target := req.Value
	if !isAbs(target) { target = repo.AbsPath + "/" + target }
	if err := git.SaveChangesAsPatch(c.Request.Context(), repo.AbsPath, target, req.Action == "staged", req.Paths); err != nil {
		internalError(c, err); return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (s *Server) saveStashPatch(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	var req struct { Index int `json:"index"`; Value string `json:"value"` }
	if err := c.ShouldBindJSON(&req); err != nil { badRequest(c, "请求格式错误"); return }
	target := req.Value
	if !isAbs(target) { target = repo.AbsPath + "/" + target }
	if err := git.SaveStashPatch(c.Request.Context(), repo.AbsPath, req.Index, target); err != nil {
		internalError(c, err); return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (s *Server) archive(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	var req extraReq
	if err := c.ShouldBindJSON(&req); err != nil { badRequest(c, "请求格式错误"); return }
	target := req.Value
	if !isAbs(target) { target = repo.AbsPath + "/" + target }
	if err := git.Archive(c.Request.Context(), repo.AbsPath, req.Rev, target, req.Extra); err != nil {
		internalError(c, err); return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (s *Server) bisect(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	var req extraReq
	if err := c.ShouldBindJSON(&req); err != nil { badRequest(c, "请求格式错误"); return }
	out, err := git.Bisect(c.Request.Context(), repo.AbsPath, req.Action)
	if err != nil { internalError(c, err); return }
	c.JSON(http.StatusOK, gin.H{"output": out})
}

func (s *Server) configList(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	cfg, err := git.ConfigList(c.Request.Context(), repo.AbsPath)
	if err != nil { internalError(c, err); return }
	writeJSON(c, http.StatusOK, cfg)
}

// globalConfigList 读取全局 git config（设置页用户身份等）。
func (s *Server) globalConfigList(c *gin.Context) {
	cfg, err := git.GlobalConfigList(c.Request.Context())
	if err != nil { internalError(c, err); return }
	writeJSON(c, http.StatusOK, cfg)
}

// globalConfigSet 写入/删除全局 git config 键值。
func (s *Server) globalConfigSet(c *gin.Context) {
	var req struct {
		Key   string `json:"key" binding:"required"`
		Value string `json:"value"`
	}
	if err := c.ShouldBindJSON(&req); err != nil { badRequest(c, "请求格式错误"); return }
	if err := git.ConfigSet(c.Request.Context(), "", req.Key, req.Value, true); err != nil {
		internalError(c, err); return
	}
	s.audit(c, "config.global.set", "", req.Key)
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (s *Server) configSet(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	var req struct { Key string `json:"key" binding:"required"`; Value string `json:"value"` }
	if err := c.ShouldBindJSON(&req); err != nil { badRequest(c, "请求格式错误"); return }
	s.withLock(c, repo.ID, "config", req.Key, func(ctx context.Context) error {
		return git.ConfigSet(ctx, repo.AbsPath, req.Key, req.Value, false)
	})
}

func (s *Server) assumeUnchanged(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	var req extraReq
	if err := c.ShouldBindJSON(&req); err != nil { badRequest(c, "请求格式错误"); return }
	s.withLock(c, repo.ID, "assumeUnchanged", req.File, func(ctx context.Context) error {
		return git.AssumeUnchanged(ctx, repo.AbsPath, req.File, req.Assumе)
	})
}

func (s *Server) assumeUnchangedFiles(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	files, err := git.AssumeUnchangedFiles(c.Request.Context(), repo.AbsPath)
	if err != nil { internalError(c, err); return }
	writeJSON(c, http.StatusOK, files)
}

func (s *Server) lfs(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	var req extraReq
	if err := c.ShouldBindJSON(&req); err != nil { badRequest(c, "请求格式错误"); return }
	args := []string{}
	if req.Extra != "" { args = append(args, req.Extra) }
	if req.Value != "" { args = append(args, req.Value) }
	_, err := git.LFS(c.Request.Context(), repo.AbsPath, req.Action, args...)
	if err != nil { internalError(c, err); return }
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (s *Server) mergeTree(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	var req struct { Ours string `json:"ours" binding:"required"`; Theirs string `json:"theirs" binding:"required"` }
	if err := c.ShouldBindJSON(&req); err != nil { badRequest(c, "请求格式错误"); return }
	code, out, err := git.MergeTreeCheck(c.Request.Context(), repo.AbsPath, req.Ours, req.Theirs)
	if err != nil { internalError(c, err); return }
	c.JSON(http.StatusOK, gin.H{"code": code, "output": out})
}

func (s *Server) gitflowConfig(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	cfg, err := git.GitFlowConfig(c.Request.Context(), repo.AbsPath)
	if err != nil { internalError(c, err); return }
	writeJSON(c, http.StatusOK, cfg)
}

func (s *Server) gitflowInit(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	var req struct {
		Production string `json:"production" binding:"required"`
		Develop string `json:"develop" binding:"required"`
		Feature string `json:"feature"`
		Release string `json:"release"`
		Hotfix string `json:"hotfix"`
	}
	if err := c.ShouldBindJSON(&req); err != nil { badRequest(c, "请求格式错误"); return }
	s.withLock(c, repo.ID, "gitflow.init", req.Production, func(ctx context.Context) error {
		return git.GitFlowInit(ctx, repo.AbsPath, req.Production, req.Develop, req.Feature, req.Release, req.Hotfix)
	})
}

func (s *Server) gitflowAction(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	var req struct {
		Kind string `json:"kind" binding:"required"`
		Action string `json:"action" binding:"required"`
		Name string `json:"name"`
		Base string `json:"base"`
		Rebase bool `json:"rebase"`
		Squash bool `json:"squash"`
		Keep bool `json:"keep"`
	}
	if err := c.ShouldBindJSON(&req); err != nil { badRequest(c, "请求格式错误"); return }
	s.withLock(c, repo.ID, "gitflow."+req.Kind, req.Name, func(ctx context.Context) error {
		return git.GitFlowAction(ctx, repo.AbsPath, req.Kind, req.Action, req.Name, req.Base, req.Rebase, req.Squash, req.Keep)
	})
}

func (s *Server) fetchInto(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	var req struct { Remote string `json:"remote" binding:"required"`; RemoteBranch string `json:"remoteBranch" binding:"required"`; LocalBranch string `json:"localBranch" binding:"required"` }
	if err := c.ShouldBindJSON(&req); err != nil { badRequest(c, "请求格式错误"); return }
	s.withLock(c, repo.ID, "fetch.into", req.LocalBranch, func(ctx context.Context) error {
		return git.FetchInto(ctx, repo.AbsPath, req.Remote, req.RemoteBranch, req.LocalBranch)
	})
}

func (s *Server) checkoutDetach(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	var req extraReq
	if err := c.ShouldBindJSON(&req); err != nil { badRequest(c, "请求格式错误"); return }
	s.withLock(c, repo.ID, "checkout.detach", req.Value, func(ctx context.Context) error {
		return git.CheckoutDetach(ctx, repo.AbsPath, req.Value, req.Force)
	})
}

func (s *Server) checkoutSide(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	var req struct { Files []string `json:"files" binding:"required"`; Ours bool `json:"ours"` }
	if err := c.ShouldBindJSON(&req); err != nil { badRequest(c, "请求格式错误"); return }
	s.withLock(c, repo.ID, "checkout.side", strings.Join(req.Files, ","), func(ctx context.Context) error {
		return git.CheckoutSide(ctx, repo.AbsPath, req.Files, req.Ours)
	})
}

func (s *Server) stashBranch(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	var req struct { Name string `json:"name" binding:"required"`; Index int `json:"index"` }
	if err := c.ShouldBindJSON(&req); err != nil { badRequest(c, "请求格式错误"); return }
	s.withLock(c, repo.ID, "stash.branch", req.Name, func(ctx context.Context) error {
		return git.StashBranch(ctx, repo.AbsPath, req.Name, req.Index)
	})
}

func (s *Server) stashClear(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	s.withLock(c, repo.ID, "stash.clear", "", func(ctx context.Context) error {
		return git.StashClear(ctx, repo.AbsPath)
	})
}

func (s *Server) pushTags(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	remote := c.Query("remote")
	if remote == "" { remote = "origin" }
	s.withLock(c, repo.ID, "push.tags", remote, func(ctx context.Context) error {
		return git.PushTags(ctx, repo.AbsPath, remote, s.progressReporter(repo.ID, "push"))
	})
}

func (s *Server) deleteRemoteBranch(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	remote, branch := c.Query("remote"), c.Query("branch")
	if remote == "" { remote = "origin" }
	s.withLock(c, repo.ID, "branch.delete.remote", branch, func(ctx context.Context) error {
		return git.DeleteRemoteBranch(ctx, repo.AbsPath, remote, branch, s.progressReporter(repo.ID, "push"))
	})
}

func (s *Server) replay(c *gin.Context) {
	repo, ok := s.repoOr404(c); if !ok { return }
	var req extraReq
	if err := c.ShouldBindJSON(&req); err != nil { badRequest(c, "请求格式错误"); return }
	out, err := git.Replay(c.Request.Context(), repo.AbsPath, req.Value, req.Rev)
	if err != nil { internalError(c, err); return }
	c.JSON(http.StatusOK, gin.H{"output": out})
}
