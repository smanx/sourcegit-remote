package api

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/gin-gonic/gin"
	"sourcegit-remote/internal/git"
	"sourcegit-remote/internal/model"
)

func newID() string {
	b := make([]byte, 8)
	rand.Read(b)
	return hex.EncodeToString(b)
}

func normalizeAbsPath(p string) (string, error) {
	p = strings.TrimSpace(p)
	if p == "" {
		return "", fmt.Errorf("路径不能为空")
	}
	abs, err := filepath.Abs(os.ExpandEnv(p))
	if err != nil {
		return "", err
	}
	abs, err = filepath.EvalSymlinks(abs)
	if err != nil {
		// 目录可能还不存在（clone 时），退回 Abs
		abs, _ = filepath.Abs(os.ExpandEnv(p))
	}
	return filepath.Clean(abs), nil
}

func (s *Server) listRepos(c *gin.Context) {
	repos := s.Store.Repos()
	// 刷新分支名与错误状态（并发但数量少）
	for i := range repos {
		repos[i].Branch = git.HeadBranch(c.Request.Context(), repos[i].AbsPath)
		repos[i].HasError = !git.IsGitRepo(c.Request.Context(), repos[i].AbsPath)
		if repos[i].HasError {
			repos[i].Error = "路径不是有效的 Git 仓库"
		}
	}
	writeJSON(c, http.StatusOK, repos)
}

type addRepoRequest struct {
	Path string `json:"path" binding:"required"`
	Name string `json:"name"`
}

func (s *Server) addRepo(c *gin.Context) {
	var req addRepoRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		badRequest(c, "请求格式错误")
		return
	}
	abs, err := normalizeAbsPath(req.Path)
	if err != nil {
		badRequest(c, err.Error())
		return
	}
	if !git.IsGitRepo(c.Request.Context(), abs) {
		badRequest(c, "路径不是有效的 Git 仓库")
		return
	}
	name := req.Name
	if name == "" {
		name = filepath.Base(abs)
	}
	repo := model.Repo{
		ID: newID(), Name: name, Path: req.Path, AbsPath: abs,
		Branch: git.HeadBranch(c.Request.Context(), abs),
	}
	if err := s.Store.AddRepo(repo); err != nil {
		badRequest(c, err.Error())
		return
	}
	if s.watcher != nil { _ = s.watcher.Watch(repo.ID, repo.AbsPath) }
	s.audit(c, "repo.add", repo.ID, name)
	writeJSON(c, http.StatusCreated, repo)
}

type cloneRequest struct {
	URL       string `json:"url" binding:"required"`
	Target    string `json:"target" binding:"required"`
	Name      string `json:"name"`
	Branch    string `json:"branch"`
	Depth     int    `json:"depth"`
	Recursive bool   `json:"recursive"`
}

func (s *Server) cloneRepo(c *gin.Context) {
	var req cloneRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		badRequest(c, "请求格式错误")
		return
	}
	target, err := normalizeAbsPath(req.Target)
	if err != nil {
		badRequest(c, err.Error())
		return
	}
	if _, err := os.Stat(target); err == nil {
		badRequest(c, "目标目录已存在")
		return
	}
	if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
		internalError(c, err)
		return
	}
	s.hub.Broadcast(model.Progress{ID: newID(), Type: "command", RepoID: "", Message: "clone " + req.URL})
	unlock := s.Locks.Lock("clone:" + target)
	defer unlock()
	if err := git.Clone(c.Request.Context(), req.URL, target, req.Branch, req.Depth, req.Recursive); err != nil {
		internalError(c, err)
		return
	}
	// clone 使用 --no-checkout，这里补一次 checkout 默认分支
	branch := req.Branch
	if branch == "" {
		branch = "HEAD"
	}
	_ = git.Checkout(c.Request.Context(), target, branch, false)
	name := req.Name
	if name == "" {
		name = filepath.Base(target)
	}
	repo := model.Repo{ID: newID(), Name: name, Path: target, AbsPath: target, Branch: git.HeadBranch(c.Request.Context(), target)}
	if err := s.Store.AddRepo(repo); err != nil {
		internalError(c, err)
		return
	}
	if s.watcher != nil { _ = s.watcher.Watch(repo.ID, repo.AbsPath) }
	s.audit(c, "repo.clone", repo.ID, req.URL)
	writeJSON(c, http.StatusCreated, repo)
}

func (s *Server) removeRepo(c *gin.Context) {
	id := c.Param("id")
	if err := s.Store.RemoveRepo(id); err != nil {
		badRequest(c, err.Error())
		return
	}
	s.audit(c, "repo.remove", id, "")
	c.JSON(http.StatusNoContent, nil)
}

// browseFS 列出目录，供添加仓库时选择路径。
func (s *Server) browseFS(c *gin.Context) {
	dir := c.Query("path")
	if dir == "" {
		home, _ := os.UserHomeDir()
		dir = home
	}
	abs, err := filepath.Abs(dir)
	if err != nil || !git.IsInside(abs, abs) {
		badRequest(c, "非法路径")
		return
	}
	entries, err := os.ReadDir(abs)
	if err != nil {
		badRequest(c, err.Error())
		return
	}
	type item struct {
		Name string `json:"name"`
		Path string `json:"path"`
		Dir  bool   `json:"dir"`
		Repo bool   `json:"repo"`
	}
	items := make([]item, 0)
	for _, e := range entries {
		if strings.HasPrefix(e.Name(), ".") && e.Name() != ".." {
			continue
		}
		p := filepath.Join(abs, e.Name())
		it := item{Name: e.Name(), Path: p, Dir: e.IsDir()}
		if it.Dir {
			it.Repo = git.IsGitRepo(context.Background(), p)
		}
		items = append(items, it)
	}
	sort.Slice(items, func(i, j int) bool {
		if items[i].Dir != items[j].Dir {
			return items[i].Dir
		}
		return strings.ToLower(items[i].Name) < strings.ToLower(items[j].Name)
	})
	writeJSON(c, http.StatusOK, gin.H{"path": abs, "parent": filepath.Dir(abs), "items": items})
}

func (s *Server) listCredentials(c *gin.Context) {
	writeJSON(c, http.StatusOK, s.Store.Credentials())
}

func (s *Server) addCredential(c *gin.Context) {
	var cred model.Credential
	if err := c.ShouldBindJSON(&cred); err != nil {
		badRequest(c, "请求格式错误")
		return
	}
	if cred.ID == "" {
		cred.ID = newID()
	}
	if cred.Name == "" || cred.Type == "" {
		badRequest(c, "名称和类型必填")
		return
	}
	if err := s.Store.AddCredential(cred); err != nil {
		internalError(c, err)
		return
	}
	cred.Content = ""
	cred.HasValue = true
	s.audit(c, "credential.save", cred.ID, cred.Name)
	writeJSON(c, http.StatusCreated, cred)
}

func (s *Server) removeCredential(c *gin.Context) {
	if err := s.Store.RemoveCredential(c.Param("id")); err != nil {
		badRequest(c, err.Error())
		return
	}
	c.JSON(http.StatusNoContent, nil)
}
