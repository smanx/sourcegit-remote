import { useEffect, useState } from 'react'
import { api } from '../api'
import Icon from '../icons'
import type { Commit, Repo } from '../types'
import { Field, Modal, shortSha, useToast } from './common'

interface Props {
  repo: Repo
  branches: { name: string }[]
  onClose: () => void
  onDone: () => void
}

interface TodoItem {
  action: string
  sha: string
  message: string
}

const ACTIONS = ['pick', 'reword', 'edit', 'squash', 'fixup', 'drop']

export default function InteractiveRebase({ repo, branches, onClose, onDone }: Props) {
  const toast = useToast()
  const [onto, setOnto] = useState('HEAD~10')
  const [items, setItems] = useState<TodoItem[]>([])
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState<number | null>(null)

  const load = () => {
    setLoading(true)
    api.rebaseTodoList(repo.id, onto).then(list => {
      setItems(list.map(c => ({ action: 'pick', sha: c.sha, message: c.subject })))
    }).catch(e => toast.error(e)).finally(() => setLoading(false))
  }
  useEffect(() => { load() }, [onto, repo.id])

  const update = (index: number, patch: Partial<TodoItem>) => {
    setItems(prev => prev.map((x, i) => i === index ? { ...x, ...patch } : x))
  }
  const move = (index: number, delta: number) => {
    setItems(prev => {
      const next = [...prev]
      const target = index + delta
      if (target < 0 || target >= next.length) return prev
      ;[next[index], next[target]] = [next[target], next[index]]
      return next
    })
  }

  const start = async () => {
    if (items.length === 0) { toast.push('没有可变基的提交', 'error'); return }
    setBusy(true)
    try {
      await api.interactiveRebase(repo.id, onto, items)
      toast.push('交互式变基已启动', 'success')
      onDone(); onClose()
    } catch (e: any) {
      toast.error(e)
    } finally { setBusy(false) }
  }

  return (
    <Modal title="交互式变基" onClose={onClose} width={860} footer={<>
      <button className="btn" onClick={onClose}>取消</button>
      <button className="btn primary" disabled={busy || items.length === 0} onClick={start}>开始变基</button>
    </>}>
      <Field label="基准 (--onto)">
        <div style={{ display: 'flex', gap: 6 }}>
          <input className="txt" value={onto} onChange={e => setOnto(e.target.value)} placeholder="HEAD~10" style={{ flex: 1 }} />
          <select className="txt" value="" onChange={e => { if (e.target.value) setOnto(e.target.value) }} style={{ width: 180 }}>
            <option value="">选择分支…</option>
            {branches.map(b => <option key={b.name} value={b.name}>{b.name}</option>)}
          </select>
        </div>
      </Field>

      <div className="dim" style={{ fontSize: 11 }}>可拖拽顺序（用 ↑↓ 按钮）；修改动作后变基会按此计划执行。squash/fixup 会合并到前一个 pick。</div>

      <div className="rebase-todo-list">
        {loading && <div className="loading">加载提交…</div>}
        {!loading && items.length === 0 && <div className="empty">没有可变基的提交</div>}
        {items.map((item, i) => (
          <div key={i} className={`rebase-todo-item ${item.action === 'drop' ? 'dropped' : ''}`}>
            <div className="rebase-todo-actions">
              <button className="btn icon sm" disabled={i === 0} onClick={() => move(i, -1)} title="上移"><Icon name="Up" size={12} /></button>
              <button className="btn icon sm" disabled={i === items.length - 1} onClick={() => move(i, 1)} title="下移"><Icon name="Down" size={12} /></button>
            </div>
            <select className="txt" value={item.action} onChange={e => update(i, { action: e.target.value })} style={{ width: 84 }}>
              {ACTIONS.map(a => <option key={a} value={a}>{a}</option>)}
            </select>
            <span className="mono dim" style={{ width: 76 }}>{shortSha(item.sha)}</span>
            {editing === i ? (
              <input className="txt" autoFocus value={item.message} onChange={e => update(i, { message: e.target.value })}
                onBlur={() => setEditing(null)} onKeyDown={e => { if (e.key === 'Enter') setEditing(null) }} style={{ flex: 1 }} />
            ) : (
              <span className="col" onDoubleClick={() => setEditing(i)} title="双击编辑信息">{item.message}</span>
            )}
            <button className="btn sm" onClick={() => setEditing(editing === i ? null : i)}>改信息</button>
          </div>
        ))}
      </div>
    </Modal>
  )
}
