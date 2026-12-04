import { useEffect, useState } from 'react'
import { api } from '../api'
import type { FileVersion, Repo } from '../types'
import { Empty, formatTime, shortSha, useToast } from './common'
import ContextMenu, { openMenu } from './ContextMenu'
import DiffView from './DiffView'
import Icon from '../icons'

const AVATAR_COLORS = ['#4a6fa5', '#8c5a8c', '#5a8c6f', '#a5724a', '#4a8c8c', '#8c4a5a']
function Avatar({ name, size = 16 }: { name: string; size?: number }) {
  let h = 0
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0
  return <span className="avatar" style={{ width: size, height: size, background: AVATAR_COLORS[Math.abs(h) % AVATAR_COLORS.length], fontSize: Math.max(9, size * 0.5) }}>{(name.trim()[0] || '?').toUpperCase()}</span>
}

interface Props { repo: Repo; path: string }

export default function FileHistoryView({ repo, path }: Props) {
  const toast = useToast()
  const [versions, setVersions] = useState<FileVersion[]>([])
  const [selected, setSelected] = useState<number | null>(null)
  const [diff, setDiff] = useState<any[]>([])
  const [diffRevs, setDiffRevs] = useState<{ old: string; new: string }>({ old: 'HEAD^', new: 'HEAD' })
  const [loading, setLoading] = useState(false)
  const [menu, setMenu] = useState<{ x: number; y: number; items: any[] } | null>(null)

  useEffect(() => {
    setLoading(true)
    api.fileHistory(repo.id, path).then(v => {
      setVersions(v)
      if (v.length > 0) setSelected(0)
    }).catch(toast.error).finally(() => setLoading(false))
  }, [repo.id, path, toast])

  useEffect(() => {
    if (selected === null || !versions[selected]) return
    const v = versions[selected]
    const rev1 = v.hasParent ? `${v.sha}^` : '4b825dc642cb6eb9a060e54bf8d69288fbee4904'
    setDiffRevs({ old: rev1, new: v.sha })
    api.diff(repo.id, { kind: 'compare', rev: rev1, rev2: v.sha, paths: [v.path || path] })
      .then(r => setDiff(r.files)).catch(() => setDiff([]))
  }, [selected, versions, repo.id, path])

  return (
    <div className="content">
      <div className="toolbar" style={{ height: 34, minHeight: 34 }}>
        <Icon name="Commit" size={13} className="dim" />
        <span className="mono">{path}</span>
        <span className="dim">文件历史（{versions.length} 个版本）</span>
      </div>
      <div className="split">
        <div className="pane" style={{ flex: '0 0 340px' }}>
          <div className="list">
            {loading && <div className="loading">加载中…</div>}
            {!loading && versions.length === 0 && <Empty text="没有历史" />}
            {versions.map((v, i) => (
              <div key={v.sha + i} className={`filehist-row ${selected === i ? 'selected' : ''}`}
                style={{ padding: '6px 10px', cursor: 'pointer', borderBottom: '1px solid var(--border0)' }}
                onClick={() => setSelected(i)}
                onContextMenu={e => openMenu(e, setMenu as any, [
                  { label: '复制提交 SHA', icon: 'Copy', run: () => navigator.clipboard?.writeText(v.sha) },
                  { label: '复制提交信息', icon: 'Copy', run: () => navigator.clipboard?.writeText(v.subject) },
                ])}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Avatar name={v.author.name} size={16} />
                  <span className="col">{v.author.name}</span>
                  <span className="mono dim" style={{ fontSize: 10, color: 'var(--orange)' }}>{shortSha(v.sha)}</span>
                  <span className="dim" style={{ fontSize: 10 }}>{formatTime(v.author.time).split(' ')[0]}</span>
                </div>
                <div className="col dim" style={{ fontSize: 11, marginTop: 3, paddingLeft: 22 }} title={v.subject}>{v.subject}</div>
                {v.status && <div style={{ fontSize: 10, paddingLeft: 22 }} className="badge">{v.status} {v.path}</div>}
              </div>
            ))}
          </div>
        </div>
        <div className="pane" style={{ flex: 1 }}>
          <div className="pane-head"><span className="mono">{selected !== null ? `${shortSha(versions[selected]?.sha || '')} 的差异` : '差异'}</span></div>
          <div className="list">{diff.length > 0 ? <DiffView files={diff} repoId={repo.id} oldRev={diffRevs.old} newRev={diffRevs.new} /> : <Empty text="选择版本查看差异" />}</div>
        </div>
      </div>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
    </div>
  )
}
