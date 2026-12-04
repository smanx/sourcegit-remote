import { useEffect, useRef, useState } from 'react'
import Icon from '../icons'

export interface MenuItem {
  label?: string
  icon?: string
  danger?: boolean
  disabled?: boolean
  separator?: boolean
  shortcut?: string
  submenu?: MenuItem[]
  run?: () => void
}

interface Props {
  x: number
  y: number
  items: MenuItem[]
  onClose: () => void
}

/** 通用右键菜单：支持分隔线、图标、快捷键提示、子菜单、禁用态。 */
export default function ContextMenu({ x, y, items, onClose }: Props) {
  const [openSub, setOpenSub] = useState<number | null>(null)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    const otherOpen = () => onClose()
    // 延迟绑定，避免与触发右键的同一事件冲突；
    // 先通知其它实例关闭，再注册自己的监听，避免自己关掉自己。
    const t = setTimeout(() => {
      window.dispatchEvent(new Event('sg-contextmenu-open'))
      window.addEventListener('sg-contextmenu-open', otherOpen)
      window.addEventListener('mousedown', close)
      window.addEventListener('contextmenu', close)
      window.addEventListener('click', close)
      window.addEventListener('keydown', key)
    }, 0)
    return () => {
      clearTimeout(t)
      window.removeEventListener('sg-contextmenu-open', otherOpen)
      window.removeEventListener('mousedown', close)
      window.removeEventListener('contextmenu', close)
      window.removeEventListener('click', close)
      window.removeEventListener('keydown', key)
    }
  }, [onClose])

  const px = Math.min(x, window.innerWidth - 230)
  const py = Math.min(y, window.innerHeight - Math.min(items.length * 30 + 16, 520))

  return (
    <div ref={ref} className="context-menu" style={{ left: px, top: py }} onMouseDown={e => e.stopPropagation()}>
      {items.map((item, i) => item.separator ? (
        <div key={i} className="context-sep" />
      ) : (
        <div key={i} className={`context-item-wrap ${item.disabled ? 'disabled' : ''}`}
          onMouseEnter={() => setOpenSub(item.submenu ? i : null)}>
          <div className={`context-item ${item.danger ? 'danger' : ''}`}
            onClick={() => {
              if (item.disabled) return
              if (item.submenu) return
              item.run?.()
              onClose()
            }}>
            <span className="ctx-icon">{item.icon ? <Icon name={item.icon} size={13} /> : null}</span>
            <span className="ctx-label">{item.label}</span>
            {item.shortcut && <span className="ctx-shortcut">{item.shortcut}</span>}
            {item.submenu && <span className="ctx-arrow">›</span>}
          </div>
          {item.submenu && openSub === i && (
            <div className="context-submenu">
              {item.submenu.map((sub, j) => sub.separator ? <div key={j} className="context-sep" /> : (
                <div key={j} className={`context-item ${sub.danger ? 'danger' : ''} ${sub.disabled ? 'disabled' : ''}`}
                  onClick={() => { if (sub.disabled) return; sub.run?.(); onClose() }}>
                  <span className="ctx-icon">{sub.icon ? <Icon name={sub.icon} size={13} /> : null}</span>
                  <span className="ctx-label">{sub.label}</span>
                  {sub.shortcut && <span className="ctx-shortcut">{sub.shortcut}</span>}
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

/** 生成打开右键菜单的 onContextMenu 处理器。 */
export function openMenu(e: React.MouseEvent, setMenu: (m: { x: number; y: number; items: MenuItem[] } | null) => void, items: MenuItem[]) {
  e.preventDefault()
  e.stopPropagation()
  setMenu({ x: e.clientX, y: e.clientY, items })
}
