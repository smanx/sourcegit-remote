package git

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/fsnotify/fsnotify"
)

// Watcher 监控仓库工作区与 .git 目录，合并短时间内的变更（对应 SourceGit Models/Watcher.cs）。
type Watcher struct {
	mu       sync.Mutex
	watcher  *fsnotify.Watcher
	repos    map[string]string // id -> path
	onChange func(repoID string, kind string)
	debounce map[string]*time.Timer
	stop     chan struct{}
}

func NewWatcher(onChange func(repoID string, kind string)) (*Watcher, error) {
	w, err := fsnotify.NewWatcher()
	if err != nil { return nil, err }
	ww := &Watcher{
		watcher: w, onChange: onChange,
		repos: map[string]string{}, debounce: map[string]*time.Timer{}, stop: make(chan struct{}),
	}
	go ww.loop()
	return ww, nil
}

// Watch 注册一个仓库（递归监控工作区，跳过 .git/objects 等高频变更目录）。
func (w *Watcher) Watch(id, path string) error {
	w.mu.Lock()
	w.repos[id] = path
	w.mu.Unlock()
	return filepath.Walk(path, func(p string, info os.FileInfo, err error) error {
		if err != nil || !info.IsDir() { return nil }
		base := filepath.Base(p)
		if strings.HasPrefix(p, filepath.Join(path, ".git")) {
			if base == "objects" || base == "logs" || base == "refs" { return filepath.SkipDir }
		}
		if base == "node_modules" || base == "target" || base == ".idea" || base == ".vs" { return filepath.SkipDir }
		return w.watcher.Add(p)
	})
}

func (w *Watcher) Unwatch(id string) {
	w.mu.Lock()
	delete(w.repos, id)
	w.mu.Unlock()
}

func (w *Watcher) Close() {
	close(w.stop)
	w.watcher.Close()
}

func (w *Watcher) loop() {
	for {
		select {
		case <-w.stop:
			return
		case ev, ok := <-w.watcher.Events:
			if !ok { return }
			if ev.Op&(fsnotify.Write|fsnotify.Create|fsnotify.Remove|fsnotify.Rename) == 0 { continue }
			w.schedule(ev.Name)
		case _, ok := <-w.watcher.Errors:
			if !ok { return }
		}
	}
}

func (w *Watcher) schedule(file string) {
	w.mu.Lock()
	defer w.mu.Unlock()
	for id, path := range w.repos {
		if !IsInside(path, file) { continue }
		kind := "worktree"
		if strings.Contains(file, string(filepath.Separator)+".git"+string(filepath.Separator)) {
			kind = "gitdir"
		}
		if timer, ok := w.debounce[id+":"+kind]; ok {
			timer.Reset(150 * time.Millisecond)
		} else {
			rid, k := id, kind
			w.debounce[id+":"+kind] = time.AfterFunc(150*time.Millisecond, func() {
				w.mu.Lock()
				delete(w.debounce, rid+":"+k)
				w.mu.Unlock()
				w.onChange(rid, k)
			})
		}
	}
}

// ValidateWatcherDir 仅用于测试时确认路径可监控。
func ValidateWatcherDir(ctx context.Context, path string) bool {
	_, err := os.Stat(path)
	return err == nil
}
