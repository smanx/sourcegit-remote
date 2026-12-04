import { useEffect, useState } from 'react'
import { api } from '../api'
import { Empty, formatTime, shortSha, useToast } from './common'
import ContextMenu, { openMenu, type MenuItem } from './ContextMenu'
import type { Commit, Repo } from '../types'

// 复用 HistoryView 内的头像实现
const AVATAR_COLORS = ['#4a6fa5', '#8c5a8c', '#5a8c6f', '#a5724a', '#4a8c8c', '#8c4a5a']
function AvatarLocal({ name, size = 16 }: { name: string; size?: number }) {
  let h = 0
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0
  return <span className="avatar" style={{ width: size, height: size, background: AVATAR_COLORS[Math.abs(h) % AVATAR_COLORS.length], fontSize: Math.max(9, size * 0.5) }}>{(name.trim()[0] || '?').toUpperCase()}</span>
}

interface Props { repo: Repo; dir: string }

export default function DirHistoryView({ repo, dir }: Props) {
  const toast = useToast()
  const [commits, setCommits] = useState<Commit[]>([])
  const [loading, setLoading] = useState(false)
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null)

  const load = () => {
    setLoading(true)
    api.dirHistory(repo.id, dir).then(setCommits).catch(toast.error).finally(() => setLoading(false))
  }
  useEffect(() => { load() }, [repo.id, dir])

  const run = async (fn: () => Promise<unknown>, msg?: string) => {
    try { await fn(); if (msg) toast.push(msg, 'success'); load() }
    catch (e) { toast.error(e) }
  }

  const commitMenu = (c: Commit): MenuItem[] => [
    { label: '检出此提交 (detached)', icon: 'Detached', run: () => run(() => api.checkoutDetach(repo.id, c.sha), '已检出') },
    { label: '新建分支...', icon: 'Branch.Add', run: () => {
      const n = prompt('分支名')
      if (n) run(() => api.createBranch(repo.id, n, c.sha, false), '已创建')
    } },
    { label: '新建标签...', icon: 'Tag', run: () => {
      const n = prompt('标签名')
      if (n) run(() => api.createTag(repo.id, n, c.sha), '已创建')
    } },
    { label: 'Cherry-Pick', icon: 'CherryPick', run: () => run(() => api.cherryPick(repo.id, c.sha), '已挑拣') },
    { separator: true },
    { label: '另存为补丁...', icon: 'Save', run: () => {
      const p = prompt('补丁文件路径', `commit-${c.sha.slice(0, 10)}.patch`)
      if (p) run(() => api.formatPatch(repo.id, c.sha, p), '已保存')
    } },
    { label: '存档(archive)...', icon: 'Archive', run: () => {
      const p = prompt('归档文件路径', `archive-${c.sha.slice(0, 10)}.zip`)
      if (p) run(() => api.archive(repo.id, c.sha, p, 'zip'), '已归档')
    } },
    { separator: true },
    { label: '复制', icon: 'Copy', submenu: [
      { label: 'SHA - 主题', run: () => navigator.clipboard?.writeText(`${c.sha.slice(0, 10)} - ${c.subject}`) },
      { label: 'SHA', icon: 'Hash', run: () => navigator.clipboard?.writeText(c.sha) },
      { label: '主题', icon: 'Subject', run: () => navigator.clipboard?.writeText(c.subject) },
      { label: '提交信息', icon: 'Message', run: () => navigator.clipboard?.writeText(`${c.subject}\n\n${c.body || ''}`) },
      { label: '作者', icon: 'User', run: () => navigator.clipboard?.writeText(`${c.author.name} <${c.author.email}>`) },
    ] },
  ]

  return (
    <div className="content">
      <div className="toolbar" style={{ height: 34, minHeight: 34 }}>
        <span className="dim">目录历史</span>
        <span className="mono">{dir || '/'}</span>
        <span className="badge">{commits.length}</span>
      </div>
      <div className="list" onContextMenu={e => { if (e.target === e.currentTarget) toast.push('右键提交可打开操作菜单', 'info') }}>
        {loading && <div className="loading">加载中…</div>}
        {!loading && commits.length === 0 && <Empty text="该目录没有提交历史" />}
        {commits.map(c => (
          <div key={c.sha} className="filehist-row" style={{ padding: '6px 10px', borderBottom: '1px solid var(--border0)' }}
            onContextMenu={e => openMenu(e, setMenu, commitMenu(c))}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <AvatarLocal name={c.author.name} />
              <span className="col">{c.author.name}</span>
              <span className="mono dim" style={{ fontSize: 10, color: 'var(--orange)' }}>{shortSha(c.sha)}</span>
              <span className="dim" style={{ fontSize: 10 }}>{formatTime(c.author.time)}</span>
            </div>
            <div className="col dim" style={{ fontSize: 11, marginTop: 3, paddingLeft: 22 }}>{c.subject}</div>
          </div>
        ))}
      </div>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
    </div>
  )
}
