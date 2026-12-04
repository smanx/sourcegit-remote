import { useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import Icon from '../icons'
import type { Branch, Commit, Repo, Tag } from '../types'
import { Empty, formatTime, shortSha, useToast } from './common'
import DiffView from './DiffView'
import ContextMenu, { openMenu, type MenuItem } from './ContextMenu'

interface Props { repo: Repo }

interface CompareChange {
  path: string
  oldPath?: string
  index: string
  status: string
}

export default function CompareView({ repo }: Props) {
  const toast = useToast()
  const [branches, setBranches] = useState<Branch[]>([])
  const [tags, setTags] = useState<Tag[]>([])
  const [base, setBase] = useState('')
  const [to, setTo] = useState('HEAD')
  const [changes, setChanges] = useState<CompareChange[]>([])
  const [commits, setCommits] = useState<{ leftOnly: Commit[]; rightOnly: Commit[] } | null>(null)
  const [tab, setTab] = useState<'changes' | 'commits'>('changes')
  const [selected, setSelected] = useState<string | null>(null)
  const [diffFiles, setDiffFiles] = useState<any[]>([])
  const [filter, setFilter] = useState('')
  const [busy, setBusy] = useState(false)
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null)

  useEffect(() => {
    api.branches(repo.id).then(setBranches).catch(() => {})
    api.tags(repo.id).then(setTags).catch(() => {})
  }, [repo.id])

  const refs = useMemo(() => [
    { value: 'HEAD', label: 'HEAD' },
    ...branches.map(b => ({ value: b.name, label: b.name })),
    ...tags.map(t => ({ value: t.name, label: t.name })),
  ], [branches, tags])

  const load = async () => {
    if (!to) return
    setBusy(true)
    try {
      const [ch, cm] = await Promise.all([
        api.compareChanges(repo.id, base, to),
        api.compareCommits(repo.id, base || 'HEAD', to).catch(() => null),
      ])
      setChanges(ch); setCommits(cm)
    } catch (e) { toast.error(e) } finally { setBusy(false) }
  }
  useEffect(() => { load() }, [base, to, repo.id])

  const openDiff = async (path: string) => {
    setSelected(path)
    try {
      const r = await api.diff(repo.id, { kind: 'compare', rev: base || 'HEAD', rev2: to, paths: [path] })
      setDiffFiles(r.files)
    } catch (e) { toast.error(e) }
  }

  const swap = () => { setBase(to); setTo(base || 'HEAD') }

  const fileMenu = (c: { path: string; oldPath?: string; status: string }): MenuItem[] => [
    { label: '查看差异', icon: 'Compare', run: () => openDiff(c.path) },
    { label: '打开文件历史', icon: 'Histories', run: () => {
      api.fileHistory(repo.id, c.path, to).then(() => toast.push('请在文件历史页查看', 'info')).catch(toast.error)
    } },
    { separator: true },
    { label: '复制路径', icon: 'Copy', run: () => navigator.clipboard?.writeText(c.path) },
    { label: '复制完整路径', icon: 'Copy', run: () => navigator.clipboard?.writeText(`${repo.absPath}/${c.path}`) },
  ]

  const commitMenu = (c: Commit): MenuItem[] => [
    { label: '挑取到 HEAD (Cherry-Pick)', icon: 'CherryPick', run: () => cherryPick(c.sha) },
    { label: '检出此提交 (detached)', icon: 'Detached', run: () =>
      api.checkoutDetach(repo.id, c.sha).then(() => { toast.push('已检出', 'success'); load() }).catch(toast.error) },
    { label: '新建分支...', icon: 'Branch.Add', run: () => {
      const n = prompt('分支名')
      if (n) api.createBranch(repo.id, n, c.sha, false).then(() => toast.push('已创建', 'success')).catch(toast.error)
    } },
    { separator: true },
    { label: '复制', icon: 'Copy', submenu: [
      { label: 'SHA - 主题', run: () => navigator.clipboard?.writeText(`${c.sha.slice(0, 10)} - ${c.subject}`) },
      { label: 'SHA', icon: 'Hash', run: () => navigator.clipboard?.writeText(c.sha) },
      { label: '主题', icon: 'Subject', run: () => navigator.clipboard?.writeText(c.subject) },
      { label: '作者', icon: 'User', run: () => navigator.clipboard?.writeText(`${c.author.name} <${c.author.email}>`) },
    ] },
  ]

  const cherryPick = async (sha: string) => {
    setBusy(true)
    try { await api.cherryPick(repo.id, sha); toast.push(`已挑取 ${shortSha(sha)}`, 'success'); load() }
    catch (e) { toast.error(e) } finally { setBusy(false) }
  }

  const filtered = changes.filter(c => !filter || c.path.toLowerCase().includes(filter.toLowerCase()))

  return (
    <div className="content">
      <div className="toolbar" style={{ height: 56, minHeight: 56 }}>
        <div className="compare-head">
          <div className="compare-side left">
            <Icon name="Branch" size={16} />
            <div className="col"><div className="dim" style={{ fontSize: 10 }}>BASE</div>
              <select className="txt" value={base} onChange={e => setBase(e.target.value)} style={{ width: 200 }}>
                <option value="">工作区</option>
                {refs.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
              </select>
            </div>
          </div>
          <button className="btn" title="交换" onClick={swap}><Icon name="AutoFetch" size={16} /></button>
          <div className="compare-side right">
            <Icon name="Branch" size={16} />
            <div className="col"><div className="dim" style={{ fontSize: 10 }}>TO</div>
              <select className="txt" value={to} onChange={e => setTo(e.target.value)} style={{ width: 200 }}>
                {refs.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
              </select>
            </div>
          </div>
        </div>
        <button className="btn sm" onClick={load} disabled={busy}>刷新</button>
      </div>

      <div className="tabs" style={{ minHeight: 30 }}>
        <div className={`tab ${tab === 'changes' ? 'active' : ''}`} onClick={() => setTab('changes')}>CHANGES <span className="badge">{changes.length}</span></div>
        <div className={`tab ${tab === 'commits' ? 'active' : ''}`} onClick={() => setTab('commits')}>COMMITS</div>
      </div>

      {tab === 'changes' ? (
        <div className="split">
          <div className="pane" style={{ flex: '0 0 34%' }}>
            <div style={{ display: 'flex', gap: 6, padding: 6, borderBottom: '1px solid var(--border0)' }}>
              <input className="txt" value={filter} onChange={e => setFilter(e.target.value)} placeholder="筛选文件…" style={{ flex: 1, height: 24 }} />
            </div>
            <div className="list">
              <div className="row row-head"><div style={{ width: 22 }} /><div className="col">文件</div></div>
              {filtered.length === 0 && <Empty text={busy ? '加载中…' : '没有差异'} />}
              {filtered.map(c => (
                <div key={c.path} className={`row ${selected === c.path ? 'selected' : ''}`} onClick={() => openDiff(c.path)}
                  onContextMenu={e => openMenu(e, setMenu, fileMenu(c))}>
                  <span className={`status-char ${c.status === 'A' ? 'green' : c.status === 'D' ? 'red' : 'yellow'}`}>{c.status}</span>
                  <span className="col mono" title={c.oldPath ? `${c.oldPath} → ${c.path}` : c.path}>{c.path}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="pane" style={{ flex: 1 }}>
            <div className="pane-head"><span className="mono">{selected || '差异'}</span></div>
            <div className="list">{diffFiles.length > 0 ? <DiffView files={diffFiles} repoId={repo.id} oldRev={base || 'HEAD'} newRev={to} /> : <Empty text="选择文件查看差异" />}</div>
          </div>
        </div>
      ) : (
        <div className="split">
          <div className="pane" style={{ flex: 1 }}>
            <div className="pane-head"><span>LEFT ONLY（{base || 'HEAD'} 独有）</span></div>
            <div className="list">
              {commits?.leftOnly.map(c => (
                <div key={c.sha} className="row" onDoubleClick={() => cherryPick(c.sha)} title="双击挑取到 HEAD"
                  onContextMenu={e => openMenu(e, setMenu, commitMenu(c))}>
                  <span className="mono dim" style={{ width: 80 }}>{shortSha(c.sha)}</span>
                  <span className="col">{c.subject}</span>
                  <span className="dim" style={{ width: 120, fontSize: 11 }}>{formatTime(c.author.time)}</span>
                </div>
              ))}
              {!commits?.leftOnly.length && <Empty text="无独有提交" />}
            </div>
          </div>
          <div className="pane" style={{ flex: 1 }}>
            <div className="pane-head"><span>RIGHT ONLY（{to} 独有）</span>
              <div className="spacer" />
              <span className="dim" style={{ fontSize: 10 }}>双击挑取到 HEAD</span>
            </div>
            <div className="list">
              {commits?.rightOnly.map(c => (
                <div key={c.sha} className="row" onDoubleClick={() => cherryPick(c.sha)}
                  onContextMenu={e => openMenu(e, setMenu, commitMenu(c))}>
                  <span className="mono dim" style={{ width: 80 }}>{shortSha(c.sha)}</span>
                  <span className="col">{c.subject}</span>
                  <span className="dim" style={{ width: 120, fontSize: 11 }}>{formatTime(c.author.time)}</span>
                </div>
              ))}
              {!commits?.rightOnly.length && <Empty text="无独有提交" />}
            </div>
          </div>
        </div>
      )}

      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
    </div>
  )
}
