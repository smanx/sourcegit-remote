package api

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	"sourcegit-remote/internal/git"
	"sourcegit-remote/internal/model"
)

// ---------- 读 ----------

func (s *Server) repoStatus(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	st, err := git.Status(c.Request.Context(), repo.AbsPath)
	if err != nil {
		internalError(c, err)
		return
	}
	writeJSON(c, http.StatusOK, st)
}

func (s *Server) repoLog(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	limit, _ := strconv.Atoi(c.DefaultQuery("limit", "200"))
	offset, _ := strconv.Atoi(c.Query("offset"))
	opt := git.LogOptions{
		Rev:         c.Query("rev"),
		Limit:       limit,
		Offset:      offset,
		All:         c.Query("all") == "1",
		FirstParent: c.Query("firstParent") == "1",
	}
	if paths := c.QueryArray("path"); len(paths) > 0 {
		opt.Paths = paths
	}
	commits, err := git.Log(c.Request.Context(), repo.AbsPath, opt)
	if err != nil {
		internalError(c, err)
		return
	}
	writeJSON(c, http.StatusOK, commits)
}

func (s *Server) commitDetail(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	commit, stats, err := git.CommitDetail(c.Request.Context(), repo.AbsPath, c.Param("sha"))
	if err != nil {
		internalError(c, err)
		return
	}
	writeJSON(c, http.StatusOK, gin.H{"commit": commit, "stats": stats})
}

func (s *Server) repoDiff(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	contextLines, _ := strconv.Atoi(c.DefaultQuery("context", "3"))
	opt := git.DiffOptions{
		Kind:              c.DefaultQuery("kind", "unstaged"),
		Rev:               c.Query("rev"),
		Rev2:              c.Query("rev2"),
		Paths:             c.QueryArray("path"),
		Context:           contextLines,
		IgnoreSpaceChange: c.Query("ignoreSpaceChange") == "1",
		IgnoreBlankLines:  c.Query("ignoreBlankLines") == "1",
		IgnoreCRAtEOL:     c.Query("ignoreCRAtEOL") == "1",
		FullFile:          c.Query("full") == "1",
	}
	result, err := git.Diff(c.Request.Context(), repo.AbsPath, opt)
	if err != nil {
		internalError(c, err)
		return
	}
	writeJSON(c, http.StatusOK, result)
}

func (s *Server) repoBlame(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	p := c.Query("path")
	if p == "" {
		badRequest(c, "缺少 path 参数")
		return
	}
	lines, err := git.Blame(c.Request.Context(), repo.AbsPath, c.Query("rev"), p, c.Query("ignoreWhitespace") == "1")
	if err != nil {
		internalError(c, err)
		return
	}
	writeJSON(c, http.StatusOK, lines)
}

func (s *Server) branches(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	list, err := git.Branches(c.Request.Context(), repo.AbsPath)
	if err != nil {
		internalError(c, err)
		return
	}
	writeJSON(c, http.StatusOK, list)
}

func (s *Server) tags(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	list, err := git.Tags(c.Request.Context(), repo.AbsPath)
	if err != nil {
		internalError(c, err)
		return
	}
	writeJSON(c, http.StatusOK, list)
}

func (s *Server) remotes(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	list, err := git.Remotes(c.Request.Context(), repo.AbsPath)
	if err != nil {
		internalError(c, err)
		return
	}
	writeJSON(c, http.StatusOK, list)
}

func (s *Server) stashes(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	list, err := git.Stashes(c.Request.Context(), repo.AbsPath)
	if err != nil {
		internalError(c, err)
		return
	}
	writeJSON(c, http.StatusOK, list)
}

func (s *Server) submodules(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	list, err := git.Submodules(c.Request.Context(), repo.AbsPath)
	if err != nil {
		internalError(c, err)
		return
	}
	writeJSON(c, http.StatusOK, list)
}

func (s *Server) tree(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	entries, err := git.Tree(c.Request.Context(), repo.AbsPath, c.Query("rev"), c.Query("path"))
	if err != nil {
		internalError(c, err)
		return
	}
	writeJSON(c, http.StatusOK, entries)
}

func (s *Server) fileContent(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	p := c.Query("path")
	if p == "" {
		badRequest(c, "缺少 path 参数")
		return
	}
	var content []byte
	var ext string
	var err error
	if c.Query("worktree") == "1" {
		// 直接读取工作区文件（含未解决的冲突标记），供冲突编辑器使用
		target := filepath.Join(repo.AbsPath, p)
		if !git.IsInside(repo.AbsPath, target) {
			badRequest(c, "非法路径")
			return
		}
		content, err = os.ReadFile(target)
		ext = filepath.Ext(p)
	} else {
		content, ext, err = git.FileContent(c.Request.Context(), repo.AbsPath, c.Query("rev"), p)
	}
	if err != nil {
		internalError(c, err)
		return
	}
	if isTextExt(ext) {
		c.Data(http.StatusOK, "text/plain; charset=utf-8", content)
		return
	}
	if mime := imageMIME(ext); mime != "" {
		c.Data(http.StatusOK, mime, content)
		return
	}
	c.Data(http.StatusOK, "application/octet-stream", content)
}

func imageMIME(ext string) string {
	switch strings.ToLower(ext) {
	case ".png": return "image/png"
	case ".jpg", ".jpeg": return "image/jpeg"
	case ".gif": return "image/gif"
	case ".webp": return "image/webp"
	case ".bmp": return "image/bmp"
	case ".svg": return "image/svg+xml"
	case ".ico": return "image/x-icon"
	}
	return ""
}

// writeFile 写入工作区文件（用于冲突编辑器）。
func (s *Server) writeFile(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	p := c.Query("path")
	if p == "" || !git.IsInside(repo.AbsPath, filepath.Join(repo.AbsPath, p)) {
		badRequest(c, "非法路径")
		return
	}
	data, err := io.ReadAll(c.Request.Body)
	if err != nil {
		internalError(c, err)
		return
	}
	target := filepath.Join(repo.AbsPath, p)
	if err := os.WriteFile(target, data, 0o644); err != nil {
		internalError(c, err)
		return
	}
	s.audit(c, "file.write", repo.ID, p)
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func isTextExt(ext string) bool {
	textExts := map[string]bool{
		".go": true, ".js": true, ".jsx": true, ".ts": true, ".tsx": true, ".py": true,
		".java": true, ".c": true, ".cpp": true, ".h": true, ".hpp": true, ".cs": true,
		".rs": true, ".rb": true, ".php": true, ".sh": true, ".bat": true, ".ps1": true,
		".html": true, ".htm": true, ".css": true, ".scss": true, ".less": true, ".vue": true,
		".md": true, ".txt": true, ".json": true, ".yaml": true, ".yml": true, ".toml": true,
		".xml": true, ".sql": true, ".gitignore": true, ".dockerfile": true, ".ini": true,
		".conf": true, ".log": true, ".csv": true, ".gradle": true, ".kt": true, ".swift": true,
	}
	return textExts[strings.ToLower(ext)] || ext == ""
}

// ---------- 写 ----------

func (s *Server) withLock(c *gin.Context, repoID string, action string, detail string, fn func(context.Context) error) {
	unlock := s.Locks.Lock(repoID)
	defer unlock()
	if err := fn(c.Request.Context()); err != nil {
		s.hub.Broadcast(model.Progress{ID: newID(), Type: "result", RepoID: repoID, Message: action, Failed: true, Done: true})
		internalError(c, err)
		return
	}
	s.hub.Broadcast(model.Progress{ID: newID(), Type: "result", RepoID: repoID, Message: action, Done: true})
	s.audit(c, action, repoID, detail)
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

type filesRequest struct {
	Files []string `json:"files" binding:"required"`
}

func (s *Server) stage(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	var req filesRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		badRequest(c, "请求格式错误")
		return
	}
	s.withLock(c, repo.ID, "stage", strings.Join(req.Files, ", "), func(ctx context.Context) error {
		return git.Stage(ctx, repo.AbsPath, req.Files)
	})
}

func (s *Server) unstage(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	var req filesRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		badRequest(c, "请求格式错误")
		return
	}
	s.withLock(c, repo.ID, "unstage", strings.Join(req.Files, ", "), func(ctx context.Context) error {
		return git.Unstage(ctx, repo.AbsPath, req.Files)
	})
}

func (s *Server) discard(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	var req filesRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		badRequest(c, "请求格式错误")
		return
	}
	s.withLock(c, repo.ID, "discard", strings.Join(req.Files, ", "), func(ctx context.Context) error {
		return git.Discard(ctx, repo.AbsPath, req.Files)
	})
}

type applyRequest struct {
	Patch           string `json:"patch" binding:"required"`
	Reverse         bool   `json:"reverse"`
	IgnoreWhitespace bool  `json:"ignoreWhitespace"`
}

func (s *Server) applyPatch(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	var req applyRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		badRequest(c, "请求格式错误")
		return
	}
	s.withLock(c, repo.ID, "apply", "", func(ctx context.Context) error {
		return git.ApplyPatchContent(ctx, repo.AbsPath, req.Patch, req.Reverse, req.IgnoreWhitespace)
	})
}

type commitRequest struct {
	Message     string `json:"message"`
	Amend       bool   `json:"amend"`
	StageAll    bool   `json:"stageAll"`
	SignOff     bool   `json:"signOff"`
	NoVerify    bool   `json:"noVerify"`
	ResetAuthor bool   `json:"resetAuthor"`
}

func (s *Server) commit(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	var req commitRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		badRequest(c, "请求格式错误")
		return
	}
	unlock := s.Locks.Lock(repo.ID)
	defer unlock()
	sha, err := git.CommitChanges(c.Request.Context(), repo.AbsPath, req.Message, req.Amend, req.StageAll, req.SignOff, req.NoVerify, req.ResetAuthor)
	if err != nil {
		internalError(c, err)
		return
	}
	s.audit(c, "commit", repo.ID, sha[:min(12, len(sha))])
	c.JSON(http.StatusOK, gin.H{"ok": true, "sha": sha})
}

func min(a, b int) int {
	if a < b {
		return a
	}
	return b
}

type fetchRequest struct {
	Remote string `json:"remote"`
	Prune  bool   `json:"prune"`
	All    bool   `json:"all"`
}

func (s *Server) fetch(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	var req fetchRequest
	c.ShouldBindJSON(&req)
	unlock := s.Locks.Lock(repo.ID)
	defer unlock()
	progress := s.progressReporter(repo.ID, "fetch")
	if err := git.Fetch(c.Request.Context(), repo.AbsPath, req.Remote, req.Prune, req.All, progress); err != nil {
		internalError(c, err)
		return
	}
	s.audit(c, "fetch", repo.ID, req.Remote)
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

type pullRequest struct {
	Remote string `json:"remote"`
	Branch string `json:"branch"`
	Rebase bool   `json:"rebase"`
}

func (s *Server) pull(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	var req pullRequest
	c.ShouldBindJSON(&req)
	unlock := s.Locks.Lock(repo.ID)
	defer unlock()
	progress := s.progressReporter(repo.ID, "pull")
	if err := git.Pull(c.Request.Context(), repo.AbsPath, req.Remote, req.Branch, req.Rebase, progress); err != nil {
		internalError(c, err)
		return
	}
	s.audit(c, "pull", repo.ID, req.Remote+"/"+req.Branch)
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

type pushRequest struct {
	Remote         string `json:"remote"`
	Branch         string `json:"branch"`
	Force          bool   `json:"force"`
	ForceWithLease bool   `json:"forceWithLease"`
	Delete         bool   `json:"delete"`
	Tags           bool   `json:"tags"`
}

func (s *Server) push(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	var req pushRequest
	c.ShouldBindJSON(&req)
	unlock := s.Locks.Lock(repo.ID)
	defer unlock()
	progress := s.progressReporter(repo.ID, "push")
	if err := git.Push(c.Request.Context(), repo.AbsPath, req.Remote, req.Branch, req.Force, req.ForceWithLease, req.Delete, req.Tags, progress); err != nil {
		internalError(c, err)
		return
	}
	s.audit(c, "push", repo.ID, req.Remote+"/"+req.Branch)
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (s *Server) progressReporter(repoID, action string) func(string) {
	id := newID()
	return func(line string) {
		s.hub.Broadcast(model.Progress{ID: id, Type: "progress", RepoID: repoID, Message: line})
	}
}

type checkoutRequest struct {
	Ref   string `json:"ref" binding:"required"`
	Force bool   `json:"force"`
}

func (s *Server) checkout(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	var req checkoutRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		badRequest(c, "请求格式错误")
		return
	}
	s.withLock(c, repo.ID, "checkout", req.Ref, func(ctx context.Context) error {
		return git.Checkout(ctx, repo.AbsPath, req.Ref, req.Force)
	})
}

type branchRequest struct {
	Name       string `json:"name" binding:"required"`
	StartPoint string `json:"startPoint"`
	Checkout   bool   `json:"checkout"`
	Force      bool   `json:"force"`
}

func (s *Server) createBranch(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	var req branchRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		badRequest(c, "请求格式错误")
		return
	}
	s.withLock(c, repo.ID, "branch.create", req.Name, func(ctx context.Context) error {
		return git.CreateBranch(ctx, repo.AbsPath, req.Name, req.StartPoint, req.Checkout)
	})
}

func (s *Server) deleteBranch(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	name := c.Query("name")
	force := c.Query("force") == "1"
	s.withLock(c, repo.ID, "branch.delete", name, func(ctx context.Context) error {
		return git.DeleteBranch(ctx, repo.AbsPath, name, force)
	})
}

type tagRequest struct {
	Name      string `json:"name" binding:"required"`
	Target    string `json:"target"`
	Message   string `json:"message"`
	Annotated bool   `json:"annotated"`
}

func (s *Server) createTag(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	var req tagRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		badRequest(c, "请求格式错误")
		return
	}
	s.withLock(c, repo.ID, "tag.create", req.Name, func(ctx context.Context) error {
		return git.CreateTag(ctx, repo.AbsPath, req.Name, req.Target, req.Message, req.Annotated)
	})
}

func (s *Server) deleteTag(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	name := c.Query("name")
	s.withLock(c, repo.ID, "tag.delete", name, func(ctx context.Context) error {
		return git.DeleteTag(ctx, repo.AbsPath, name)
	})
}

type stashRequest struct {
	Message          string   `json:"message"`
	IncludeUntracked bool     `json:"includeUntracked"`
	Index            int      `json:"index"`
	Files            []string `json:"files"`
}

func (s *Server) stash(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	var req stashRequest
	c.ShouldBindJSON(&req)
	s.withLock(c, repo.ID, "stash.save", req.Message, func(ctx context.Context) error {
		return git.StashSave(ctx, repo.AbsPath, req.Message, req.IncludeUntracked, req.Files...)
	})
}

func (s *Server) stashApply(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	var req stashRequest
	c.ShouldBindJSON(&req)
	pop := c.Query("pop") == "1"
	action := "stash.apply"
	if pop {
		action = "stash.pop"
	}
	s.withLock(c, repo.ID, action, strconv.Itoa(req.Index), func(ctx context.Context) error {
		return git.StashApply(ctx, repo.AbsPath, req.Index, pop)
	})
}

func (s *Server) stashDrop(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	idx, _ := strconv.Atoi(c.Query("index"))
	s.withLock(c, repo.ID, "stash.drop", strconv.Itoa(idx), func(ctx context.Context) error {
		return git.StashDrop(ctx, repo.AbsPath, idx)
	})
}

type mergeRequest struct {
	Ref     string `json:"ref" binding:"required"`
	Message string `json:"message"`
	NoFF    bool   `json:"noFF"`
	Squash  bool   `json:"squash"`
}

func (s *Server) merge(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	var req mergeRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		badRequest(c, "请求格式错误")
		return
	}
	unlock := s.Locks.Lock(repo.ID)
	defer unlock()
	out, err := git.Merge(c.Request.Context(), repo.AbsPath, req.Ref, req.Message, req.NoFF, req.Squash)
	if err != nil {
		internalError(c, fmt.Errorf("%s\n%s", err.Error(), out))
		return
	}
	s.audit(c, "merge", repo.ID, req.Ref)
	c.JSON(http.StatusOK, gin.H{"ok": true, "output": out})
}

func (s *Server) mergeAbort(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	s.withLock(c, repo.ID, "merge.abort", "", func(ctx context.Context) error {
		return git.MergeAbort(ctx, repo.AbsPath)
	})
}

func (s *Server) mergeContinue(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	s.withLock(c, repo.ID, "merge.continue", "", func(ctx context.Context) error {
		return git.MergeContinue(ctx, repo.AbsPath)
	})
}

type cherryPickRequest struct {
	SHA       string `json:"sha" binding:"required"`
	NoCommit  bool   `json:"noCommit"`
	Mainline  int    `json:"mainline"`
	KeepRedundant bool `json:"keepRedundant"`
}

func (s *Server) cherryPick(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	var req cherryPickRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		badRequest(c, "请求格式错误")
		return
	}
	unlock := s.Locks.Lock(repo.ID)
	defer unlock()
	out, err := git.CherryPick(c.Request.Context(), repo.AbsPath, req.SHA, req.NoCommit)
	if err != nil {
		internalError(c, fmt.Errorf("%s\n%s", err.Error(), out))
		return
	}
	s.audit(c, "cherry-pick", repo.ID, req.SHA[:min(12, len(req.SHA))])
	c.JSON(http.StatusOK, gin.H{"ok": true, "output": out})
}

func (s *Server) revert(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	var req cherryPickRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		badRequest(c, "请求格式错误")
		return
	}
	unlock := s.Locks.Lock(repo.ID)
	defer unlock()
	out, err := git.Revert(c.Request.Context(), repo.AbsPath, req.SHA, req.NoCommit, req.Mainline)
	if err != nil {
		internalError(c, fmt.Errorf("%s\n%s", err.Error(), out))
		return
	}
	s.audit(c, "revert", repo.ID, req.SHA[:min(12, len(req.SHA))])
	c.JSON(http.StatusOK, gin.H{"ok": true, "output": out})
}

type sequenceRequest struct {
	Kind   string `json:"kind" binding:"required"` // cherry-pick | revert
	Action string `json:"action" binding:"required"` // continue | abort
}

func (s *Server) sequenceAction(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	var req sequenceRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		badRequest(c, "请求格式错误")
		return
	}
	if req.Kind != "cherry-pick" && req.Kind != "revert" {
		badRequest(c, "非法操作类型")
		return
	}
	s.withLock(c, repo.ID, req.Kind+"."+req.Action, "", func(ctx context.Context) error {
		return git.SequenceAction(ctx, repo.AbsPath, req.Kind, req.Action)
	})
}

type resetRequest struct {
	Rev  string `json:"rev" binding:"required"`
	Mode string `json:"mode"` // soft | mixed | hard | keep
}

func (s *Server) reset(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	var req resetRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		badRequest(c, "请求格式错误")
		return
	}
	s.withLock(c, repo.ID, "reset", req.Mode+" "+req.Rev, func(ctx context.Context) error {
		return git.Reset(ctx, repo.AbsPath, req.Rev, req.Mode)
	})
}

type rebaseRequest struct {
	Onto   string `json:"onto"`
	Branch string `json:"branch"`
}

func (s *Server) rebase(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	var req rebaseRequest
	c.ShouldBindJSON(&req)
	unlock := s.Locks.Lock(repo.ID)
	defer unlock()
	progress := s.progressReporter(repo.ID, "rebase")
	out, err := git.Rebase(c.Request.Context(), repo.AbsPath, req.Onto, req.Branch, progress)
	if err != nil {
		internalError(c, fmt.Errorf("%s\n%s", err.Error(), out))
		return
	}
	s.audit(c, "rebase", repo.ID, req.Onto)
	c.JSON(http.StatusOK, gin.H{"ok": true, "output": out})
}

func (s *Server) rebaseAction(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	action := c.Query("action")
	s.withLock(c, repo.ID, "rebase."+action, "", func(ctx context.Context) error {
		return git.RebaseContinue(ctx, repo.AbsPath, action)
	})
}

type cleanRequest struct {
	Directories bool `json:"directories"`
	Force       bool `json:"force"`
}

func (s *Server) clean(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	var req cleanRequest
	c.ShouldBindJSON(&req)
	s.withLock(c, repo.ID, "clean", "", func(ctx context.Context) error {
		return git.Clean(ctx, repo.AbsPath, req.Directories, req.Force)
	})
}

func (s *Server) submoduleUpdate(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok {
		return
	}
	recursive := c.Query("recursive") == "1"
	init := c.Query("init") == "1"
	s.withLock(c, repo.ID, "submodule.update", "", func(ctx context.Context) error {
		return git.SubmoduleUpdate(ctx, repo.AbsPath, recursive, init)
	})
}
