import { useMemo, useState } from 'react'
import Icon from '../icons'
import type { Branch, Remote, Tag } from '../types'

interface Props {
  branches: Branch[]
  tags: Tag[]
  remotes: Remote[]
  submodules: { name: string; path: string }[]
  filter: string
  onFilter: (v: string) => void
  onCheckout: (branch: string) => void
  onOpenBranches: (tab: string) => void
}

type GroupKey = 'branches' | 'remotes' | 'tags' | 'submodules' | 'worktrees'

export default function FilterPanel({ branches, tags, remotes, submodules, filter, onFilter, onCheckout, onOpenBranches }: Props) {
  const [collapsed, setCollapsed] = useState<Set<GroupKey>>(new Set(['tags', 'submodules', 'worktrees']))

  const toggle = (k: GroupKey) => setCollapsed(prev => {
    const n = new Set(prev)
    if (n.has(k)) n.delete(k); else n.add(k)
    return n
  })

  const q = filter.trim().toLowerCase()
  const match = (s: string) => !q || s.toLowerCase().includes(q)
  const local = branches.filter(b => match(b.name))
  const remoteItems = remotes.filter(r => match(r.name) || match(r.url))
  const tagItems = tags.filter(t => match(t.name))
  const subItems = submodules.filter(s => match(s.name) || match(s.path))

  const groups: { key: GroupKey; icon: string; label: string; count: number; children: React.ReactNode }[] = [
    {
      key: 'branches', icon: 'Branch', label: 'LOCAL BRANCHES', count: local.length,
      children: local.map(b => (
        <div key={b.name} className="filter-item" onDoubleClick={() => onCheckout(b.name)} title={`双击切换到 ${b.name}`}>
          <span className={`branch-dot ${b.isHead ? 'head' : ''}`} />
          <span className="col mono">{b.name}</span>
          {b.isHead && <span className="badge head">HEAD</span>}
          {(!!b.ahead || !!b.behind) && <span className="track">{b.ahead || 0}↑ {b.behind || 0}↓</span>}
          <button className="row-action" title="新建分支" onClick={e => { e.stopPropagation(); onOpenBranches('branches') }}><Icon name="Plus" size={11} /></button>
        </div>
      )),
    },
    {
      key: 'remotes', icon: 'Remote', label: 'REMOTES', count: remoteItems.length,
      children: remoteItems.map(r => (
        <div key={r.name} className="filter-item" title={r.url}>
          <Icon name="Remote" size={13} className="dim" />
          <span className="col mono">{r.name}</span>
        </div>
      )),
    },
    {
      key: 'tags', icon: 'Tag', label: 'TAGS', count: tagItems.length,
      children: tagItems.map(t => (
        <div key={t.name} className="filter-item" title={t.message}>
          <Icon name="Tag" size={13} className="yellow" />
          <span className="col mono">{t.name}</span>
        </div>
      )),
    },
    {
      key: 'submodules', icon: 'Submodule', label: 'SUBMODULES', count: subItems.length,
      children: subItems.map(s => (
        <div key={s.path} className="filter-item">
          <Icon name="Submodule" size={13} className="dim" />
          <span className="col mono">{s.name}</span>
        </div>
      )),
    },
    {
      key: 'worktrees', icon: 'Worktree', label: 'WORKTREES', count: 0,
      children: <div className="filter-empty">无 worktree</div>,
    },
  ]

  return (
    <aside className="filter-panel">
      <div className="filter-search">
        <Icon name="Search" size={13} />
        <input value={filter} onChange={e => onFilter(e.target.value)} placeholder="Filter Branches/Tags/Submodules" />
        {filter && <button className="clear" onClick={() => onFilter('')}><Icon name="Close" size={9} /></button>}
      </div>
      <div className="filter-tree">
        {groups.map(g => (
          <div key={g.key} className="filter-group">
            <div className="filter-group-head" onClick={() => toggle(g.key)}>
              <Icon name={collapsed.has(g.key) ? 'Down' : 'Up'} size={11} className="dim" />
              <Icon name={g.icon} size={13} className="dim" />
              <span className="group-label">{g.label} ({g.count})</span>
              <button className="row-action" title="管理" onClick={e => { e.stopPropagation(); onOpenBranches(g.key === 'branches' ? 'branches' : g.key === 'tags' ? 'tags' : g.key === 'submodules' ? 'submodules' : 'remotes') }}>
                <Icon name="More" size={12} />
              </button>
            </div>
            {!collapsed.has(g.key) && <div className="filter-children">{g.children}</div>}
          </div>
        ))}
      </div>
    </aside>
  )
}
