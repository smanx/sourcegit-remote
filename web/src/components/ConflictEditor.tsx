import { useEffect, useMemo, useState } from 'react'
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
  start: number
  end: number
  ours: string[]
  theirs: string[]
  resolution: Side
}

/** 解析工作区文件中的冲突标记（对应 MergeConflictEditor.ParseOriginalContent）。 */
function parseConflicts(content: string): { lines: string[]; regions: Region[] } {
  const lines = content.split('\n')
  const regions: Region[] = []
  let i = 0
  while (i < lines.length) {
    if (lines[i].startsWith('<<<<<<<')) {
      const start = i
      const ours: string[] = []
      const theirs: string[] = []
      i++
      while (i < lines.length && !lines[i].startsWith('=======') && !lines[i].startsWith('|||||||')) {
        ours.push(lines[i]); i++
      }
      if (lines[i]?.startsWith('|||||||')) {
        i++
        while (i < lines.length && !lines[i].startsWith('=======')) i++
      }
      if (lines[i]?.startsWith('=======')) i++
      while (i < lines.length && !lines[i].startsWith('>>>>>>>')) {
        theirs.push(lines[i]); i++
      }
      if (lines[i]?.startsWith('>>>>>>>')) i++
      regions.push({ start, end: i, ours, theirs, resolution: null })
    } else i++
  }
  return { lines, regions }
}

function renderResult(lines: string[], regions: Region[]): string[] {
  const out: string[] = []
  let cursor = 0
  for (const r of regions) {
    for (let i = cursor; i < r.start; i++) out.push(lines[i])
    if (r.resolution === 'ours') out.push(...r.ours)
    else if (r.resolution === 'theirs') out.push(...r.theirs)
    else if (r.resolution === 'both') out.push(...r.ours, ...r.theirs)
    else {
      out.push('<<<<<<< MINE')
      out.push(...r.ours)
      out.push('=======')
      out.push(...r.theirs)
      out.push('>>>>>>> THEIRS')
    }
    cursor = r.end
  }
  for (let i = cursor; i < lines.length; i++) out.push(lines[i])
  return out
}

export default function ConflictEditor({ repo, path, onClose, onSaved }: Props) {
  const toast = useToast()
  const [content, setContent] = useState('')
  const [regions, setRegions] = useState<Region[]>([])
  const [lines, setLines] = useState<string[]>([])
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    // 读取工作区文件（文件内容 API 用 HEAD rev，这里用空 rev 取工作区）
    fetch(`/api/repos/${repo.id}/file?rev=&path=${encodeURIComponent(path)}`)
      .then(r => r.text())
      .then(text => {
        const parsed = parseConflicts(text)
        setContent(text); setLines(parsed.lines); setRegions(parsed.regions)
      })
      .catch(e => toast.error(e))
  }, [repo.id, path])

  const unresolved = regions.filter(r => !r.resolution).length

  const resolve = (index: number, side: Side) => {
    setRegions(prev => {
      const next = [...prev]
      next[index] = { ...next[index], resolution: side }
      return next
    })
  }

  const result = useMemo(() => renderResult(lines, regions), [lines, regions])

  const save = async () => {
    if (unresolved > 0) { toast.push(`还有 ${unresolved} 个冲突未解决`, 'error'); return }
    setBusy(true)
    try {
      // 通过 apply patch 之外的路径写回：先写文件（用 commit stage API 的 patch 机制不适用）
      // 这里用 Blob API：后端提供 PUT /api/repos/:id/file 写入工作区文件
      const res = await fetch(`/api/repos/${repo.id}/file?path=${encodeURIComponent(path)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'text/plain', 'X-CSRF-Token': (document.cookie.match(/sg_csrf=([^;]*)/) || [])[1] || '' },
        body: result.join('\n'),
      })
      if (!res.ok) throw new Error(await res.text())
      await fetch(`/api/repos/${repo.id}/stage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': (document.cookie.match(/sg_csrf=([^;]*)/) || [])[1] || '' },
        body: JSON.stringify({ files: [path] }),
      })
      toast.push('冲突已解决并暂存', 'success')
      onSaved(); onClose()
    } catch (e) { toast.error(e) } finally { setBusy(false) }
  }

  return (
    <Modal title={`冲突编辑器 — ${path}`} onClose={onClose} width={1100} footer={<>
      <span className="dim">{unresolved === 0 ? '所有冲突已解决' : `${unresolved} 个冲突未解决`}</span>
      <div className="spacer" />
      <button className="btn" onClick={onClose}>取消</button>
      <button className="btn primary" disabled={busy || unresolved > 0} onClick={save}>保存并暂存</button>
    </>}>
      <div className="conflict-editor">
        <div className="conflict-panes">
          <div className="conflict-pane mine">
            <div className="conflict-pane-head"><Icon name="Branch" size={13} /> MINE（当前分支）</div>
            <div className="conflict-code">
              {lines.map((l, i) => <div key={i} className="conflict-line">{l}</div>)}
            </div>
          </div>
          <div className="conflict-pane theirs">
            <div className="conflict-pane-head"><Icon name="Branch" size={13} /> THEIRS（来源）</div>
            <div className="conflict-code">
              {lines.map((l, i) => <div key={i} className="conflict-line">{l}</div>)}
            </div>
          </div>
        </div>
        <div className="conflict-pane result" style={{ flex: 1 }}>
          <div className="conflict-pane-head"><Icon name="Check" size={13} /> RESULT</div>
          <div className="conflict-code">
            {result.map((l, i) => <div key={i} className={`conflict-line ${l.startsWith('<<<<<<<') ? 'marker' : ''}`}>{l}</div>)}
          </div>
        </div>
        <div className="conflict-tools">
          {regions.map((r, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '2px 6px', border: '1px solid var(--border2)', borderRadius: 4 }}>
              <span className="dim">冲突 {i + 1}</span>
              <button className="btn sm" onClick={() => resolve(i, 'ours')}>用 Mine</button>
              <button className="btn sm" onClick={() => resolve(i, 'theirs')}>用 Theirs</button>
              <button className="btn sm" onClick={() => resolve(i, 'both')}>两者都要</button>
              {r.resolution && <button className="btn sm danger" onClick={() => resolve(i, null)}>撤销</button>}
            </div>
          ))}
        </div>
      </div>
    </Modal>
  )
}
