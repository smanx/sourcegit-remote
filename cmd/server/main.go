package main

import (
	"bufio"
	"fmt"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"sourcegit-remote/internal/api"
	"sourcegit-remote/internal/store"
)

// loadDotEnv 从 .env 文件加载默认配置。已存在的环境变量优先，不会被覆盖。
// 查找顺序：当前工作目录 -> 可执行文件所在目录。
func loadDotEnv() {
	var candidates []string
	if wd, err := os.Getwd(); err == nil {
		candidates = append(candidates, filepath.Join(wd, ".env"))
	}
	if exe, err := os.Executable(); err == nil {
		candidates = append(candidates, filepath.Join(filepath.Dir(exe), ".env"))
	}
	for _, path := range candidates {
		f, err := os.Open(path)
		if err != nil {
			continue
		}
		defer f.Close()
		scanner := bufio.NewScanner(f)
		for scanner.Scan() {
			line := strings.TrimSpace(scanner.Text())
			if line == "" || strings.HasPrefix(line, "#") {
				continue
			}
			line = strings.TrimPrefix(line, "export ")
			i := strings.IndexByte(line, '=')
			if i < 0 {
				continue
			}
			key := strings.TrimSpace(line[:i])
			value := strings.TrimSpace(line[i+1:])
			value = strings.Trim(value, `"'`)
			if key != "" {
				if _, exists := os.LookupEnv(key); !exists {
					_ = os.Setenv(key, value)
				}
			}
		}
		fmt.Printf("已加载配置文件: %s\n", path)
		return
	}
}

func main() {
	loadDotEnv()

	dataDir := os.Getenv("SG_DATA_DIR")
	if dataDir == "" {
		dataDir = "./data"
	}
	st, err := store.New(dataDir)
	if err != nil {
		log.Fatalf("存储初始化失败: %v", err)
	}

	srv := api.New(st)
	if err := srv.StartWatcher(); err != nil {
		log.Printf("工作区监控启动失败（不影响其它功能）: %v", err)
	}
	router := srv.Router()

	port := os.Getenv("SG_PORT")
	if port == "" {
		port = "8080"
	}
	addr := ":" + port

	fmt.Printf("SourceGit Remote 启动于 http://0.0.0.0%s\n", addr)
	fmt.Printf("数据目录: %s\n", dataDir)
	if os.Getenv("SG_PASSWORD") != "" {
		fmt.Println("鉴权: 已启用")
	} else {
		fmt.Println("提示: 未设置 SG_PASSWORD，鉴权已关闭（如需公网访问请设置密码并启用 HTTPS）")
	}

	server := &http.Server{
		Addr:              addr,
		Handler:           router,
		ReadHeaderTimeout: 15 * time.Second,
		IdleTimeout:       120 * time.Second,
	}
	if err := server.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		log.Fatal(err)
	}
}
