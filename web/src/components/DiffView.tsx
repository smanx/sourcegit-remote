import { useState } from 'react'
import type { DiffFile } from '../types'
import Icon from '../icons'
import { Empty } from './common'
import TextDiffView from './TextDiffView'
import ImageDiffView from './ImageDiffView'
import BinaryFileViewer from './BinaryFileViewer'

interface Props {
  files: DiffFile[]
  onBlame?: (path: string) => void
  className?: string
  onApplyPatch?: (patch: string, reverse: boolean) => Promise<void>
  repoId?: string
  oldRev?: string
  newRev?: string
}

const IMG_EXT = /\.(png|jpe?g|gif|webp|bmp|svg|ico)$/i

export default function DiffView({ files, onBlame, className, onApplyPatch, repoId, oldRev, newRev }: Props) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [hideContext, setHideContext] = useState(false)

  if (!files || files.length === 0) return <Empty text="没有差异" />

  return (
    <div className={className}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 10px', borderBottom: '1px solid var(--border)', position: 'sticky', top: 0, background: 'var(--bg2)', zIndex: 3 }}>
        <span className="dim">{files.length} 个文件</span>
        <span className="green">+{files.reduce((s, f) => s + (f.additions || 0), 0)}</span>
        <span className="red">-{files.reduce((s, f) => s + (f.deletions || 0), 0)}</span>
        <div className="spacer" />
        <label className="checkbox dim"><input type="checkbox" checked={hideContext} onChange={e => setHideContext(e.target.checked)} />仅显示改动</label>
      </div>
      {files.map(f => {
        const isCollapsed = collapsed.has(f.path)
        const statusCls = f.status === 'A' ? 'green' : f.status === 'D' ? 'red' : f.status === 'R' ? 'purple' : 'yellow'
        return (
          <div key={f.path} className="diff-file">
            <div className="diff-file-head" onClick={() => setCollapsed(prev => {
              const n = new Set(prev)
              if (n.has(f.path)) n.delete(f.path); else n.add(f.path)
              return n
            })}>
              <span className="dim">{isCollapsed ? '▸' : '▾'}</span>
              <span className={`status-char ${statusCls}`}>{f.status}</span>
              <span className="col mono" title={f.path}>{f.oldPath && f.oldPath !== f.path ? `${f.oldPath} → ${f.path}` : f.path}</span>
              <span className="green">+{f.additions || 0}</span>
              <span className="red">-{f.deletions || 0}</span>
              {f.isBinary && <span className="badge">二进制</span>}
              {onBlame && <button className="btn sm" onClick={e => { e.stopPropagation(); onBlame(f.path) }}>Blame</button>}
            </div>
            {!isCollapsed && (
              <div>
                {repoId && IMG_EXT.test(f.path) ? (
                  <div style={{ padding: '0 10px 10px' }}>
                    <ImageDiffView repoId={repoId} file={f} oldRev={oldRev} newRev={newRev} />
                  </div>
                ) : f.isBinary ? (
                  <div>
                    <div className="diff-binary-view">
                      <Icon name="Binary" size={48} />
                      <div style={{ fontSize: 15, fontWeight: 600, marginTop: 8 }}>二进制文件</div>
                      <div className="dim" style={{ fontSize: 11 }}>{f.path}</div>
                      <div className="diff-binary-hashes">
                        <span className="badge">旧 {f.oldHash?.slice(0, 8) || '—'}</span>
                        <span className="badge">新 {f.newHash?.slice(0, 8) || '—'}</span>
                      </div>
                    </div>
                    {repoId && <div style={{ padding: '0 10px 10px' }}>
                      <BinaryFileViewer repoId={repoId} file={f} rev={newRev === 'WORKTREE' ? undefined : (newRev || 'HEAD')} worktree={newRev === 'WORKTREE'} />
                    </div>}
                  </div>
                ) : (f.hunks && f.hunks.length > 0) ? (
                  onApplyPatch ? (
                    <TextDiffView file={f} onApplyPatch={onApplyPatch} onBlame={onBlame ? p => onBlame(p) : undefined} />
                  ) : (
                    f.hunks.map((h, hi) => (
                      <div key={hi}>
                        <div className="diff-line diff-hunk-header"><div className="diff-text">{h.header}</div></div>
                        {h.lines.map((l, li) => {
                          if (hideContext && l.kind === 'context') return null
                          return (
                            <div key={li} className={`diff-line ${l.kind}`}>
                              <div className="diff-num">{l.oldLine ?? ''}</div>
                              <div className="diff-num">{l.newLine ?? ''}</div>
                              <div className="diff-sign">{l.kind === 'add' ? '+' : l.kind === 'del' ? '-' : ' '}</div>
                              <div className="diff-text">{highlightLine(l.content)}</div>
                            </div>
                          )
                        })}
                      </div>
                    ))
                  )
                ) : (
                  <div className="diff-line meta"><div className="diff-text">文件内容为空或仅换行符变化</div></div>
                )}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

/** 轻量语法着色：仅做常见 token 的着色，避免引入大型依赖。 */
function highlightLine(text: string) {
  const t = text.trimStart()
  if (t.startsWith('//') || t.startsWith('#') || t.startsWith('/*') || t.startsWith('*')) {
    return <span className="dim">{text}</span>
  }
  return text
}
