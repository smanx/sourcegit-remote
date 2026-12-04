import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api'
import Icon from '../icons'
import type { Repo } from '../types'
import { Modal, useToast } from './common'

interface Props {
  repo: Repo
  path: string
  onClose: () => void
  onSaved: () => void
}

type Side = 'ours' | 'theirs' | 'both' | null

interface Region {
  start: number           // 在原始文件中的起始行
  end: number             // 结束行（不含）
  ours: string[]
  theirs: string[]
  startMarker: string
  separatorMarker: string
  endMarker: string
  resolution: Side
  bothMineFirst: boolean
}

interface DisplayLine {
  text: string
  kind: 'common' | 'ours' | 'theirs' | 'marker' | 'resolved'
  region?: number
}

/**
 * 解析工作区文件中的冲突标记（对应 MergeConflictEditor.ParseOriginalContent）。
 * 支持 diff3 的 ||||||| base 段。
 */
function parseConflicts(content: string): { lines: string[]; regions: Region[] } {
  const lines = content.split('\n')
  const regions: Region[] = []
  let i = 0
  while (i < lines.length) {
    if (lines[i].startsWith('<<<<<<<')) {
      const start = i
      const startMarker = lines[i]
      const ours: string[] = []
      let separatorMarker = '======='
      i++
      while (i < lines.length && !lines[i].startsWith('=======') && !lines[i].startsWith('|||||||')) {
        ours.push(lines[i]); i++
      }
      if (lines[i]?.startsWith('|||||||')) {
        // diff3 base 段：跳过
        i++
        while (i < lines.length && !lines[i].startsWith('=======')) i++
      }
      if (lines[i]?.startsWith('=======')) {
        separatorMarker = lines[i]
        i++
      }
      const theirs: string[] = []
      while (i < lines.length && !lines[i].startsWith('>>>>>>>')) {
        theirs.push(lines[i]); i++
      }
      const endMarker = lines[i]?.startsWith('>>>>>>>') ? lines[i] : '>>>>>>>'
      if (lines[i]?.startsWith('>>>>>>>')) i++
      regions.push({ start, end: i, ours, theirs, startMarker, separatorMarker, endMarker, resolution: null, bothMineFirst: true })
    } else i++
  }
  return { lines, regions }
}

/** 构造三栏显示数据，保证三栏行数对齐（对应 RefreshDisplayData）。 */
function buildPanels(lines: string[], regions: Region[]): { ours: DisplayLine[]; theirs: DisplayLine[]; result: DisplayLine[] } {
  const ours: DisplayLine[] = []
  const theirs: DisplayLine[] = []
  const result: DisplayLine[] = []
  let cursor = 0

  regions.forEach((r, ri) => {
    // 冲突前的公共部分
    for (let i = cursor; i < r.start; i++) {
      const l: DisplayLine = { text: lines[i], kind: 'common' }
      ours.push(l); theirs.push({ ...l }); result.push({ ...l })
    }

    const regionHeight = r.end - r.start

    // MINE 栏：先显示 ours 内容，再补空行使本块占 regionHeight 行
    r.ours.forEach(t => ours.push({ text: t, kind: 'ours', region: ri }))
    for (let i = r.ours.length; i < regionHeight; i++) ours.push({ text: '', kind: 'common' })

    // THEIRS 栏：先补空行（ours 占用行数），再显示 theirs 内容
    const theirsPad = Math.max(0, regionHeight - r.theirs.length)
    for (let i = 0; i < theirsPad; i++) theirs.push({ text: '', kind: 'common' })
    r.theirs.forEach(t => theirs.push({ text: t, kind: 'theirs', region: ri }))
    while (theirs.length < ours.length) theirs.push({ text: '', kind: 'common' })

    // RESULT 栏
    if (r.resolution === 'ours') {
      r.ours.forEach(t => result.push({ text: t, kind: 'resolved', region: ri }))
    } else if (r.resolution === 'theirs') {
      r.theirs.forEach(t => result.push({ text: t, kind: 'resolved', region: ri }))
    } else if (r.resolution === 'both') {
      const first = r.bothMineFirst ? r.ours : r.theirs
      const second = r.bothMineFirst ? r.theirs : r.ours
      ;[...first, ...second].forEach(t => result.push({ text: t, kind: 'resolved', region: ri }))
    } else {
      result.push({ text: r.startMarker, kind: 'marker', region: ri })
      r.ours.forEach(t => result.push({ text: t, kind: 'ours', region: ri }))
      result.push({ text: r.separatorMarker, kind: 'marker', region: ri })
      r.theirs.forEach(t => result.push({ text: t, kind: 'theirs', region: ri }))
      result.push({ text: r.endMarker, kind: 'marker', region: ri })
    }
    while (result.length < ours.length) result.push({ text: '', kind: 'common' })

    cursor = r.end
  })

  for (let i = cursor; i < lines.length; i++) {
    const l: DisplayLine = { text: lines[i], kind: 'common' }
    ours.push(l); theirs.push({ ...l }); result.push({ ...l })
  }
  return { ours, theirs, result }
}

/** 生成最终保存内容：把每个冲突区替换为选定内容。 */
function renderFinal(lines: string[], regions: Region[]): string {
  const out: string[] = []
  let cursor = 0
  for (const r of regions) {
    for (let i = cursor; i < r.start; i++) out.push(lines[i])
    if (r.resolution === 'ours') out.push(...r.ours)
    else if (r.resolution === 'theirs') out.push(...r.theirs)
    else if (r.resolution === 'both') {
      out.push(...(r.bothMineFirst ? [...r.ours, ...r.theirs] : [...r.theirs, ...r.ours]))
    } else {
      out.push(r.startMarker, ...r.ours, r.separatorMarker, ...r.theirs, r.endMarker)
    }
    cursor = r.end
  }
  for (let i = cursor; i < lines.length; i++) out.push(lines[i])
  return out.join('\n')
}

export default function ConflictEditor({ repo, path, onClose, onSaved }: Props) {
  const toast = useToast()
  const [lines, setLines] = useState<string[]>([])
  const [regions, setRegions] = useState<Region[]>([])
  const [busy, setBusy] = useState(false)
  const [activeRegion, setActiveRegion] = useState<number | null>(null)
  const resultRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    // 读取工作区原始文件（含冲突标记）
    fetch(`/api/repos/${repo.id}/file?worktree=1&path=${encodeURIComponent(path)}`)
      .then(r => { if (!r.ok) throw new Error('读取工作区文件失败'); return r.text() })
      .then(text => {
        const parsed = parseConflicts(text)
        setLines(parsed.lines)
        setRegions(parsed.regions)
        if (parsed.regions.length === 0) toast.push('该文件中未检测到冲突标记', 'error')
      })
      .catch(e => toast.error(e))
  }, [repo.id, path])

  const panels = useMemo(() => buildPanels(lines, regions), [lines, regions])
  const unresolved = regions.filter(r => !r.resolution).length

  const resolve = (index: number, side: Side) => {
    setRegions(prev => prev.map((r, i) => i === index ? { ...r, resolution: side } : r))
  }

  const gotoRegion = (index: number) => {
    setActiveRegion(index)
    const el = resultRef.current?.querySelector(`[data-region="${index}"]`)
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }

  const save = async () => {
    if (unresolved > 0) { toast.push(`还有 ${unresolved} 个冲突未解决`, 'error'); return }
    setBusy(true)
    try {
      const content = renderFinal(lines, regions)
      const csrf = (document.cookie.match(/sg_csrf=([^;]*)/) || [])[1] || ''
      const res = await fetch(`/api/repos/${repo.id}/file?path=${encodeURIComponent(path)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'text/plain', 'X-CSRF-Token': csrf },
        body: content,
      })
      if (!res.ok) throw new Error(await res.text())
      await api.stage(repo.id, [path])
      toast.push('冲突已解决并暂存', 'success')
      onSaved(); onClose()
    } catch (e) { toast.error(e) } finally { setBusy(false) }
  }

  const renderPane = (title: string, cls: string, data: DisplayLine[], interactive: boolean) => (
    <div className={`conflict-pane ${cls}`}>
      <div className="conflict-pane-head"><Icon name="Branch" size={13} /> {title}</div>
      <div className={`conflict-code ${interactive ? 'clickable' : ''}`}>
        {data.map((l, i) => (
          <div
            key={i}
            className={`conflict-line ${l.kind === 'ours' ? 'conflict-ours' : l.kind === 'theirs' ? 'conflict-theirs' : l.kind === 'marker' ? 'marker' : l.kind === 'resolved' ? 'resolved' : ''}`}
            data-region={l.region}
            onClick={() => l.region !== undefined && interactive && setActiveRegion(l.region)}
          >
            <span className="line-no">{i + 1}</span>
            <span className="line-text">{l.text || ' '}</span>
          </div>
        ))}
      </div>
    </div>
  )

  return (
    <Modal title={`冲突编辑器 — ${path}`} onClose={onClose} width={1200} footer={null}>
      <div className="conflict-editor">
        <div className="conflict-toolbar">
          <span className={unresolved === 0 ? 'green' : 'red'}>
            {unresolved === 0 ? '所有冲突已解决' : `${unresolved} 个冲突未解决`}
          </span>
          <div className="spacer" />
          <button className="btn sm" disabled={!regions.length} onClick={() => gotoRegion(Math.max(0, (activeRegion ?? 0) - 1))}>上一个</button>
          <button className="btn sm" disabled={!regions.length} onClick={() => gotoRegion(Math.min(regions.length - 1, (activeRegion ?? -1) + 1))}>下一个</button>
          <button className="btn sm primary" disabled={busy || unresolved > 0} onClick={save}>保存并暂存</button>
          <button className="btn sm" onClick={onClose}>取消</button>
        </div>

        <div className="conflict-panes">
          {renderPane('MINE（当前分支）', 'mine', panels.ours, false)}
          {renderPane('THEIRS（来源）', 'theirs', panels.theirs, false)}
          <div ref={resultRef}>
            {renderPane('RESULT', 'result', panels.result, true)}
          </div>
        </div>

        <div className="conflict-region-list">
          {regions.map((r, i) => (
            <div key={i} className={`conflict-region-item ${activeRegion === i ? 'active' : ''}`} onClick={() => gotoRegion(i)}>
              <span className="badge">#{i + 1}</span>
              <span className="dim" style={{ fontSize: 10 }}>{r.startMarker.replace(/^<<<<<<<\s*/, '')}</span>
              <button className="btn sm" onClick={e => { e.stopPropagation(); resolve(i, 'ours') }}>用 Mine</button>
              <button className="btn sm" onClick={e => { e.stopPropagation(); resolve(i, 'theirs') }}>用 Theirs</button>
              <button className="btn sm" onClick={e => { e.stopPropagation(); resolve(i, 'both') }}>两者都要</button>
              {r.resolution && <button className="btn sm danger" onClick={e => { e.stopPropagation(); resolve(i, null) }}>撤销</button>}
              {r.resolution === 'both' && <button className="btn sm" onClick={e => { e.stopPropagation(); setRegions(prev => prev.map((x, j) => j === i ? { ...x, bothMineFirst: !x.bothMineFirst } : x)) }}>交换顺序</button>}
            </div>
          ))}
        </div>
      </div>
    </Modal>
  )
}
