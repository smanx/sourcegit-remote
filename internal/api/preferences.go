package api

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"sourcegit-remote/internal/git"
)

// Preferences 全局设置（对应 SourceGit ViewModels/Preferences.cs 的子集）。
type Preferences struct {
	Language        string `json:"language"`
	Theme           string `json:"theme"`
	FontSize        int    `json:"fontSize"`
	MaxHistory      int    `json:"maxHistory"`
	SubjectGuideLen int    `json:"subjectGuideLength"`
	ShowAvatars     bool   `json:"showAvatars"`
	GitPath         string `json:"gitPath"`
	CRLFMode        string `json:"crlfMode"`
	SSLVerify       bool   `json:"sslVerify"`
	CommitTemplate  string `json:"commitTemplate"`
	SignCommit      bool   `json:"signCommit"`
	GPGFormat       string `json:"gpgFormat"`
	Shell           string `json:"shell"`
	Editor          string `json:"editor"`
	AIEndpoint      string `json:"aiEndpoint"`
	AIKey           string `json:"aiKey"`
	AIModel         string `json:"aiModel"`
	AIPrompt        string `json:"aiPrompt"`
	ThemeOverrides  string `json:"themeOverrides"`
}

func defaultPreferences() Preferences {
	return Preferences{
		Language: "zh_CN", Theme: "dark", FontSize: 13, MaxHistory: 2000,
		SubjectGuideLen: 80, ShowAvatars: true, GitPath: "git", CRLFMode: "auto",
		SSLVerify: true, GPGFormat: "openpgp", Shell: "auto",
		AIEndpoint: "https://api.openai.com/v1", AIModel: "gpt-4o-mini",
		AIPrompt: "根据以下 git diff 生成一条简洁的 conventional commit 提交信息，仅返回提交信息本身：\n",
	}
}

func (s *Server) getPreferences(c *gin.Context) {
	p := defaultPreferences()
	if v := s.Store.Setting("preferences", ""); v != "" {
		var saved Preferences
		if err := json.Unmarshal([]byte(v), &saved); err == nil {
			p = saved
			if p.FontSize == 0 { p.FontSize = 13 }
			if p.MaxHistory == 0 { p.MaxHistory = 2000 }
			if p.SubjectGuideLen == 0 { p.SubjectGuideLen = 80 }
			if p.AIEndpoint == "" { p.AIEndpoint = defaultPreferences().AIEndpoint }
			if p.AIModel == "" { p.AIModel = defaultPreferences().AIModel }
			if p.AIPrompt == "" { p.AIPrompt = defaultPreferences().AIPrompt }
		}
	}
	p.AIKey = "" // 脱敏：密钥不回显
	writeJSON(c, http.StatusOK, p)
}

func (s *Server) putPreferences(c *gin.Context) {
	var p Preferences
	if err := c.ShouldBindJSON(&p); err != nil { badRequest(c, "请求格式错误"); return }
	existing := defaultPreferences()
	if v := s.Store.Setting("preferences", ""); v != "" {
		_ = json.Unmarshal([]byte(v), &existing)
	}
	if p.AIKey == "" { p.AIKey = existing.AIKey }
	b, _ := json.Marshal(p)
	_ = s.Store.SetSetting("preferences", string(b))
	s.audit(c, "preferences.save", "", "")
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// aiCommitMessage 代理 OpenAI 兼容 API 生成提交信息（对应 SourceGit AI/Service.cs + Agent.cs）。
// 支持 tool-calling 循环：模型可调用 GetDetailChangesInFile 读取暂存区某文件的详细 diff。
func (s *Server) aiCommitMessage(c *gin.Context) {
	var req struct {
		Diff    string `json:"diff"`
		RepoID  string `json:"repoId"`
		Changes string `json:"changes"`
	}
	if err := c.ShouldBindJSON(&req); err != nil { badRequest(c, "请求格式错误"); return }

	p := defaultPreferences()
	if v := s.Store.Setting("preferences", ""); v != "" { _ = json.Unmarshal([]byte(v), &p) }
	if p.AIEndpoint == "" || p.AIKey == "" {
		badRequest(c, "请先在设置中配置 AI 服务和 API Key")
		return
	}
	endpoint := strings.TrimRight(p.AIEndpoint, "/") + "/chat/completions"
	client := &http.Client{Timeout: 120 * time.Second}

	repoPath := ""
	if req.RepoID != "" {
		if r, ok := s.Store.GetRepo(req.RepoID); ok { repoPath = r.AbsPath }
	}

	userContent := p.AIPrompt + "\n"
	if req.Changes != "" { userContent += "Changed files:\n" + req.Changes + "\n\n" }
	userContent += req.Diff

	messages := []map[string]any{{"role": "user", "content": userContent}}
	tools := []map[string]any{{
		"type": "function",
		"function": map[string]any{
			"name": "GetDetailChangesInFile",
			"description": "Get the detailed staged diff for a specific file in the repository.",
			"parameters": map[string]any{
				"type": "object",
				"properties": map[string]any{
					"file": map[string]any{"type": "string", "description": "File path"},
					"originalFile": map[string]any{"type": "string", "description": "Original path when renamed/copied"},
				},
				"required": []string{"file"},
			},
		},
	}}

	for round := 0; round < 8; round++ {
		payload := map[string]any{"model": p.AIModel, "messages": messages, "temperature": 0.2, "tools": tools}
		body, _ := json.Marshal(payload)
		httpReq, err := http.NewRequestWithContext(c.Request.Context(), http.MethodPost, endpoint, bytes.NewReader(body))
		if err != nil { internalError(c, err); return }
		httpReq.Header.Set("Content-Type", "application/json")
		httpReq.Header.Set("Authorization", "Bearer "+p.AIKey)
		resp, err := client.Do(httpReq)
		if err != nil { internalError(c, err); return }
		var result struct {
			Choices []struct {
				Message struct {
					Content   string `json:"content"`
					ToolCalls []struct {
						ID       string `json:"id"`
						Function struct {
							Name      string `json:"name"`
							Arguments string `json:"arguments"`
						} `json:"function"`
					} `json:"tool_calls"`
				} `json:"message"`
				FinishReason string `json:"finish_reason"`
			} `json:"choices"`
			Error map[string]any `json:"error"`
		}
		err = json.NewDecoder(resp.Body).Decode(&result)
		resp.Body.Close()
		if err != nil { internalError(c, err); return }
		if len(result.Choices) == 0 {
			internalError(c, fmt.Errorf("AI 服务未返回内容: %v", result.Error)); return
		}
		msg := result.Choices[0].Message
		if len(msg.ToolCalls) == 0 {
			writeJSON(c, http.StatusOK, gin.H{"message": strings.TrimSpace(msg.Content)})
			return
		}
		messages = append(messages, map[string]any{"role": "assistant", "content": msg.Content, "tool_calls": msg.ToolCalls})
		for _, call := range msg.ToolCalls {
			var out string
			if call.Function.Name == "GetDetailChangesInFile" && repoPath != "" {
				var args struct { File string `json:"file"`; OriginalFile string `json:"originalFile"` }
				_ = json.Unmarshal([]byte(call.Function.Arguments), &args)
				diff, err := git.FileChangeForAI(c.Request.Context(), repoPath, args.File, args.OriginalFile)
				if err != nil { out = "error: " + err.Error() } else { out = diff }
			} else {
				out = "unsupported tool or no repository context"
			}
			messages = append(messages, map[string]any{"role": "tool", "tool_call_id": call.ID, "content": out})
		}
	}
	internalError(c, fmt.Errorf("AI tool-calling 超过最大轮数"))
}
