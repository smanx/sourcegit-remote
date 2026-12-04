import { useEffect, useState } from 'react'
import { api } from '../api'
import type { Repo, TreeEntry } from '../types'
import { Empty, formatTime, useToast } from './common'
import ContextMenu, { openMenu, type MenuItem } from './ContextMenu'

interface Props {
  repo: Repo
  rev?: string
  initialPath?: string
  onBlame: (path: string, rev: string) => void
  onDirHistory: (dir: string) => void
  onFileHistory?: (path: string) => void
}

export default function TreeView({ repo, rev, initialPath, onBlame, onDirHistory, onFileHistory }: Props) {
  const toast = useToast()
  const [prefix, setPrefix] = useState('')
  const [entries, setEntries] = useState<TreeEntry[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [content, setContent] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null)
  const [filter, setFilter] = useState('')

  useEffect(() => {
    setPrefix(initialPath ? initialPath.split('/').slice(0, -1).join('/') : '')
    setSelected(null)
    setContent(null)
  }, [repo.id, rev, initialPath])

  useEffect(() => {
    setLoading(true)
    api.tree(repo.id, rev, prefix).then(setEntries).catch(toast.error).finally(() => setLoading(false))
  }, [repo.id, rev, prefix, toast])

  // 从工作区双击文件时，直接进入文件树并打开内容
  useEffect(() => {
    if (!initialPath || loading) return
    let cancelled = false
    api.file(repo.id, rev || 'HEAD', initialPath)
      .then(text => { if (!cancelled) { setSelected(initialPath); setContent(text) } })
      .catch(() => {})
    return () => { cancelled = true }
  }, [repo.id, rev, initialPath, loading])

  const open = async (e: TreeEntry) => {
    if (e.type === 'tree' || e.type === 'submodule') {
      setPrefix(e.path)
      setSelected(null)
      setContent(null)
      return
    }
    setSelected(e.path)
    try {
      const text = await api.file(repo.id, rev || 'HEAD', e.path)
      setContent(text)
    } catch (err) {
      setContent(null)
      toast.error(err)
    }
  }

  const shown = filter.trim() ? entries.filter(e => e.path.toLowerCase().includes(filter.trim().toLowerCase())) : entries

  return (
    <div className="content">
      <div className="toolbar" style={{ height: 34, minHeight: 34 }}>
        <button className="btn sm" disabled={!prefix} onClick={() => setPrefix(prefix.split('/').slice(0, -1).join('/'))}>↑ 上级</button>
        <span className="mono dim">{rev || 'HEAD'}{prefix ? '/' + prefix : ''}</span>
        <div className="spacer" />
        <input className="txt" placeholder="筛选…" value={filter} onChange={e => setFilter(e.target.value)} style={{ width: 160, height: 26 }} />
      </div>
      <div className="split">
        <div className="pane" style={{ flex: '0 0 40%' }}>
          <div className="pane-head"><span>文件</span><span className="spacer" />
            <button className="btn sm" onClick={() => onDirHistory(prefix)}>目录历史</button>
            <span className="dim">{shown.length} 项</span></div>
          <div className="list">
            <div className="row row-head"><div style={{ width: 24 }} /><div className="col">名称</div><div style={{ width: 70 }}>大小</div></div>
            {shown.length === 0 && <Empty text={loading ? '加载中…' : '空目录'} />}
            {shown.map(e => (
              <div key={e.path} className={`row ${selected === e.path ? 'selected' : ''}`} onClick={() => open(e)} onDoubleClick={() => open(e)}
                onContextMenu={ev => {
                  const items: MenuItem[] = e.type === 'tree' ? [
                    { label: '目录历史', icon: 'Histories', run: () => onDirHistory(e.path) },
                    { separator: true },
                    { label: '复制相对路径', icon: 'Copy', run: () => navigator.clipboard?.writeText(e.path) },
                    { label: '复制完整路径', icon: 'Copy', run: () => navigator.clipboard?.writeText(`${repo.absPath}/${e.path}`) },
                  ] : [
                    { label: '打开文件', icon: 'OpenWith', run: () => open(e) },
                    { label: '另存为...', icon: 'Save', run: () => {
                      const url = api.fileBlob(repo.id, rev || 'HEAD', e.path)
                      const a = document.createElement('a'); a.href = url; a.download = e.name; a.click()
                    } },
                    { separator: true },
                    { label: '文件历史', icon: 'Histories', run: () => onFileHistory?.(e.path) },
                    { label: 'Blame', icon: 'Blame', run: () => onBlame(e.path, rev || 'HEAD') },
                    { separator: true },
                    { label: '复制相对路径', icon: 'Copy', run: () => navigator.clipboard?.writeText(e.path) },
                    { label: '复制完整路径', icon: 'Copy', run: () => navigator.clipboard?.writeText(`${repo.absPath}/${e.path}`) },
                  ]
                  openMenu(ev, setMenu, items)
                }}>
                <div style={{ width: 24 }}>{e.type === 'tree' ? '📁' : e.type === 'submodule' ? '▣' : '📄'}</div>
                <div className="col mono">{e.name}</div>
                <div className="dim" style={{ width: 70, textAlign: 'right' }}>{e.type === 'blob' ? formatSize(e.size || 0) : ''}</div>
              </div>
            ))}
          </div>
        </div>
        <div className="pane" style={{ flex: 1 }}>
          <div className="pane-head">
            <span className="mono">{selected || '文件内容'}</span>
            <div className="spacer" />
            {selected && <>
              <a className="btn sm" href={api.fileBlob(repo.id, rev || 'HEAD', selected)} target="_blank" rel="noreferrer">打开原始</a>
              <button className="btn sm" onClick={() => onBlame(selected, rev || 'HEAD')}>Blame</button>
            </>}
          </div>
          <div className="list">
            {content === null ? <Empty text="选择文件查看内容" /> : (
              <pre className="mono" style={{ margin: 0, padding: 12, whiteSpace: 'pre', fontSize: 12, lineHeight: 1.5 }}>{content}</pre>
            )}
          </div>
        </div>
      </div>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
    </div>
  )
}

function formatSize(n: number) {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} K`
  return `${(n / 1024 / 1024).toFixed(1)} M`
}
