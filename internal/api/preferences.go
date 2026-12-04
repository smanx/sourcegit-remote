package api

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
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
			// 合并默认值（新增字段）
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
	// 如果前端传回空密钥，保留已保存的密钥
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

// aiCommitMessage 代理 OpenAI 兼容 API 生成提交信息（对应 SourceGit AI/Service.cs）。
func (s *Server) aiCommitMessage(c *gin.Context) {
	var req struct {
		Diff string `json:"diff" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil { badRequest(c, "请求格式错误"); return }

	p := defaultPreferences()
	if v := s.Store.Setting("preferences", ""); v != "" { _ = json.Unmarshal([]byte(v), &p) }
	if p.AIEndpoint == "" || p.AIKey == "" {
		badRequest(c, "请先在设置中配置 AI 服务和 API Key")
		return
	}
	endpoint := strings.TrimRight(p.AIEndpoint, "/") + "/chat/completions"
	payload := map[string]any{
		"model": p.AIModel,
		"messages": []map[string]string{
			{"role": "user", "content": p.AIPrompt + req.Diff},
		},
		"temperature": 0.2,
	}
	body, _ := json.Marshal(payload)
	httpReq, err := http.NewRequestWithContext(c.Request.Context(), http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil { internalError(c, err); return }
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("Authorization", "Bearer "+p.AIKey)

	client := &http.Client{Timeout: 60 * time.Second}
	resp, err := client.Do(httpReq)
	if err != nil { internalError(c, err); return }
	defer resp.Body.Close()
	var result struct {
		Choices []struct {
			Message struct {
				Content string `json:"content"`
			} `json:"message"`
		} `json:"choices"`
		Error map[string]any `json:"error"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil { internalError(c, err); return }
	if len(result.Choices) == 0 {
		internalError(c, fmt.Errorf("AI 服务未返回内容: %v", result.Error))
		return
	}
	writeJSON(c, http.StatusOK, gin.H{"message": strings.TrimSpace(result.Choices[0].Message.Content)})
}

// 确保 os 包被使用（未来扩展用）
var _ = os.Getenv
