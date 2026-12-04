// Package api 提供 HTTP 路由与处理器。
package api

import (
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"sourcegit-remote/internal/git"
	"sourcegit-remote/internal/model"
	"sourcegit-remote/internal/store"
	"sourcegit-remote/webembed"
)

// Server 持有所有依赖。
type Server struct {
	Store    *store.Store
	Password string
	Locks    *RepoLocks
	sessions *sessionStore
	hub      *WSHub
	auditMu  sync.Mutex
	auditLog []map[string]any
	watcher  *git.Watcher
}

// Watcher 返回服务的文件监控器。
func (s *Server) Watcher() *git.Watcher { return s.watcher }

// StartWatcher 启动工作区监控；变更经 WS 广播 repo.changed 事件。
func (s *Server) StartWatcher() error {
	w, err := git.NewWatcher(func(repoID, kind string) {
		s.hub.Broadcast(model.Progress{ID: newID(), Type: "repo.changed", RepoID: repoID, Message: kind})
	})
	if err != nil { return err }
	s.watcher = w
	for _, repo := range s.Store.Repos() {
		_ = w.Watch(repo.ID, repo.AbsPath)
	}
	return nil
}

// New 创建 Server。
func New(st *store.Store) *Server {
	return &Server{
		Store:    st,
		Password: os.Getenv("SG_PASSWORD"),
		Locks:    NewRepoLocks(),
		sessions: newSessionStore(),
		hub:      NewWSHub(),
	}
}

// Router 构建路由。
func (s *Server) Router() *gin.Engine {
	gin.SetMode(gin.ReleaseMode)
	r := gin.New()
	r.Use(gin.Recovery())
	r.Use(s.securityHeaders())
	r.Use(s.authMiddleware())

	api := r.Group("/api")
	{
		api.POST("/login", s.login)
		api.POST("/logout", s.logout)
		api.GET("/me", s.me)
		api.GET("/version", s.version)
		api.GET("/fs", s.browseFS)
		api.GET("/pr-url", s.prURL)
		api.GET("/statistics", s.statistics)
		api.GET("/preferences", s.getPreferences)
		api.PUT("/preferences", s.putPreferences)
		api.POST("/ai/commit-message", s.aiCommitMessage)
		api.GET("/config/global", s.globalConfigList)
		api.PUT("/config/global", s.globalConfigSet)
		api.POST("/init", s.initRepo)

		repos := api.Group("/repos")
		{
			repos.GET("", s.listRepos)
			repos.POST("", s.addRepo)
			repos.POST("/clone", s.cloneRepo)
			repos.DELETE("/:id", s.removeRepo)

		// 远程管理（仓库级）
		repos.POST("/:id/remotes", s.remoteAdd)
		repos.PUT("/:id/remotes", s.remoteRename)
		repos.DELETE("/:id/remotes", s.remoteRemove)
		repos.POST("/:id/remotes/prune", s.remotePrune)
		repos.PATCH("/:id/remotes/url", s.remoteSetURL)

		// 子模块管理
		repos.POST("/:id/submodules/add", s.submoduleAdd)
		repos.DELETE("/:id/submodules", s.submoduleRemove)
		repos.PATCH("/:id/submodules/url", s.submoduleSetURL)
		repos.PATCH("/:id/submodules/branch", s.submoduleSetBranch)
		repos.POST("/:id/submodules/deinit", s.submoduleDeinit)

			repos.GET("/:id/status", s.repoStatus)
			repos.GET("/:id/log", s.repoLog)
			repos.GET("/:id/commits/:sha", s.commitDetail)
			repos.GET("/:id/diff", s.repoDiff)
			repos.GET("/:id/blame", s.repoBlame)
			repos.GET("/:id/branches", s.branches)
			repos.GET("/:id/tags", s.tags)
			repos.GET("/:id/remotes", s.remotes)
			repos.GET("/:id/stashes", s.stashes)
			repos.GET("/:id/submodules", s.submodules)
			repos.GET("/:id/tree", s.tree)
			repos.GET("/:id/file", s.fileContent)
			repos.PUT("/:id/file", s.writeFile)
			repos.GET("/:id/search", s.searchCommits)
			repos.GET("/:id/commits/:sha/signature", s.commitSignature)
			repos.GET("/:id/refs/contains", s.refsContains)
			repos.GET("/:id/file/history", s.fileHistory)
			repos.GET("/:id/dir/history", s.dirHistory)
			repos.GET("/:id/bisect/state", s.bisectState)
			repos.GET("/:id/issuetrackers", s.issueTrackers)
			repos.GET("/:id/statistics", s.repoStatistics)
			repos.POST("/:id/am", s.am)
			repos.POST("/:id/format-patch", s.formatPatch)
			repos.POST("/:id/save-patch", s.savePatch)
			repos.POST("/:id/save-stash-patch", s.saveStashPatch)
			repos.POST("/:id/archive", s.archive)
			repos.POST("/:id/bisect", s.bisect)
			repos.GET("/:id/config", s.configList)
			repos.PUT("/:id/config", s.configSet)
			repos.POST("/:id/assume-unchanged", s.assumeUnchanged)
			repos.GET("/:id/assume-unchanged", s.assumeUnchangedFiles)
			repos.POST("/:id/lfs", s.lfs)
			repos.POST("/:id/merge-tree", s.mergeTree)
			repos.POST("/:id/replay", s.replay)
			repos.GET("/:id/gitflow", s.gitflowConfig)
			repos.POST("/:id/gitflow/init", s.gitflowInit)
			repos.POST("/:id/gitflow/action", s.gitflowAction)
			repos.POST("/:id/fetch-into", s.fetchInto)
			repos.POST("/:id/checkout/detach", s.checkoutDetach)
			repos.POST("/:id/checkout/side", s.checkoutSide)
			repos.POST("/:id/stash/branch", s.stashBranch)
			repos.DELETE("/:id/stash/clear", s.stashClear)
			repos.POST("/:id/push/tags", s.pushTags)
			repos.DELETE("/:id/remote-branch", s.deleteRemoteBranch)
			repos.GET("/:id/compare", s.compareChanges)
			repos.GET("/:id/compare/commits", s.compareCommits)
			repos.POST("/:id/gc", s.gcRepo)
			repos.POST("/:id/remove", s.removeFiles)
			repos.POST("/:id/move", s.moveFile)
			repos.POST("/:id/restore-rev", s.restoreFromRevision)
			repos.GET("/:id/merge-base", s.mergeBase)
			repos.GET("/:id/is-ancestor", s.isAncestor)
			repos.GET("/:id/branch-exists", s.branchExistsOnRemote)
			repos.GET("/:id/authors", s.authors)
			repos.POST("/:id/gitignore", s.addToGitignore)

			repos.POST("/:id/stage", s.stage)
			repos.POST("/:id/unstage", s.unstage)
			repos.POST("/:id/discard", s.discard)
			repos.POST("/:id/apply", s.applyPatch)
			repos.POST("/:id/commit", s.commit)
			repos.POST("/:id/fetch", s.fetch)
			repos.POST("/:id/pull", s.pull)
			repos.POST("/:id/push", s.push)
			repos.POST("/:id/checkout", s.checkout)
			repos.POST("/:id/branches", s.createBranch)
			repos.DELETE("/:id/branches", s.deleteBranch)
			repos.POST("/:id/tags", s.createTag)
			repos.DELETE("/:id/tags", s.deleteTag)
			repos.POST("/:id/stash", s.stash)
			repos.POST("/:id/stash/apply", s.stashApply)
			repos.DELETE("/:id/stash", s.stashDrop)
			repos.POST("/:id/merge", s.merge)
			repos.POST("/:id/merge/abort", s.mergeAbort)
			repos.POST("/:id/merge/continue", s.mergeContinue)
			repos.POST("/:id/cherry-pick", s.cherryPick)
			repos.POST("/:id/revert", s.revert)
			repos.POST("/:id/sequence", s.sequenceAction)
			repos.POST("/:id/reset", s.reset)
			repos.POST("/:id/rebase", s.rebase)
			repos.POST("/:id/rebase/action", s.rebaseAction)
			repos.GET("/:id/rebase/todo", s.rebaseTodoList)
			repos.POST("/:id/rebase/interactive", s.interactiveRebase)
			repos.POST("/:id/clean", s.clean)
			repos.POST("/:id/submodules/update", s.submoduleUpdate)

			// P3: 分支/远程/子模块/Worktree 管理
			repos.POST("/:id/branches/rename", s.renameBranch)
			repos.POST("/:id/branches/upstream", s.setUpstream)
			repos.GET("/:id/worktrees", s.worktrees)
			repos.POST("/:id/worktrees", s.worktreeAdd)
			repos.DELETE("/:id/worktrees", s.worktreeRemove)
			repos.POST("/:id/worktrees/prune", s.worktreePrune)
			repos.POST("/:id/worktrees/lock", s.worktreeLock)
			repos.GET("/:id/settings", s.getSettings)
			repos.PUT("/:id/settings", s.putSettings)
		}

		cred := api.Group("/credentials")
		{
			cred.GET("", s.listCredentials)
			cred.POST("", s.addCredential)
			cred.DELETE("/:id", s.removeCredential)
		}

		api.GET("/audit", s.auditList)
	}

	r.GET("/ws/events", s.wsEvents)

	// 静态文件：优先磁盘 web/dist，否则用 embed
	s.registerStatic(r)
	return r
}

func (s *Server) registerStatic(r *gin.Engine) {
	dist := "webembed/dist"
	if st, err := os.Stat(dist); err == nil && st.IsDir() {
		r.NoRoute(func(c *gin.Context) {
			p := filepath.Join(dist, filepath.Clean(c.Request.URL.Path))
			if fi, err := os.Stat(p); err == nil && !fi.IsDir() {
				c.File(p)
				return
			}
			c.File(filepath.Join(dist, "index.html"))
		})
		return
	}
	sub, err := fs.Sub(webembed.FS, "dist")
	if err != nil {
		return
	}
	r.NoRoute(func(c *gin.Context) {
		p := strings.TrimPrefix(filepath.Clean(c.Request.URL.Path), "/")
		if p == "." {
			p = ""
		}
		if b, err := fs.ReadFile(sub, p); err == nil {
			ext := strings.ToLower(filepath.Ext(p))
			c.Data(http.StatusOK, mimeType(ext), b)
			return
		}
		b, err := fs.ReadFile(sub, "index.html")
		if err != nil {
			c.String(http.StatusNotFound, "前端资源未构建")
			return
		}
		c.Data(http.StatusOK, "text/html; charset=utf-8", b)
	})
}

func mimeType(ext string) string {
	switch ext {
	case ".html":
		return "text/html; charset=utf-8"
	case ".js", ".mjs":
		return "text/javascript; charset=utf-8"
	case ".css":
		return "text/css; charset=utf-8"
	case ".json":
		return "application/json; charset=utf-8"
	case ".svg":
		return "image/svg+xml"
	case ".png":
		return "image/png"
	case ".ico":
		return "image/x-icon"
	case ".woff2":
		return "font/woff2"
	default:
		return "application/octet-stream"
	}
}

func (s *Server) securityHeaders() gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Header("X-Content-Type-Options", "nosniff")
		c.Header("X-Frame-Options", "DENY")
		c.Header("Referrer-Policy", "no-referrer")
		c.Header("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ws: wss:; font-src 'self' data:")
		c.Next()
	}
}

// ---------- 鉴权 ----------

type sessionStore struct {
	mu       sync.RWMutex
	tokens   map[string]time.Time
}

func newSessionStore() *sessionStore {
	return &sessionStore{tokens: map[string]time.Time{}}
}

func (ss *sessionStore) create() string {
	b := make([]byte, 32)
	rand.Read(b)
	token := base64.RawURLEncoding.EncodeToString(b)
	ss.mu.Lock()
	ss.tokens[token] = time.Now().Add(7 * 24 * time.Hour)
	ss.mu.Unlock()
	return token
}

func (ss *sessionStore) valid(token string) bool {
	if token == "" {
		return false
	}
	ss.mu.Lock()
	exp, ok := ss.tokens[token]
	now := time.Now()
	if ok && now.After(exp) {
		delete(ss.tokens, token)
		ok = false
	}
	// 顺带清理其它过期会话（避免无限增长）
	if len(ss.tokens) > 64 {
		for k, v := range ss.tokens {
			if now.After(v) { delete(ss.tokens, k) }
		}
	}
	ss.mu.Unlock()
	return ok
}

func (ss *sessionStore) remove(token string) {
	ss.mu.Lock()
	delete(ss.tokens, token)
	ss.mu.Unlock()
}

func (s *Server) authRequired() bool { return s.Password != "" }

func (s *Server) authMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		if !s.authRequired() {
			c.Set("user", "local")
			c.Next()
			return
		}
		path := c.Request.URL.Path
		// 仅保护 API 接口；静态页面、前端资源与 WebSocket 放行，
		// 否则前端页面本身会被拦截，导致登录界面无法显示。
		if !strings.HasPrefix(path, "/api/") || path == "/api/login" {
			c.Next()
			return
		}
		token, err := c.Cookie("sg_session")
		if err != nil || !s.sessions.valid(token) {
			c.JSON(http.StatusUnauthorized, model.APIError{Error: "未登录"})
			c.Abort()
			return
		}
		// CSRF：所有写操作要求 X-CSRF-Token 与 session 一致
		method := c.Request.Method
		if method != http.MethodGet && method != http.MethodHead && method != http.MethodOptions {
			if c.GetHeader("X-CSRF-Token") != token {
				c.JSON(http.StatusForbidden, model.APIError{Error: "CSRF 校验失败"})
				c.Abort()
				return
			}
		}
		c.Set("user", "admin")
		c.Next()
	}
}

func (s *Server) setSession(c *gin.Context, token string) {
	secure := c.Request.TLS != nil || strings.EqualFold(c.GetHeader("X-Forwarded-Proto"), "https")
	c.SetSameSite(http.SameSiteLaxMode)
	c.SetCookie("sg_session", token, 7*24*3600, "/", "", secure, true)
	c.SetCookie("sg_csrf", token, 7*24*3600, "/", "", secure, false)
}

func (s *Server) login(c *gin.Context) {
	var req struct {
		Password string `json:"password" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		badRequest(c, "请求格式错误")
		return
	}
	if !s.authRequired() {
		token := s.sessions.create()
		s.setSession(c, token)
		c.JSON(http.StatusOK, gin.H{"ok": true, "authRequired": false})
		return
	}
	if req.Password != s.Password {
		c.JSON(http.StatusUnauthorized, model.APIError{Error: "密码错误"})
		return
	}
	token := s.sessions.create()
	s.setSession(c, token)
	c.JSON(http.StatusOK, gin.H{"ok": true, "authRequired": true})
}

func (s *Server) logout(c *gin.Context) {
	if token, err := c.Cookie("sg_session"); err == nil {
		s.sessions.remove(token)
	}
	c.SetCookie("sg_session", "", -1, "/", "", false, true)
	c.SetCookie("sg_csrf", "", -1, "/", "", false, false)
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (s *Server) me(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{
		"authRequired": s.authRequired(),
		"user":         c.GetString("user"),
		"gitVersion":   git.GitVersion(c.Request.Context()),
	})
}

func (s *Server) version(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{
		"version":  "0.1.0",
		"git":      git.GitVersion(c.Request.Context()),
		"platform": runtime.GOOS,
		"sep":      string(os.PathSeparator),
	})
}

// prURL 生成创建 Pull Request 的 URL（复用后端完整平台支持）。
func (s *Server) prURL(c *gin.Context) {
	url := c.Query("url")
	branch := c.Query("branch")
	c.JSON(http.StatusOK, gin.H{"url": git.PullRequestURL(url, branch)})
}

// defaultPathExample 返回当前平台的示例仓库路径。
func defaultPathExample() string {
	if runtime.GOOS == "windows" {
		return `C:\projects\myrepo`
	}
	return "/repos/myrepo"
}

// ---------- 工具 ----------

func badRequest(c *gin.Context, msg string) {
	c.JSON(http.StatusBadRequest, model.APIError{Error: msg})
}

func internalError(c *gin.Context, err error) {
	c.JSON(http.StatusInternalServerError, model.APIError{Error: err.Error()})
}

func (s *Server) repoOr404(c *gin.Context) (model.Repo, bool) {
	r, ok := s.Store.GetRepo(c.Param("id"))
	if !ok {
		c.JSON(http.StatusNotFound, model.APIError{Error: "仓库不存在"})
	}
	return r, ok
}

func writeJSON(c *gin.Context, status int, v any) {
	c.JSON(status, v)
}

func jsonPreview(v any) string {
	b, _ := json.Marshal(v)
	if len(b) > 200 {
		return string(b[:200]) + "..."
	}
	return fmt.Sprint(string(b))
}

func (s *Server) audit(c *gin.Context, action, target, detail string) {
	entry := map[string]any{
		"time":   time.Now().UTC().Format(time.RFC3339),
		"action": action,
		"target": target,
		"detail": detail,
		"user":   c.GetString("user"),
	}
	s.auditMu.Lock()
	s.auditLog = append(s.auditLog, entry)
	if len(s.auditLog) > 1000 {
		s.auditLog = s.auditLog[len(s.auditLog)-1000:]
	}
	s.auditMu.Unlock()
	s.hub.Broadcast(model.Progress{ID: newID(), Type: "audit", Message: fmt.Sprintf("%s %s %s", action, target, detail)})
}

func (s *Server) auditList(c *gin.Context) {
	s.auditMu.Lock()
	out := append([]map[string]any{}, s.auditLog...)
	s.auditMu.Unlock()
	writeJSON(c, http.StatusOK, out)
}
