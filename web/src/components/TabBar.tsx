import Icon from '../icons'
import type { Repo } from '../types'

interface Props {
  repos: Repo[]
  activeId: string | null
  onSelect: (id: string) => void
  onClose: (id: string) => void
  onAdd: () => void
  onPalette: () => void
  onSettings: () => void
}

export default function TabBar({ repos, activeId, onSelect, onClose, onAdd, onPalette, onSettings }: Props) {
  return (
    <div className="launcher-tabbar">
      <button className="title-icon" title="菜单" onClick={onSettings}><Icon name="Menu" size={13} /></button>
      <button className="title-icon" title="工作区"><Icon name="Workspace" size={14} /></button>
      <button className="title-icon" title="页面 (Ctrl+P)" onClick={onPalette}><Icon name="Tabs" size={13} /></button>
      <div className="tab-strip">
        {repos.map(r => (
          <div
            key={r.id}
            className={`launcher-tab ${r.id === activeId ? 'active' : ''} ${r.hasError ? 'error' : ''}`}
            onClick={() => onSelect(r.id)}
            title={r.absPath}
          >
            <Icon name="Folder" size={13} />
            <span className="tab-name">{r.name}</span>
            <button className="tab-close" title="关闭标签" onClick={e => { e.stopPropagation(); onClose(r.id) }}>
              <Icon name="Close" size={9} />
            </button>
          </div>
        ))}
      </div>
      <button className="title-icon" title="新建标签 / 注册仓库" onClick={onAdd}><Icon name="Plus" size={16} /></button>
      <button className="title-icon" title="设置" onClick={onSettings}><Icon name="Settings" size={14} /></button>
    </div>
  )
}
