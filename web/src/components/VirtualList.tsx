import { useMemo, useRef, useState } from 'react'

interface Props<T> {
  items: T[]
  rowHeight: number
  height: number
  overscan?: number
  renderRow: (item: T, index: number, top: number) => React.ReactNode
  className?: string
}

/** 简单虚拟滚动：仅渲染可视区 + overscan 行。 */
export default function VirtualList<T>({ items, rowHeight, height, overscan = 8, renderRow, className }: Props<T>) {
  const ref = useRef<HTMLDivElement>(null)
  const [scrollTop, setScrollTop] = useState(0)
  const total = items.length * rowHeight
  const start = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan)
  const end = Math.min(items.length, Math.ceil((scrollTop + height) / rowHeight) + overscan)
  const visible = useMemo(() => items.slice(start, end).map((item, i) => ({ item, index: start + i })), [items, start, end])

  return (
    <div ref={ref} className={className || 'virtual-list'}
      style={{ overflow: 'auto', height, position: 'relative' }}
      onScroll={e => setScrollTop((e.target as HTMLDivElement).scrollTop)}>
      <div style={{ height: total, position: 'relative' }}>
        {visible.map(({ item, index }) => (
          <div key={index} style={{ position: 'absolute', top: index * rowHeight, left: 0, right: 0, height: rowHeight, overflow: 'hidden' }}>
            {renderRow(item, index, index * rowHeight)}
          </div>
        ))}
      </div>
    </div>
  )
}
