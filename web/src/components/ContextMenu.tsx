import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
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

/** 通用右键菜单：支持分隔线、图标、快捷键提示、子菜单、禁用态、多菜单互斥。 */
export default function ContextMenu({ x, y, items, onClose }: Props) {
  const [openSub, setOpenSub] = useState<number | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  // 用 ref 保存最新的 onClose，避免父组件每次渲染重建函数导致监听反复注册/卸载
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current && e.target instanceof Node && ref.current.contains(e.target)) return
      onCloseRef.current()
    }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onCloseRef.current() }
    const otherOpen = () => onCloseRef.current()

    // 先通知其它菜单关闭，再注册自己的监听，避免自己关掉自己。
    window.dispatchEvent(new Event('sg-contextmenu-open'))
    window.addEventListener('sg-contextmenu-open', otherOpen)
    // 关键：不监听 contextmenu 关闭。右键打开新菜单时，旧菜单的 contextmenu
    // 监听会在新菜单 setState 之后触发，把刚打开的菜单立刻关掉，表现为"右键没反应"。
    // 下一次右键的 mousedown 已经足以关闭旧菜单。
    window.addEventListener('mousedown', close)
    window.addEventListener('click', close)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('sg-contextmenu-open', otherOpen)
      window.removeEventListener('mousedown', close)
      window.removeEventListener('click', close)
      window.removeEventListener('keydown', key)
    }
  }, [])

  // 贴边定位：菜单不超出视口
  const menuH = Math.min(items.reduce((n, it) => n + (it.separator ? 9 : 28), 8), 520)
  const px = Math.max(0, Math.min(x, window.innerWidth - 210))
  const py = Math.max(0, Math.min(y, window.innerHeight - menuH - 8))

  const menu = (
    <div ref={ref} className="context-menu" style={{ left: px, top: py }} onMouseDown={e => e.stopPropagation()}>
      {items.map((item, i) => item.separator ? (
        <div key={i} className="context-sep" />
      ) : (
        <div key={i} className={`context-item-wrap ${item.disabled ? 'disabled' : ''}`}
          onMouseEnter={() => setOpenSub(item.submenu ? i : null)}>
          <div className={`context-item ${item.danger ? 'danger' : ''}`}
            onClick={() => {
              if (item.disabled || item.submenu) return
              item.run?.()
              onCloseRef.current()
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
                  onClick={() => { if (sub.disabled) return; sub.run?.(); onCloseRef.current() }}>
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

  // 渲染到 body，避免被父容器的 overflow / transform / z-index 裁切
  return createPortal(menu, document.body)
}

/** 生成打开右键菜单的 onContextMenu 处理器。 */
export function openMenu(e: React.MouseEvent, setMenu: (m: { x: number; y: number; items: MenuItem[] } | null) => void, items: MenuItem[]) {
  e.preventDefault()
  e.stopPropagation()
  setMenu({ x: e.clientX, y: e.clientY, items })
}
