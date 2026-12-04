import { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import Icon from '../icons'
import type { Branch, Remote, Repo, Tag } from '../types'
import ContextMenu, { openMenu, type MenuItem } from './ContextMenu'
import { Field, Modal, useConfirm, useToast } from './common'

type Submodule = { name: string; path: string; url?: string; hash?: string; status?: string }
type Worktree = { path: string; head: string; branch: string; bare: boolean; detached: boolean; locked: boolean }

interface Props {
  repo: Repo
  branches: Branch[]
  tags: Tag[]
  remotes: Remote[]
  submodules: Submodule[]
  filter: string
  onFilter: (v: string) => void
  onCheckout: (branch: string) => void
  onOpenBranches: (tab: string) => void
  onCompare: () => void
  onRefresh: () => void
}

type GroupKey = 'branches' | 'remotes' | 'tags' | 'submodules' | 'worktrees'

export default function FilterPanel({ repo, branches, tags, remotes, submodules, filter, onFilter, onCheckout, onOpenBranches, onCompare, onRefresh }: Props) {
  const toast = useToast()
  const { confirm, node: confirmNode } = useConfirm()
  const [collapsed, setCollapsed] = useState<Set<GroupKey>>(new Set(['tags', 'submodules', 'worktrees']))
  const [worktrees, setWorktrees] = useState<Worktree[]>([])
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null)
  const [busy, setBusy] = useState(false)
  const [modal, setModal] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [value, setValue] = useState('')

  const loadWorktrees = useCallback(() => {
    api.worktrees(repo.id).then(setWorktrees).catch(() => {})
  }, [repo.id])
  useEffect(() => { loadWorktrees() }, [loadWorktrees])

  const run = async (fn: () => Promise<unknown>, msg?: string) => {
    setBusy(true)
    try {
      await fn()
      if (msg) toast.push(msg, 'success')
      onRefresh(); loadWorktrees()
    } catch (e) { toast.error(e) } finally { setBusy(false) }
  }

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
  const subItems = submodules.filter(s => match(s.name || '') || match(s.path))
  const wtItems = worktrees.filter(w => match(w.path) || match(w.branch))

  const openModal = (m: string, initial?: { name?: string; value?: string }) => {
    setModal(m); setName(initial?.name || ''); setValue(initial?.value || '')
  }

  /* ---------- 右键菜单 ---------- */
  const branchMenu = (b: Branch): MenuItem[] => {
    const cur = repo.branch
    const isCurrent = b.isHead || b.name === cur
    const upstream = b.upstream || `${remotes[0]?.name || 'origin'}/${b.name}`
    const items: MenuItem[] = []
    if (isCurrent) {
      items.push(
        { label: `拉取 ${upstream}`, icon: 'Pull', run: () => run(() => api.pull(repo.id, { remote: upstream.split('/')[0], branch: b.name }), '已拉取') },
        { label: `推送 ${b.name}...`, icon: 'Push', run: () => run(() => api.push(repo.id, { remote: remotes[0]?.name, branch: b.name }), '已推送') },
      )
    } else {
      items.push(
        { label: `签出 ${b.name}...`, icon: 'Check', run: () => onCheckout(b.name) },
        { label: `强制签出 ${b.name}...`, icon: 'Check', run: () =>
          confirm('强制签出', `丢弃本地改动并切换到 ${b.name}？`, '签出', true).then(ok => {
            if (ok) run(() => api.checkout(repo.id, b.name, true), `已切换到 ${b.name}`)
          }) },
        { label: `拉取 ${upstream} 到 ${b.name}`, icon: 'Pull', run: () => run(() => api.fetch(repo.id, { remote: remotes[0]?.name }), '已获取') },
      )
    }
    items.push(
      { separator: true },
      { label: `合并 ${b.name} 到当前分支`, icon: 'Merge', disabled: isCurrent, run: () => run(() => api.merge(repo.id, b.name), '已合并') },
      { label: `变基当前分支到 ${b.name}`, icon: 'Rebase', disabled: isCurrent, run: () => run(() => api.rebase(repo.id, b.name), '已变基') },
      { label: '交互式变基...', icon: 'Rebase', disabled: isCurrent, run: () => {
        api.rebaseTodoList(repo.id, b.name).then(() => toast.push('请在交互式变基窗口继续', 'info')).catch(toast.error)
      } },
      { label: '与当前分支比较', icon: 'Compare', run: onCompare },
      { separator: true },
    )
    if (!isCurrent) {
      items.push(
        { label: '重命名...', icon: 'Edit', run: () => openModal('renameBranch', { name: b.name, value: b.name }) },
      )
    }
    items.push(
      { label: '设置跟踪分支...', icon: 'Remote', run: () => openModal('upstream', { name: b.name, value: b.upstream || '' }) },
      { label: '从此分支新建分支...', icon: 'Branch.Add', run: () => openModal('branchFrom', { value: b.name }) },
      { label: '从此分支新建标签...', icon: 'Tag', run: () => openModal('tagFrom', { value: b.name }) },
      { label: '创建 Pull Request...', icon: 'Remote', disabled: remotes.length === 0, run: () => {
        api.prUrl(remotes[0].url, b.name).then(r => {
          if (r.url) window.open(r.url, '_blank', 'noreferrer')
          else toast.push('该平台不支持 PR 链接', 'error')
        }).catch(toast.error)
      } },
      { label: '存档(archive)...', icon: 'Archive', run: () => {
        const p = prompt('归档文件路径', `archive-${b.name.replace(/\//g, '_')}.zip`)
        if (p) run(() => api.archive(repo.id, b.name, p, 'zip'), '已归档')
      } },
      { separator: true },
      { label: '复制分支名', icon: 'Copy', run: () => navigator.clipboard?.writeText(b.name) },
      { label: b.pinned ? '取消固定' : '固定到顶部', icon: 'Bookmark', run: () => onOpenBranches('branches') },
      { separator: true },
      { label: '删除分支...', icon: 'Clear', danger: true, disabled: isCurrent,
        run: () => confirm('删除分支', `确定删除 ${b.name}？`, '删除', true).then(ok => {
          if (ok) run(() => api.deleteBranch(repo.id, b.name, true), '已删除')
        }) },
    )
    return items
  }

  const remoteMenu = (r: Remote): MenuItem[] => [
    { label: '在浏览器中打开', icon: 'OpenWith', run: () => {
      const url = r.url.replace(/\.git$/, '').replace(/^git@([^:]+):/, 'https://$1/')
      window.open(url, '_blank', 'noreferrer')
    } },
    { label: '获取 Fetch', icon: 'Fetch', run: () => run(() => api.fetch(repo.id, { remote: r.name }), '已获取') },
    { label: '拉取 Pull', icon: 'Pull', run: () => run(() => api.pull(repo.id, { remote: r.name }), '已拉取') },
    { label: '推送 Push', icon: 'Push', run: () => run(() => api.push(repo.id, { remote: r.name }), '已推送') },
    { label: '清理已删除分支 (Prune)', icon: 'Clean', run: () => run(() => api.remotePrune(repo.id, r.name), '已清理') },
    { label: '抓取到新分支 (Fetch Into)...', icon: 'Fetch', run: () => {
      const rb = prompt('远程分支名', 'main')
      if (rb) { const lb = prompt('本地分支名', rb) || rb; run(() => api.fetchInto(repo.id, r.name, rb, lb), '已抓取') }
    } },
    { separator: true },
    { label: '编辑地址...', icon: 'Edit', run: () => openModal('remoteEdit', { name: r.name, value: r.url }) },
    { label: '设置 Push URL...', icon: 'Remote', run: () => {
      const u = prompt('Push URL（留空则清除）', r.pushURL || '')
      if (u !== null) run(() => api.remoteSetURL(repo.id, r.name, u, true, u === ''), '已设置')
    } },
    { label: '重命名...', icon: 'Rename', run: () => {
      const n = prompt('新远程名', r.name)
      if (n) run(() => api.remoteRename(repo.id, r.name, n), '已重命名')
    } },
    { label: '删除远程...', icon: 'Clear', danger: true, run: () =>
      confirm('删除远程', `确定删除 ${r.name}？`, '删除', true).then(ok => {
        if (ok) run(() => api.remoteRemove(repo.id, r.name), '已删除')
      }) },
    { separator: true },
    { label: '复制远程地址', icon: 'Copy', run: () => navigator.clipboard?.writeText(r.url) },
  ]

  const tagMenu = (t: Tag): MenuItem[] => [
    { label: '新建分支...', icon: 'Branch.Add', run: () => openModal('branchFrom', { value: t.hash }) },
    { label: '检出标签 (detached)', icon: 'Detached', run: () => run(() => api.checkoutDetach(repo.id, t.hash), '已检出') },
    { separator: true },
    { label: `推送 ${t.name}...`, icon: 'Push', disabled: remotes.length === 0,
      run: () => run(() => api.pushTags(repo.id, remotes[0]?.name || 'origin'), '已推送') },
    { label: `合并 ${t.name} 到当前分支`, icon: 'Merge', run: () => run(() => api.merge(repo.id, t.name), '已合并') },
    { label: `删除 ${t.name}...`, icon: 'Clear', danger: true, run: () =>
      confirm('删除标签', `删除 ${t.name}？`, '删除', true).then(ok => {
        if (ok) run(() => api.deleteTag(repo.id, t.name), '已删除')
      }) },
    { label: `存档(archive)...`, icon: 'Archive', run: () => {
      const p = prompt('归档文件路径', `archive-${t.name}.zip`)
      if (p) run(() => api.archive(repo.id, t.hash, p, 'zip'), '已归档')
    } },
    { separator: true },
    { label: '复制', icon: 'Copy', submenu: [
      { label: '标签名', run: () => navigator.clipboard?.writeText(t.name) },
      ...(t.message ? [{ label: '标签信息', run: () => navigator.clipboard?.writeText(t.message!) }] : []),
      { label: 'SHA', run: () => navigator.clipboard?.writeText(t.hash) },
    ] },
  ]

  const submoduleMenu = (s: Submodule): MenuItem[] => [
    { label: '更新子模块', icon: 'Loading', run: () => run(() => api.submoduleUpdate(repo.id, true, true), '已更新') },
    { label: '修改远程地址...', icon: 'Edit', run: () => {
      const u = prompt('新 URL', s.url || '')
      if (u) run(() => api.submoduleSetURL(repo.id, s.path, u), '已修改')
    } },
    { label: '修改跟踪分支...', icon: 'Track', run: () => {
      const b = prompt('分支名', 'main')
      if (b) run(() => api.submoduleSetBranch(repo.id, s.path, b), '已修改')
    } },
    { label: '删除子模块...', icon: 'Clear', danger: true, run: () =>
      confirm('删除子模块', `删除 ${s.path}？`, '删除', true).then(ok => {
        if (ok) run(() => api.submoduleRemove(repo.id, s.path), '已删除')
      }) },
    { separator: true },
    { label: '复制路径', icon: 'Copy', run: () => navigator.clipboard?.writeText(s.path) },
    ...(s.url ? [{ label: '复制 URL', icon: 'Copy', run: () => navigator.clipboard?.writeText(s.url!) }] : []),
    ...(s.hash ? [{ label: '复制 SHA', icon: 'Copy', run: () => navigator.clipboard?.writeText(s.hash!) }] : []),
  ]

  const worktreeMenu = (w: Worktree): MenuItem[] => [
    { label: '打开文件管理器', icon: 'OpenWith', run: () => navigator.clipboard?.writeText(w.path).then(() => toast.push('路径已复制', 'success')) },
    { separator: true },
    w.locked
      ? { label: '解除锁定', icon: 'Unlock', run: () => run(() => api.worktreeLock(repo.id, w.path, false), '已解锁') }
      : { label: '锁定工作树', icon: 'Lock', run: () => run(() => api.worktreeLock(repo.id, w.path, true), '已锁定') },
    { label: '移除工作树...', icon: 'Clear', danger: true, disabled: w.bare,
      run: () => confirm('移除工作树', `移除 ${w.path}？`, '移除', true).then(ok => {
        if (ok) run(() => api.worktreeRemove(repo.id, w.path, true), '已移除')
      }) },
    { separator: true },
    { label: '复制工作树路径', icon: 'Copy', run: () => navigator.clipboard?.writeText(w.path) },
  ]

  const groupMenu = (k: GroupKey): MenuItem[] => {
    const manage = () => onOpenBranches(k === 'branches' ? 'branches' : k === 'tags' ? 'tags' : k === 'submodules' ? 'submodules' : 'remotes')
    switch (k) {
      case 'branches': return [
        { label: '新建分支...', icon: 'Branch.Add', run: () => openModal('branch') },
        { label: '管理分支...', icon: 'Branch', run: manage },
        { label: '刷新', icon: 'AutoFetch', run: onRefresh },
      ]
      case 'remotes': return [
        { label: '添加远程...', icon: 'Remote', run: () => openModal('remote') },
        { label: '管理远程...', icon: 'Remote', run: manage },
        { label: '获取所有 (Fetch)', icon: 'Fetch', run: () => run(() => api.fetch(repo.id, { all: true }), '已获取') },
        { label: '刷新', icon: 'AutoFetch', run: onRefresh },
      ]
      case 'tags': return [
        { label: '新建标签...', icon: 'Tag', run: () => openModal('tag') },
        { label: '管理标签...', icon: 'Tag', run: manage },
        { label: '推送所有标签...', icon: 'Push', disabled: remotes.length === 0,
          run: () => run(() => api.pushTags(repo.id, remotes[0]?.name || 'origin'), '已推送') },
        { label: '刷新', icon: 'AutoFetch', run: onRefresh },
      ]
      case 'submodules': return [
        { label: '添加子模块...', icon: 'Submodule', run: () => openModal('submodule') },
        { label: '管理子模块...', icon: 'Submodule', run: manage },
        { label: '更新所有子模块', icon: 'Loading', run: () => run(() => api.submoduleUpdate(repo.id, true, true), '已更新') },
        { label: '刷新', icon: 'AutoFetch', run: onRefresh },
      ]
      case 'worktrees': return [
        { label: '新建 Worktree...', icon: 'Worktree', run: () => openModal('worktree') },
        { label: '清理Worktree', icon: 'Clean', run: () => run(() => api.worktreePrune(repo.id), '已清理') },
        { label: '刷新', icon: 'AutoFetch', run: onRefresh },
      ]
    }
  }

  const blankMenu = (): MenuItem[] => [
    { label: '新建分支...', icon: 'Branch.Add', run: () => openModal('branch') },
    { label: '新建标签...', icon: 'Tag', run: () => openModal('tag') },
    { separator: true },
    { label: '获取 Fetch', icon: 'Fetch', run: () => run(() => api.fetch(repo.id, {}), '已获取') },
    { label: '拉取 Pull', icon: 'Pull', run: () => run(() => api.pull(repo.id, {}), '已拉取') },
    { label: '推送 Push', icon: 'Push', run: () => run(() => api.push(repo.id, {}), '已推送') },
    { separator: true },
    { label: '刷新', icon: 'AutoFetch', run: onRefresh },
  ]

  const groups: { key: GroupKey; icon: string; label: string; count: number; children: React.ReactNode }[] = [
    {
      key: 'branches', icon: 'Branch', label: 'LOCAL BRANCHES', count: local.length,
      children: local.length ? local.map(b => (
        <div key={b.name} className="filter-item" onDoubleClick={() => onCheckout(b.name)} title={`双击切换到 ${b.name}`}
          onContextMenu={e => openMenu(e, setMenu, branchMenu(b))}>
          <span className={`branch-dot ${b.isHead ? 'head' : ''}`} />
          <span className="col mono">{b.name}</span>
          {b.isHead && <span className="badge head">HEAD</span>}
          {(!!b.ahead || !!b.behind) && <span className="track">{b.ahead || 0}↑ {b.behind || 0}↓</span>}
        </div>
      )) : <div className="filter-empty">无分支</div>,
    },
    {
      key: 'remotes', icon: 'Remote', label: 'REMOTES', count: remoteItems.length,
      children: remoteItems.length ? remoteItems.map(r => (
        <div key={r.name} className="filter-item" title={r.url} onContextMenu={e => openMenu(e, setMenu, remoteMenu(r))}>
          <Icon name="Remote" size={13} className="dim" />
          <span className="col mono">{r.name}</span>
        </div>
      )) : <div className="filter-empty">无远程</div>,
    },
    {
      key: 'tags', icon: 'Tag', label: 'TAGS', count: tagItems.length,
      children: tagItems.length ? tagItems.map(t => (
        <div key={t.name} className="filter-item" title={t.message} onContextMenu={e => openMenu(e, setMenu, tagMenu(t))}>
          <Icon name="Tag" size={13} className="yellow" />
          <span className="col mono">{t.name}</span>
        </div>
      )) : <div className="filter-empty">无标签</div>,
    },
    {
      key: 'submodules', icon: 'Submodule', label: 'SUBMODULES', count: subItems.length,
      children: subItems.length ? subItems.map(s => (
        <div key={s.path} className="filter-item" onContextMenu={e => openMenu(e, setMenu, submoduleMenu(s))}>
          <Icon name="Submodule" size={13} className="dim" />
          <span className="col mono">{s.name || s.path}</span>
        </div>
      )) : <div className="filter-empty">无子模块</div>,
    },
    {
      key: 'worktrees', icon: 'Worktree', label: 'WORKTREES', count: wtItems.length,
      children: wtItems.length ? wtItems.map(w => (
        <div key={w.path} className="filter-item" title={w.path} onContextMenu={e => openMenu(e, setMenu, worktreeMenu(w))}>
          <Icon name="Worktree" size={13} className="dim" />
          <span className="col mono">{w.branch || (w.detached ? 'detached' : w.path)}</span>
        </div>
      )) : <div className="filter-empty">无 worktree</div>,
    },
  ]

  return (
    <aside className="filter-panel">
      <div className="filter-search">
        <Icon name="Search" size={13} />
        <input value={filter} onChange={e => onFilter(e.target.value)} placeholder="Filter Branches/Tags/Submodules" />
        {filter && <button className="clear" onClick={() => onFilter('')}><Icon name="Close" size={9} /></button>}
      </div>
      <div className="filter-tree" onContextMenu={e => { if (e.target === e.currentTarget) openMenu(e, setMenu, blankMenu()) }}>
        {groups.map(g => (
          <div key={g.key} className="filter-group" onContextMenu={e => {
            if ((e.target as HTMLElement).closest('.filter-children')) return
            openMenu(e, setMenu, groupMenu(g.key))
          }}>
            <div className="filter-group-head" onClick={() => toggle(g.key)}>
              <Icon name={collapsed.has(g.key) ? 'Down' : 'Up'} size={11} className="dim" />
              <Icon name={g.icon} size={13} className="dim" />
              <span className="group-label">{g.label} ({g.count})</span>
              <button className="row-action" title="新建/管理" onClick={e => {
                e.stopPropagation()
                setMenu({ x: e.clientX, y: e.clientY, items: groupMenu(g.key) })
              }}>
                <Icon name="More" size={12} />
              </button>
            </div>
            {!collapsed.has(g.key) && <div className="filter-children">{g.children}</div>}
          </div>
        ))}
      </div>

      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}

      {modal && (
        <Modal title={{
          branch: '新建分支', renameBranch: '重命名分支', upstream: '设置上游', branchFrom: '从此新建分支',
          tag: '新建标签', tagFrom: '新建标签', remote: '添加远程', remoteEdit: '编辑远程',
          submodule: '添加子模块', worktree: '新建 Worktree', rebase: '变基到',
        }[modal] || ''} onClose={() => setModal(null)} footer={<>
          <button className="btn" onClick={() => setModal(null)}>取消</button>
          <button className="btn primary" disabled={busy || !name.trim()} onClick={() => {
            const done = async () => {
              switch (modal) {
                case 'branch': await api.createBranch(repo.id, name.trim(), undefined, false); break
                case 'branchFrom': await api.createBranch(repo.id, name.trim(), value, false); break
                case 'renameBranch': await api.renameBranch(repo.id, value, name.trim()); break
                case 'upstream': await api.setUpstream(repo.id, name, value); break
                case 'tag': await api.createTag(repo.id, name.trim(), undefined); break
                case 'tagFrom': await api.createTag(repo.id, name.trim(), value); break
                case 'remote': await api.remoteAdd(repo.id, name.trim(), value); break
                case 'remoteEdit': await api.remoteSetURL(repo.id, name, value); break
                case 'submodule': await api.submoduleAdd(repo.id, value, name.trim()); break
                case 'worktree': await api.worktreeAdd(repo.id, name.trim(), value || undefined); break
                case 'rebase': await api.rebase(repo.id, value, name.trim()); break
              }
              setModal(null); onRefresh(); loadWorktrees()
            }
            run(done, '已完成')
          }}>确定</button>
        </>}>
          {modal === 'renameBranch' ? (
            <Field label="新分支名"><input className="txt" autoFocus value={name} onChange={e => setName(e.target.value)} /></Field>
          ) : (
            <Field label={modal === 'worktree' ? '路径' : modal === 'submodule' ? '本地路径' : '名称'}>
              <input className="txt" autoFocus value={name} onChange={e => setName(e.target.value)} />
            </Field>
          )}
          {['upstream', 'remote', 'remoteEdit', 'submodule', 'worktree', 'branchFrom', 'tagFrom', 'rebase'].includes(modal) && (
            <Field label={modal === 'upstream' ? '上游分支（留空取消）' : modal === 'worktree' ? '分支（可选）' : modal === 'rebase' ? '变基目标分支' : modal === 'remoteEdit' ? 'URL' : modal === 'branchFrom' || modal === 'tagFrom' ? '起始点' : 'URL'}>
              <input className="txt" value={value} onChange={e => setValue(e.target.value)} placeholder={modal === 'upstream' ? 'origin/main' : 'HEAD'} />
            </Field>
          )}
        </Modal>
      )}
      {confirmNode}
    </aside>
  )
}
