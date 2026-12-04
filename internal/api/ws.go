package api

import (
	"encoding/json"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gorilla/websocket"
	"sourcegit-remote/internal/model"
)

var wsUpgrader = websocket.Upgrader{
	ReadBufferSize:  4096,
	WriteBufferSize: 4096,
	// 仅允许同源连接，防止跨站劫持进度数据
	CheckOrigin: func(r *http.Request) bool {
		origin := r.Header.Get("Origin")
		if origin == "" {
			return true // 非浏览器客户端（如 CLI）无 Origin 头
		}
		u, err := url.Parse(origin)
		if err != nil {
			return false
		}
		host := r.Host
		if strings.HasPrefix(host, "www.") { host = strings.TrimPrefix(host, "www.") }
		uh := strings.TrimPrefix(u.Host, "www.")
		return strings.EqualFold(uh, host)
	},
}

// WSHub 广播进度事件。
type WSHub struct {
	mu      sync.RWMutex
	clients map[*websocket.Conn]chan []byte
}

func NewWSHub() *WSHub {
	return &WSHub{clients: map[*websocket.Conn]chan []byte{}}
}

func (h *WSHub) add(conn *websocket.Conn) chan []byte {
	ch := make(chan []byte, 256)
	h.mu.Lock()
	h.clients[conn] = ch
	h.mu.Unlock()
	go func() {
		for msg := range ch {
			conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
			if err := conn.WriteMessage(websocket.TextMessage, msg); err != nil {
				return
			}
		}
	}()
	return ch
}

func (h *WSHub) remove(conn *websocket.Conn) {
	h.mu.Lock()
	if ch, ok := h.clients[conn]; ok {
		close(ch)
		delete(h.clients, conn)
	}
	h.mu.Unlock()
	conn.Close()
}

// Broadcast 向所有客户端广播事件。
func (h *WSHub) Broadcast(p model.Progress) {
	msg, err := json.Marshal(p)
	if err != nil {
		return
	}
	h.mu.RLock()
	clients := make([]chan []byte, 0, len(h.clients))
	for _, ch := range h.clients {
		clients = append(clients, ch)
	}
	h.mu.RUnlock()
	for _, ch := range clients {
		select {
		case ch <- msg:
		default:
		}
	}
}

func (s *Server) wsEvents(c *gin.Context) {
	conn, err := wsUpgrader.Upgrade(c.Writer, c.Request, nil)
	if err != nil {
		return
	}
	s.hub.add(conn)
	defer s.hub.remove(conn)
	for {
		if _, _, err := conn.ReadMessage(); err != nil {
			return
		}
	}
}
