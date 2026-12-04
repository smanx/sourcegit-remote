import { useEffect, useState } from 'react'
import { api } from '../api'
import { Empty, formatTime, shortSha, useToast } from './common'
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

  useEffect(() => {
    setLoading(true)
    api.dirHistory(repo.id, dir).then(setCommits).catch(toast.error).finally(() => setLoading(false))
  }, [repo.id, dir, toast])

  return (
    <div className="content">
      <div className="toolbar" style={{ height: 34, minHeight: 34 }}>
        <span className="dim">目录历史</span>
        <span className="mono">{dir || '/'}</span>
        <span className="badge">{commits.length}</span>
      </div>
      <div className="list">
        {loading && <div className="loading">加载中…</div>}
        {!loading && commits.length === 0 && <Empty text="该目录没有提交历史" />}
        {commits.map(c => (
          <div key={c.sha} className="filehist-row" style={{ padding: '6px 10px', borderBottom: '1px solid var(--border0)' }}>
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
    </div>
  )
}
