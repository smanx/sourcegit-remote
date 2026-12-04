import { createContext, useCallback, useContext, useState } from 'react'
import type { ReactNode } from 'react'

/* ---------- Toast ---------- */
export interface ToastItem { id: number; text: string; kind: 'info' | 'error' | 'success' }
interface ToastCtx {
  push: (text: string, kind?: ToastItem['kind']) => void
  error: (e: unknown) => void
}
const ToastContext = createContext<ToastCtx>({ push: () => {}, error: () => {} })
export const useToast = () => useContext(ToastContext)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const push = useCallback((text: string, kind: ToastItem['kind'] = 'info') => {
    const id = Date.now() + Math.random()
    setItems(prev => [...prev, { id, text, kind }])
    setTimeout(() => setItems(prev => prev.filter(x => x.id !== id)), kind === 'error' ? 8000 : 4000)
  }, [])
  const error = useCallback((e: unknown) => {
    const msg = e instanceof Error ? e.message : String(e)
    push(msg, 'error')
  }, [push])
  return (
    <ToastContext.Provider value={{ push, error }}>
      {children}
      <div className="toast-area">
        {items.map(t => (
          <div key={t.id} className={`toast ${t.kind}`} onClick={() => setItems(p => p.filter(x => x.id !== t.id))}>
            {t.text}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

/* ---------- Modal ---------- */
interface ModalProps {
  title: string
  children: ReactNode
  onClose: () => void
  footer?: ReactNode
  width?: number
}
export function Modal({ title, children, onClose, footer, width }: ModalProps) {
  return (
    <div className="modal-mask" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal" style={width ? { width } : undefined}>
        <div className="modal-head">{title}</div>
        <div className="modal-body">{children}</div>
        {footer !== null && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  )
}

/* ---------- Confirm ---------- */
export function useConfirm() {
  const [state, setState] = useState<{
    title: string; message: string; okText?: string; danger?: boolean; resolve: (v: boolean) => void
  } | null>(null)
  const confirm = useCallback((title: string, message: string, okText = '确定', danger = false) =>
    new Promise<boolean>(resolve => setState({ title, message, okText, danger, resolve })), [])
  const node = state ? (
    <Modal
      title={state.title}
      onClose={() => { state.resolve(false); setState(null) }}
      footer={<>
        <button className="btn" onClick={() => { state.resolve(false); setState(null) }}>取消</button>
        <button className={`btn ${state.danger ? 'danger' : 'primary'}`}
          onClick={() => { state.resolve(true); setState(null) }}>{state.okText}</button>
      </>}
    >
      <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.6 }}>{state.message}</div>
    </Modal>
  ) : null
  return { confirm, node }
}

/* ---------- 通用小组件 ---------- */
export function Empty({ text }: { text: string }) {
  return <div className="empty"><div style={{ fontSize: 28, opacity: .3 }}>◌</div><div>{text}</div></div>
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <div className="field">
      <label>{label}</label>
      {children}
      {hint && <div className="dim" style={{ fontSize: 11 }}>{hint}</div>}
    </div>
  )
}

export function shortSha(sha?: string, n = 8) {
  return sha ? sha.slice(0, n) : ''
}

export function formatTime(t?: string) {
  if (!t) return ''
  const d = new Date(t)
  if (isNaN(d.getTime())) return t
  return d.toLocaleString('zh-CN', { hour12: false })
}

export function statusCode(c: string): { text: string; cls: string } {
  switch (c) {
    case '?': return { text: '?', cls: 'dim' }
    case 'M': return { text: 'M', cls: 'yellow' }
    case 'A': return { text: 'A', cls: 'green' }
    case 'D': return { text: 'D', cls: 'red' }
    case 'R': return { text: 'R', cls: 'purple' }
    case 'C': return { text: 'C', cls: 'purple' }
    case 'U': return { text: 'U', cls: 'red' }
    case 'T': return { text: 'T', cls: 'orange' }
    default: return { text: c === ' ' ? '' : c, cls: 'muted' }
  }
}

export function refBadges(refs?: { name: string; type: string; isHead?: boolean }[]) {
  if (!refs || refs.length === 0) return null
  return (
    <>
      {refs.filter(r => r.type !== 'head').map((r, i) => (
        <span key={i} className={`badge ${r.type === 'tag' ? 'tag' : r.type === 'remote' ? 'remote' : 'head'}`}
          title={r.type}>
          {r.type === 'remote' ? r.name.split('/').slice(1).join('/') : r.name}
        </span>
      ))}
    </>
  )
}
