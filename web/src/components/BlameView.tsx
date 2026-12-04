import { useEffect, useState } from 'react'
import { api } from '../api'
import type { BlameLine, Repo } from '../types'
import { Empty, shortSha, useToast } from './common'
import ContextMenu, { openMenu, type MenuItem } from './ContextMenu'

interface Props {
  repo: Repo
  path: string
  rev?: string
}

export default function BlameView({ repo, path, rev }: Props) {
  const toast = useToast()
  const [lines, setLines] = useState<BlameLine[]>([])
  const [loading, setLoading] = useState(false)
  const [filter, setFilter] = useState('')
  const [selectedSha, setSelectedSha] = useState<string | null>(null)
  const [ignoreWhitespace, setIgnoreWhitespace] = useState(false)
  const [currentRev, setCurrentRev] = useState(rev || 'HEAD')
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null)

  useEffect(() => { setCurrentRev(rev || 'HEAD') }, [rev])

  useEffect(() => {
    setLoading(true)
    api.blame(repo.id, path, currentRev, ignoreWhitespace).then(setLines).catch(toast.error).finally(() => setLoading(false))
  }, [repo.id, path, currentRev, ignoreWhitespace])

  const colors = ['#4a9eff', '#4ec9b0', '#dcdcaa', '#c586c0', '#ce9178', '#569cd6', '#9cdcfe', '#b5cea8']
  const shaColor = (sha: string) => {
    let h = 0
    for (let i = 0; i < sha.length; i++) h = (h * 31 + sha.charCodeAt(i)) | 0
    return colors[Math.abs(h) % colors.length]
  }

  const shown = filter.trim()
    ? lines.filter(l => (l.author + l.sha + (l.summary || '') + l.content).toLowerCase().includes(filter.trim().toLowerCase()))
    : lines

  const lineForSha = (sha: string) => lines.find(l => l.sha === sha)
  const prevRevision = () => {
    if (!selectedSha) { toast.push('请先点击一行选择提交', 'info'); return }
    const l = lineForSha(selectedSha)
    if (!l) return
    setCurrentRev(l.sha + '^'); setSelectedSha(null); toast.push(`已跳到 ${shortSha(l.sha)} 的父版本`, 'success')
  }

  const buildMenu = (l: BlameLine): MenuItem[] => [
    { label: '复制此行', icon: 'Copy', run: () => navigator.clipboard?.writeText(l.content) },
    { label: '复制提交 SHA', icon: 'Copy', run: () => navigator.clipboard?.writeText(l.sha) },
    { label: '复制提交信息', icon: 'Copy', run: () => navigator.clipboard?.writeText(`${shortSha(l.sha)} ${l.summary || ''}`) },
    { separator: true },
    { label: '跳到此提交', icon: 'Histories', run: () => { setCurrentRev(l.sha); setSelectedSha(null) } },
    { label: '跳到上一版本', icon: 'Up', run: () => { setCurrentRev(l.sha + '^'); setSelectedSha(null) } },
  ]

  if (loading) return <div className="loading">加载中…</div>
  if (lines.length === 0) return <Empty text="无法获取 Blame 数据" />

  return (
    <div className="content">
      <div className="toolbar" style={{ height: 34, minHeight: 34 }}>
        <button className="btn sm" disabled={currentRev === (rev || 'HEAD')} onClick={() => { setCurrentRev(rev || 'HEAD'); setSelectedSha(null) }}>返回 HEAD</button>
        <button className="btn sm" disabled={!selectedSha} onClick={prevRevision}>上一版本</button>
        <span className="mono">{path}</span>
        <span className="dim">@ {shortSha(currentRev, 8)}</span>
        <div className="spacer" />
        <label className="checkbox dim"><input type="checkbox" checked={ignoreWhitespace} onChange={e => setIgnoreWhitespace(e.target.checked)} />忽略空白</label>
        <input className="txt" placeholder="筛选…" value={filter} onChange={e => setFilter(e.target.value)} style={{ width: 150, height: 26 }} />
        <span className="dim">{shown.length} 行</span>
      </div>
      <div className="list">
        <div className="blame-line" style={{ position: 'sticky', top: 0, zIndex: 2, background: 'var(--bg2)', fontWeight: 600 }}>
          <div className="blame-lineno">#</div>
          <div className="blame-sha">提交</div><div className="blame-author">作者</div><div className="blame-text">内容</div>
        </div>
        {shown.map((l, i) => (
          <div key={i} className={`blame-line ${selectedSha === l.sha ? 'selected' : ''}`}
            onClick={() => setSelectedSha(l.sha === selectedSha ? null : l.sha)}
            onContextMenu={e => openMenu(e, setMenu, buildMenu(l))}>
            <div className="blame-lineno">{l.line}</div>
            <div className="blame-sha" title={l.summary} style={{ color: shaColor(l.sha || '') }}>
              {l.boundary ? '^' : ''}{shortSha(l.sha, 7)}
            </div>
            <div className="blame-author" title={`${l.author} <${l.email}>\n${l.summary || ''}\n${l.time || ''}`}>{l.author}</div>
            <div className="blame-text">{l.content}</div>
          </div>
        ))}
      </div>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
    </div>
  )
}
