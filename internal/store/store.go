// Package store 持久化仓库注册、设置与加密凭据。
package store

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"sourcegit-remote/internal/model"
)

// Data 持久化数据。
type Data struct {
	Repos       []model.Repo         `json:"repos"`
	Credentials []model.Credential   `json:"credentials"`
	Settings    map[string]string    `json:"settings"`
}

// Store 线程安全的 JSON 文件存储。
type Store struct {
	mu       sync.RWMutex
	path     string
	data     Data
	key      []byte
}

// New 创建存储实例。
// 加密密钥优先级：SG_ENCRYPTION_KEY 环境变量 > <dataDir>/encryption.key 文件 > 自动生成并持久化。
// 因此首次运行无需任何环境变量，开箱即用；密钥文件权限 0600。
func New(dataDir string) (*Store, error) {
	if err := os.MkdirAll(dataDir, 0o700); err != nil {
		return nil, err
	}

	keyStr := os.Getenv("SG_ENCRYPTION_KEY")
	generated := false
	if len(keyStr) < 16 {
		keyPath := filepath.Join(dataDir, "encryption.key")
		if b, err := os.ReadFile(keyPath); err == nil && len(strings.TrimSpace(string(b))) >= 16 {
			keyStr = strings.TrimSpace(string(b))
		} else {
			raw := make([]byte, 32)
			if _, err := rand.Read(raw); err != nil {
				return nil, err
			}
			keyStr = base64.RawURLEncoding.EncodeToString(raw)
			if err := os.WriteFile(keyPath, []byte(keyStr), 0o600); err != nil {
				return nil, fmt.Errorf("无法保存加密密钥: %w", err)
			}
			generated = true
		}
	}

	key := []byte(keyStr)
	if len(key) > 32 {
		key = key[:32]
	}
	for len(key) != 16 && len(key) != 24 && len(key) != 32 {
		key = append(key, '0')
	}

	s := &Store{
		path: filepath.Join(dataDir, "data.json"),
		key:  key,
		data: Data{Settings: map[string]string{}},
	}
	if err := s.load(); err != nil {
		return nil, err
	}
	if generated {
		fmt.Println("已生成加密密钥并保存到 data 目录（请妥善备份，丢失后已保存的凭据无法解密）")
	}
	return s, nil
}

func (s *Store) load() error {
	b, err := os.ReadFile(s.path)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	if err := json.Unmarshal(b, &s.data); err != nil {
		return fmt.Errorf("数据文件损坏: %w", err)
	}
	if s.data.Settings == nil {
		s.data.Settings = map[string]string{}
	}
	return nil
}

func (s *Store) save() error {
	b, err := json.MarshalIndent(s.data, "", "  ")
	if err != nil {
		return err
	}
	tmp := s.path + ".tmp"
	if err := os.WriteFile(tmp, b, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, s.path)
}

// Repos 返回所有仓库。
func (s *Store) Repos() []model.Repo {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]model.Repo, len(s.data.Repos))
	copy(out, s.data.Repos)
	return out
}

// GetRepo 按 ID 获取仓库。
func (s *Store) GetRepo(id string) (model.Repo, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	for _, r := range s.data.Repos {
		if r.ID == id {
			return r, true
		}
	}
	return model.Repo{}, false
}

// AddRepo 注册仓库。
func (s *Store) AddRepo(r model.Repo) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, existing := range s.data.Repos {
		if existing.AbsPath == r.AbsPath {
			return errors.New("该路径已注册")
		}
	}
	s.data.Repos = append(s.data.Repos, r)
	return s.save()
}

// RemoveRepo 移除仓库。
func (s *Store) RemoveRepo(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	for i, r := range s.data.Repos {
		if r.ID == id {
			s.data.Repos = append(s.data.Repos[:i], s.data.Repos[i+1:]...)
			return s.save()
		}
	}
	return errors.New("仓库不存在")
}

// UpdateRepo 更新仓库信息。
func (s *Store) UpdateRepo(r model.Repo) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	for i := range s.data.Repos {
		if s.data.Repos[i].ID == r.ID {
			s.data.Repos[i] = r
			return s.save()
		}
	}
	return errors.New("仓库不存在")
}

// Credentials 返回凭据（内容脱敏）。
func (s *Store) Credentials() []model.Credential {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]model.Credential, 0, len(s.data.Credentials))
	for _, c := range s.data.Credentials {
		c.Content = ""
		c.HasValue = true
		out = append(out, c)
	}
	return out
}

// AddCredential 添加凭据（内容加密存储）。
func (s *Store) AddCredential(c model.Credential) error {
	enc, err := encrypt(s.key, []byte(c.Content))
	if err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	for i := range s.data.Credentials {
		if s.data.Credentials[i].ID == c.ID {
			s.data.Credentials[i].Name = c.Name
			s.data.Credentials[i].Type = c.Type
			s.data.Credentials[i].Username = c.Username
			s.data.Credentials[i].Content = enc
			return s.save()
		}
	}
	c.Content = enc
	s.data.Credentials = append(s.data.Credentials, c)
	return s.save()
}

// RemoveCredential 删除凭据。
func (s *Store) RemoveCredential(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	for i, c := range s.data.Credentials {
		if c.ID == id {
			s.data.Credentials = append(s.data.Credentials[:i], s.data.Credentials[i+1:]...)
			return s.save()
		}
	}
	return errors.New("凭据不存在")
}

// CredentialContent 解密凭据内容。
func (s *Store) CredentialContent(id string) (model.Credential, string, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	for _, c := range s.data.Credentials {
		if c.ID == id {
			plain, err := decrypt(s.key, c.Content)
			return c, string(plain), err
		}
	}
	return model.Credential{}, "", errors.New("凭据不存在")
}

// Setting / SetSetting 设置项。
func (s *Store) Setting(key, fallback string) string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if v, ok := s.data.Settings[key]; ok {
		return v
	}
	return fallback
}

func (s *Store) SetSetting(key, value string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.data.Settings[key] = value
	return s.save()
}

func encrypt(key, plain []byte) (string, error) {
	block, err := aes.NewCipher(key)
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := io.ReadFull(rand.Reader, nonce); err != nil {
		return "", err
	}
	ciphertext := gcm.Seal(nonce, nonce, plain, nil)
	return base64.StdEncoding.EncodeToString(ciphertext), nil
}

func decrypt(key []byte, encoded string) ([]byte, error) {
	data, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		return nil, err
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	if len(data) < gcm.NonceSize() {
		return nil, errors.New("密文格式错误")
	}
	nonce, ciphertext := data[:gcm.NonceSize()], data[gcm.NonceSize():]
	return gcm.Open(nil, nonce, ciphertext, nil)
}
