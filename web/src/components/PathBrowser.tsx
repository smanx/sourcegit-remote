import { useEffect, useState } from 'react'
import { api } from '../api'
import Icon from '../icons'
import { useToast } from './common'
import ContextMenu, { openMenu, type MenuItem } from './ContextMenu'

interface Props {
  initialPath?: string
  onSelect: (path: string) => void
  onClose: () => void
}

interface FsItem {
  name: string
  path: string
  dir: boolean
  repo: boolean
}

/** 服务端目录浏览器：可手动输入路径，也可点击目录逐层浏览（对应原版 OpenLocalRepository）。 */
export default function PathBrowser({ initialPath, onSelect, onClose }: Props) {
  const toast = useToast()
  const [input, setInput] = useState(initialPath || '')
  const [current, setCurrent] = useState('')
  const [parent, setParent] = useState('')
  const [items, setItems] = useState<FsItem[]>([])
  const [loading, setLoading] = useState(false)
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null)

  const browse = async (path: string) => {
    setLoading(true)
    try {
      const r = await api.browseFS(path)
      setCurrent(r.path)
      setParent(r.parent)
      setItems(r.items)
      setInput(r.path)
    } catch (e) { toast.error(e) } finally { setLoading(false) }
  }

  useEffect(() => { browse(initialPath || '') }, [initialPath])

  const itemMenu = (it: FsItem): MenuItem[] => [
    ...(it.dir ? [{ label: '进入目录', icon: 'Folder.Open', run: () => browse(it.path) }] : []),
    { label: '选择此路径', icon: 'Check', run: () => onSelect(it.path) },
    { separator: true },
    { label: '复制路径', icon: 'Copy', run: () => navigator.clipboard?.writeText(it.path) },
    { label: '复制名称', icon: 'Copy', run: () => navigator.clipboard?.writeText(it.name) },
  ]

  const blankMenu = (): MenuItem[] => [
    { label: '刷新', icon: 'AutoFetch', run: () => browse(current) },
    { label: '选择当前路径', icon: 'Check', disabled: !current, run: () => onSelect(current) },
    { separator: true },
    { label: '复制当前路径', icon: 'Copy', disabled: !current, run: () => navigator.clipboard?.writeText(current) },
  ]

  return (
    <div className="path-browser">
      <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
        <input className="txt" value={input} onChange={e => setInput(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') browse(input) }}
          placeholder="输入目录路径后回车" style={{ flex: 1 }} />
        <button className="btn" onClick={() => browse(input)} disabled={loading}>前往</button>
      </div>

      <div className="path-browser-toolbar">
        <button className="btn sm" disabled={!parent || parent === current} onClick={() => browse(parent)}>
          <Icon name="Up" size={13} /> 上级
        </button>
        <span className="mono dim" style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }} title={current}>{current || '—'}</span>
        <button className="btn sm" onClick={() => browse('')}>根目录</button>
      </div>

      <div className="path-browser-list" onContextMenu={e => { if (e.target === e.currentTarget) openMenu(e, setMenu, blankMenu()) }}>
        {loading && <div className="loading">加载中…</div>}
        {!loading && items.length === 0 && <div className="empty">此目录为空或不可访问</div>}
        {items.map(it => (
          <div key={it.path} className={`row ${it.repo ? 'repo-hit' : ''}`} onDoubleClick={() => browse(it.path)}
            onContextMenu={e => openMenu(e, setMenu, itemMenu(it))}>
            <Icon name={it.repo ? 'Folder.Open' : it.dir ? 'Folder' : 'File'} size={14}
              className={it.repo ? 'green' : it.dir ? 'yellow' : 'dim'} />
            <span className="col mono" title={it.path}>{it.name}</span>
            {it.repo && <span className="badge head">Git 仓库</span>}
            {it.dir && <button className="btn sm" onClick={() => browse(it.path)}>进入</button>}
          </div>
        ))}
      </div>

      <div className="path-browser-footer">
        <span className="dim" style={{ fontSize: 11 }}>双击目录进入；可手动输入路径</span>
        <div className="spacer" />
        <button className="btn" onClick={onClose}>取消</button>
        <button className="btn primary" disabled={!input.trim()} onClick={() => onSelect(input.trim())}>选择此路径</button>
      </div>

      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
    </div>
  )
}
