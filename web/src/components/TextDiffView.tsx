import { useMemo, useState } from 'react'
import type { DiffFile, DiffLine } from '../types'
import { inlineCompare, type InlineChange } from '../inlineDiff'
import { generatePatch, flattenDiff } from '../patchGenerator'
import ContextMenu, { openMenu, type MenuItem } from './ContextMenu'

interface Props {
  file: DiffFile
  onApplyPatch: (patch: string, reverse: boolean) => Promise<void>
  onBlame?: (path: string) => void
}

/** 计算某对删除/新增行的行内高亮（与 SourceGit 一致的约束）。 */
function computeInline(delLines: DiffLine[], addLines: DiffLine[]): { del: InlineChange[]; add: InlineChange[] } {
  const del: InlineChange[] = [], add: InlineChange[] = []
  if (delLines.length !== addLines.length) return { del, add }
  for (let i = 0; i < delLines.length; i++) {
    const a = delLines[i].content, b = addLines[i].content
    if (a.length > 1024 || b.length > 1024) return { del: [], add: [] }
    const changes = inlineCompare(a, b)
    if (changes.length > 16) return { del: [], add: [] }
    for (const c of changes) {
      del.push({ deletedStart: c.deletedStart, deletedCount: c.deletedCount, addedStart: 0, addedCount: 0 })
      add.push({ deletedStart: 0, deletedCount: 0, addedStart: c.addedStart, addedCount: c.addedCount })
    }
  }
  return { del, add }
}

function renderHighlighted(text: string, ranges: { start: number; count: number }[], cls: string) {
  if (ranges.length === 0) return text
  const sorted = [...ranges].sort((a, b) => a.start - b.start)
  const parts: React.ReactNode[] = []
  let pos = 0
  for (const r of sorted) {
    if (r.start < pos || r.count <= 0) continue
    if (r.start > pos) parts.push(text.slice(pos, r.start))
    parts.push(<span key={r.start} className={cls}>{text.slice(r.start, r.start + r.count)}</span>)
    pos = r.start + r.count
  }
  if (pos < text.length) parts.push(text.slice(pos))
  return parts
}

export default function TextDiffView({ file, onApplyPatch, onBlame }: Props) {
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [busy, setBusy] = useState(false)
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null)

  const flat = useMemo(() => flattenDiff(file), [file])

  // 为每个 diff 行生成行内高亮范围（与 SourceGit 一致：仅当连续 del/add 行数相等时计算）
  const highlights = useMemo(() => {
    const map = new Map<number, { del: { start: number; count: number }[]; add: { start: number; count: number }[] }>()
    let pendingDel: { idx: number; line: DiffLine }[] = []
    let pendingAdd: { idx: number; line: DiffLine }[] = []
    const flush = () => {
      if (pendingDel.length && pendingAdd.length) {
        const r = computeInline(pendingDel.map(x => x.line), pendingAdd.map(x => x.line))
        const delRanges = r.del.map(x => ({ start: x.deletedStart, count: x.deletedCount }))
        const addRanges = r.add.map(x => ({ start: x.addedStart, count: x.addedCount }))
        pendingDel.forEach((x, i) => {
          const one = delRanges[i] ? [delRanges[i]] : []
          map.set(x.idx, { del: one, add: [] })
        })
        pendingAdd.forEach((x, i) => {
          const one = addRanges[i] ? [addRanges[i]] : []
          map.set(x.idx, { del: [], add: one })
        })
      }
      pendingDel = []; pendingAdd = []
    }
    flat.forEach((l, i) => {
      if (l.kind === 'del') pendingDel.push({ idx: i, line: { kind: 'del', content: l.content } })
      else if (l.kind === 'add') pendingAdd.push({ idx: i, line: { kind: 'add', content: l.content } })
      else flush()
    })
    flush()
    return map
  }, [flat])
  const toggle = (i: number, shift: boolean) => {
    setSelected(prev => {
      if (shift && prev.size) {
        const max = Math.max(...prev)
        const next = new Set(prev)
        for (let j = Math.min(max, i); j <= Math.max(max, i); j++) next.add(j)
        return next
      }
      const next = new Set(prev)
      if (next.has(i)) next.delete(i); else next.add(i)
      return next
    })
  }

  const apply = async (reverse: boolean) => {
    const idxs = [...selected].sort((a, b) => a - b)
    if (idxs.length === 0) return
    const isOldSide = reverse
    const patch = generatePatch({ file, start: idxs[0], end: idxs[idxs.length - 1], revert: reverse, isOldSide })
    if (!patch) return
    setBusy(true)
    try { await onApplyPatch(patch, false) } finally { setBusy(false) }
  }

  return (
    <div className="text-diff">
      <div className="diff-actions">
        <span className="dim">选择行后生成补丁（Shift 连选）</span>
        <div className="spacer" />
        {selected.size > 0 && <>
          <span className="badge">{selected.size} 行</span>
          <button className="btn sm" disabled={busy} onClick={() => apply(false)}>应用所选行</button>
          <button className="btn sm danger" disabled={busy} onClick={() => apply(true)}>还原所选行</button>
        </>}
        {onBlame && <button className="btn sm" onClick={() => onBlame(file.path)}>Blame</button>}
      </div>
      <div className="diff-body">
        {flat.map((l, i) => {
          const isSel = selected.has(i)
          const hl = highlights.get(i)
          const cls = l.kind === 'meta' ? 'diff-hunk-header' : l.kind === 'add' ? 'add' : l.kind === 'del' ? 'del' : ''
          return (
            <div key={i} className={`diff-line ${cls} ${isSel ? 'selected' : ''}`}
              onClick={e => toggle(i, e.shiftKey)}
              onContextMenu={e => {
                const lineText = l.content
                openMenu(e, setMenu, [
                  { label: '复制', icon: 'Copy', run: () => navigator.clipboard?.writeText(lineText) },
                  { label: '复制为补丁', icon: 'Copy', run: () => {
                    const patch = generatePatch({ file, start: i, end: i })
                    if (patch) navigator.clipboard?.writeText(patch)
                  } },
                ])
              }}>
              <div className="diff-sign">{l.kind === 'add' ? '+' : l.kind === 'del' ? '-' : l.kind === 'meta' ? '@' : ' '}</div>
              <div className="diff-text">
                {l.kind === 'add'
                  ? renderHighlighted(l.content, hl?.add || [], 'inline-hl')
                  : l.kind === 'del'
                    ? renderHighlighted(l.content, hl?.del || [], 'inline-hl')
                    : l.content}
              </div>
            </div>
          )
        })}
      </div>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
    </div>
  )
}
