import { useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import type { DiffFile } from '../types'

interface Props {
  repoId: string
  file: DiffFile
  rev?: string
  worktree?: boolean
}

/** 十六进制查看器（对应原项目 BinaryFileViewer），支持 GotoAddress。 */
export default function BinaryFileViewer({ repoId, file, rev, worktree }: Props) {
  const [bytes, setBytes] = useState<Uint8Array>(new Uint8Array(0))
  const [error, setError] = useState('')
  const [goto, setGoto] = useState('')
  const [offset, setOffset] = useState(0)
  const ROWS = 16
  const PAGE = 512

  useEffect(() => {
    const url = worktree
      ? `/api/repos/${repoId}/file?path=${encodeURIComponent(file.path)}&worktree=1`
      : api.fileBlob(repoId, rev || 'HEAD', file.path)
    fetch(url).then(r => {
      if (!r.ok) throw new Error(String(r.status))
      return r.arrayBuffer()
    }).then(buf => setBytes(new Uint8Array(buf))).catch(e => setError(String(e)))
  }, [repoId, file.path, rev, worktree])

  const rows = useMemo(() => {
    const out: { addr: number; hex: string; ascii: string }[] = []
    for (let base = offset; base < Math.min(offset + PAGE, bytes.length); base += ROWS) {
      let hex = '', ascii = ''
      for (let i = 0; i < ROWS; i++) {
        const b = bytes[base + i]
        if (b === undefined) { hex += '   '; ascii += ' ' }
        else {
          hex += b.toString(16).padStart(2, '0') + ' '
          ascii += b >= 32 && b <= 126 ? String.fromCharCode(b) : '.'
        }
      }
      out.push({ addr: base, hex, ascii })
    }
    return out
  }, [bytes, offset])

  const doGoto = () => {
    const v = goto.trim().replace(/^0x/i, '')
    const n = parseInt(v, v.includes('x') ? 16 : 16)
    if (!isNaN(n)) setOffset(Math.max(0, Math.min(n - (n % ROWS), Math.max(0, bytes.length - 1))))
  }

  if (error) return <div className="dim" style={{ padding: 12 }}>无法读取文件：{error}</div>

  return (
    <div className="hex-viewer" style={{ fontFamily: 'var(--mono)', fontSize: 12 }}>
      <div style={{ display: 'flex', gap: 6, alignItems: 'center', padding: '4px 0' }}>
        <span className="dim">共 {bytes.length} 字节</span>
        <div style={{ flex: 1 }} />
        <input className="txt" value={goto} onChange={e => setGoto(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') doGoto() }} placeholder="地址 (hex)" style={{ width: 120, height: 24 }} />
        <button className="btn sm" onClick={doGoto}>跳转</button>
        <button className="btn sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>上一页</button>
        <button className="btn sm" disabled={offset + PAGE >= bytes.length} onClick={() => setOffset(offset + PAGE)}>下一页</button>
      </div>
      <div style={{ maxHeight: 420, overflow: 'auto', background: 'var(--bg2)', padding: 8, borderRadius: 4 }}>
        {rows.map(r => <div key={r.addr} style={{ whiteSpace: 'pre', lineHeight: 1.5 }}>
          <span className="dim">{r.addr.toString(16).padStart(8, '0')}</span>  {r.hex} <span className="dim">|{r.ascii}|</span>
        </div>)}
        {bytes.length === 0 && <div className="dim">（空文件）</div>}
      </div>
    </div>
  )
}
