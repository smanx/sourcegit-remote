import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import type { DiffFile } from '../types'

type Mode = 'side' | 'swipe' | 'blend' | 'difference'

interface Props {
  repoId: string
  file: DiffFile
  oldRev?: string
  newRev?: string
}

const IMG_EXT = /\.(png|jpe?g|gif|webp|bmp|svg|ico)$/i

/** 图片 Diff 四模式（对应原项目 ImageDiffView）：并排 / 滑动 / 混合 / 差异。 */
export default function ImageDiffView({ repoId, file, oldRev, newRev }: Props) {
  const [mode, setMode] = useState<Mode>('side')
  const [alpha, setAlpha] = useState(0.5)
  const [oldURL, setOldURL] = useState<string | null>(null)
  const [newURL, setNewURL] = useState<string | null>(null)
  const [error, setError] = useState('')
  const splitRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let o: string | null = null, n: string | null = null
    const loadBlob = (path: string, rev: string) => {
      const url = rev === 'WORKTREE'
        ? `/api/repos/${repoId}/file?path=${encodeURIComponent(path)}&worktree=1`
        : api.fileBlob(repoId, rev, path)
      return fetch(url).then(r => {
        if (!r.ok) throw new Error(String(r.status))
        return r.blob()
      }).then(b => URL.createObjectURL(b))
    }
    const pOld = file.status === 'A' ? Promise.resolve<string | null>(null)
      : loadBlob(file.oldPath || file.path, oldRev || file.oldHash || 'HEAD^').catch(() => null)
    const pNew = file.status === 'D' ? Promise.resolve<string | null>(null)
      : loadBlob(file.path, newRev || 'HEAD').catch(() => null)
    Promise.all([pOld, pNew]).then(([o2, n2]) => {
      o = o2; n = n2; setOldURL(o2); setNewURL(n2)
      if (!o2 && !n2) setError('无法加载图片（可能已删除或为 LFS 指针）')
    })
    return () => { if (o) URL.revokeObjectURL(o); if (n) URL.revokeObjectURL(n) }
  }, [repoId, file.path, file.oldPath, file.oldHash, file.status, oldRev, newRev])

  const modes: { key: Mode; label: string }[] = [
    { key: 'side', label: '并排' }, { key: 'swipe', label: '滑动' },
    { key: 'blend', label: '混合' }, { key: 'difference', label: '差异' },
  ]

  if (!IMG_EXT.test(file.path)) return null
  if (error) return <div className="dim" style={{ padding: 12 }}>{error}</div>

  return (
    <div className="image-diff">
      <div style={{ display: 'flex', gap: 6, alignItems: 'center', padding: '6px 0' }}>
        {modes.map(m => <button key={m.key} className={`btn sm ${mode === m.key ? 'primary' : ''}`} onClick={() => setMode(m.key)}>{m.label}</button>)}
        {mode !== 'side' && <>
          <input type="range" min={0} max={1} step={0.01} value={alpha} onChange={e => setAlpha(+e.target.value)} style={{ width: 160 }} />
          <span className="dim" style={{ fontSize: 11 }}>{Math.round(alpha * 100)}%</span>
        </>}
      </div>
      {mode === 'side' ? (
        <div style={{ display: 'flex', gap: 12 }}>
          <div style={{ flex: 1, textAlign: 'center' }}>
            <div className="dim" style={{ fontSize: 11 }}>旧版本</div>
            {oldURL ? <img src={oldURL} alt="old" style={{ maxWidth: '100%' }} /> : <div className="dim">（无 / 新增文件）</div>}
          </div>
          <div style={{ flex: 1, textAlign: 'center' }}>
            <div className="dim" style={{ fontSize: 11 }}>新版本</div>
            {newURL ? <img src={newURL} alt="new" style={{ maxWidth: '100%' }} /> : <div className="dim">（已删除）</div>}
          </div>
        </div>
      ) : (
        <div ref={splitRef} className="image-diff-overlay" style={{ position: 'relative', display: 'inline-block', maxWidth: '100%' }}>
          {newURL && <img src={newURL} alt="new" style={{ maxWidth: '100%', display: 'block' }} />}
          {oldURL && (
            mode === 'swipe' ? (
              <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', width: `${alpha * 100}%` }}>
                <img src={oldURL} alt="old" style={{ position: 'absolute', top: 0, left: 0, height: '100%', width: (splitRef.current?.clientWidth || 0), objectFit: 'contain' }} />
              </div>
            ) : (
              <img src={oldURL} alt="old" style={{
                position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', objectFit: 'contain',
                opacity: mode === 'blend' ? alpha : alpha,
                mixBlendMode: mode === 'difference' ? 'difference' : 'normal',
              }} />
            )
          )}
        </div>
      )}
    </div>
  )
}
