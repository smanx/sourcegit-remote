// Package webembed 嵌入前端构建产物。
package webembed

import "embed"

//go:embed dist
var FS embed.FS
