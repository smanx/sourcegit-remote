import { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import Icon from '../icons'
import ContextMenu, { openMenu, type MenuItem } from './ContextMenu'
import type { Branch, Repo, Stash, Tag } from '../types'
import { Empty, Field, Modal, formatTime, shortSha, useConfirm, useToast } from './common'

interface Props {
  repo: Repo
  initialTab?: string
  onRefresh: () => void
}

type Tab = 'branches' | 'tags' | 'remotes' | 'stashes' | 'submodules' | 'worktrees'

interface TreeNode { name: string; full: string; children: Map<string, TreeNode>; branch?: Branch; isFolder: boolean }

// 自然排序（对应 SourceGit NumericSort.cs）：数字段按数值排序，短的在前
function naturalCompare(a: string, b: string): number {
  const ai = [...a], bi = [...b]
  let i = 0, j = 0
  while (i < ai.length && j < bi.length) {
    if (/\d/.test(ai[i]) && /\d/.test(bi[j])) {
      let na = '', nb = ''
      while (i < ai.length && /\d/.test(ai[i])) na += ai[i++]
      while (j < bi.length && /\d/.test(bi[j])) nb += bi[j++]
      if (na.length !== nb.length) return na.length - nb.length
      if (na !== nb) return na < nb ? -1 : 1
    } else {
      const ca = ai[i].toLowerCase(), cb = bi[j].toLowerCase()
      if (ca !== cb) return ca < cb ? -1 : 1
      i++; j++
    }
  }
  return ai.length - bi.length
}

function buildTree(branches: Branch[]): TreeNode {
  const root: TreeNode = { name: '', full: '', children: new Map(), isFolder: true }
  for (const b of branches) {
    const parts = b.name.split('/')
    let cur = root
    for (let i = 0; i < parts.length; i++) {
      const seg = parts.slice(0, i + 1).join('/')
      if (!cur.children.has(seg)) cur.children.set(seg, { name: parts[i], full: seg, children: new Map(), isFolder: i < parts.length - 1 })
      cur = cur.children.get(seg)!
    }
    cur.branch = b
    cur.isFolder = false
  }
  return root
}

export default function BranchesView({ repo, initialTab = 'branches', onRefresh }: Props) {
  const toast = useToast()
  const { confirm, node: confirmNode } = useConfirm()
  const [tab, setTab] = useState<Tab>(initialTab as Tab)
  const [branches, setBranches] = useState<Branch[]>([])
  const [tags, setTags] = useState<Tag[]>([])
  const [remotes, setRemotes] = useState<{ name: string; url: string; pushURL?: string }[]>([])
  const [stashes, setStashes] = useState<Stash[]>([])
  const [subs, setSubs] = useState<{ name: string; path: string; url: string; hash: string; status: string }[]>([])
  const [worktrees, setWorktrees] = useState<{ path: string; head: string; branch: string; bare: boolean; detached: boolean; locked: boolean }[]>([])

  const [modal, setModal] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [value, setValue] = useState('')
  const [target, setTarget] = useState('')
  const [busy, setBusy] = useState(false)
  const [sortMode, setSortMode] = useState<'name' | 'date'>('name')
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [pinned, setPinned] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem('sg-pinned-' + repo.id) || '[]')) } catch { return new Set() }
  })

  const load = useCallback(async () => {
    try {
      const [b, t, r, s, sm, wt] = await Promise.all([
        api.branches(repo.id), api.tags(repo.id), api.remotes(repo.id),
        api.stashes(repo.id), api.submodules(repo.id), api.worktrees(repo.id),
      ])
      setBranches(b); setTags(t); setRemotes(r); setStashes(s); setSubs(sm as any); setWorktrees(wt)
    } catch (e) { toast.error(e) }
  }, [repo.id, toast])
  useEffect(() => { load() }, [load])

  useEffect(() => { localStorage.setItem('sg-pinned-' + repo.id, JSON.stringify([...pinned])) }, [pinned, repo.id])

  const run = async (fn: () => Promise<unknown>, msg: string) => {
    setBusy(true)
    try { await fn(); toast.push(msg, 'success'); load(); onRefresh() }
    catch (e) { toast.error(e) } finally { setBusy(false) }
  }

  const sortedBranches = useMemo(() => sortMode === 'name'
    ? [...branches].sort((a, b) => a.name.localeCompare(b.name))
    : branches, [branches, sortMode])
  const tree = useMemo(() => buildTree(sortedBranches), [sortedBranches])

  const tabs: { key: Tab; label: string; count: number }[] = [
    { key: 'branches', label: '分支', count: branches.length },
    { key: 'tags', label: '标签', count: tags.length },
    { key: 'remotes', label: '远程', count: remotes.length },
    { key: 'stashes', label: '储藏', count: stashes.length },
    { key: 'submodules', label: '子模块', count: subs.length },
    { key: 'worktrees', label: 'Worktree', count: worktrees.length },
  ]

  const openModal = (m: string, initial?: { name?: string; value?: string; target?: string }) => {
    setModal(m); setName(initial?.name || ''); setValue(initial?.value || ''); setTarget(initial?.target || '')
  }

  const nodeMenu = (b: Branch) => [
    { label: '切换', icon: 'Check', run: () => run(() => api.checkout(repo.id, b.name), `已切换到 ${b.name}`) },
    { label: '重命名', icon: 'Edit', run: () => openModal('renameBranch', { name: b.name }) },
    { label: '设置上游', icon: 'Remote', run: () => openModal('upstream', { name: b.name, value: b.upstream || '' }) },
    { label: pinned.has(b.name) ? '取消固定' : '固定', icon: 'Bookmark', run: () => setPinned(prev => {
      const n = new Set(prev); if (n.has(b.name)) n.delete(b.name); else n.add(b.name); return n
    }) },
    { label: '创建 Pull Request', icon: 'Remote', run: () => {
      const url = remotes[0]?.url || ''
      if (!url) { toast.push('未配置远程', 'error'); return }
      api.prUrl(url, b.name).then(r => {
        if (!r.url) { toast.push('该平台不支持 PR 链接', 'error'); return }
        window.open(r.url, '_blank', 'noreferrer')
      }).catch(toast.error)
    } },
    { label: '删除', icon: 'Close', danger: true, run: () => confirm('删除分支', `确定删除 ${b.name}？`, '删除', true).then(ok => {
      if (ok) run(() => api.deleteBranch(repo.id, b.name, true), '已删除')
    }) },
  ]

  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null)

  // Tag 右键（原版 TagsView.OnTagsContextRequested）
  const tagMenu = (t: Tag): MenuItem[] => [
    { label: '新建分支...', icon: 'Branch.Add', run: () => openModal('branch', { target: t.hash }) },
    { label: '检出标签...', icon: 'Detached', run: () => run(() => api.checkoutDetach(repo.id, t.hash), '已检出') },
    { separator: true },
    { label: `推送 ${t.name}...`, icon: 'Push', disabled: remotes.length === 0, run: () => run(() => api.pushTags(repo.id, remotes[0]?.name || 'origin'), '已推送') },
    { label: `删除 ${t.name}...`, icon: 'Clear', danger: true, run: () => confirm('删除标签', `删除 ${t.name}？`, '删除', true).then(ok => { if (ok) run(() => api.deleteTag(repo.id, t.name), '已删除') }) },
    { separator: true },
    { label: '与当前 HEAD 比较', icon: 'Compare', run: () => toast.push('请在版本比较页选择', 'info') },
    { separator: true },
    { label: '存档(archive)...', icon: 'Archive', run: () => {
      const p = prompt('归档文件路径', `archive-${t.name}.zip`)
      if (p) run(() => api.archive(repo.id, t.hash, p, 'zip'), '已归档')
    } },
    { separator: true },
    { label: '复制标签名', icon: 'Copy', run: () => navigator.clipboard?.writeText(t.name) },
    ...(t.message ? [{ label: '复制标签信息', icon: 'Copy', run: () => navigator.clipboard?.writeText(t.message!) }] : []),
  ]

  // Remote 右键（原版 BranchTree.CreateContextMenuForRemote）
  const remoteMenu = (r: { name: string; url: string; pushURL?: string }): MenuItem[] => [
    { label: '在浏览器中打开', icon: 'OpenWith', run: () => {
      const url = r.url.replace(/\.git$/, '').replace(/^git@([^:]+):/, 'https://$1/')
      window.open(url, '_blank', 'noreferrer')
    } },
    { label: '拉取(fetch)更新', icon: 'Fetch', run: () => run(() => api.fetch(repo.id, { remote: r.name }), '已获取') },
    { label: '清理远程已删除分支', icon: 'Clean', run: () => run(() => api.remotePrune(repo.id, r.name), '已清理') },
    { label: '抓取到新分支 (Fetch Into)...', icon: 'Fetch', run: () => {
      const rb = prompt('远程分支名', 'main')
      if (rb) { const lb = prompt('本地分支名', rb) || rb; run(() => api.fetchInto(repo.id, r.name, rb, lb), '已抓取') }
    } },
    { separator: true },
    { label: '编辑...', icon: 'Edit', run: () => openModal('remoteEdit', { name: r.name, value: r.url }) },
    { label: '设置 Push URL...', icon: 'Remote', run: () => {
      const u = prompt('Push URL（留空则清除）', r.pushURL || '')
      if (u !== null) run(() => api.remoteSetURL(repo.id, r.name, u, true, u === ''), '已设置')
    } },
    { label: '重命名...', icon: 'Rename', run: () => {
      const n = prompt('新远程名', r.name)
      if (n) run(() => api.remoteRename(repo.id, r.name, n), '已重命名')
    } },
    { label: '删除...', icon: 'Clear', danger: true, run: () => confirm('删除远程', `删除 ${r.name}？`, '删除', true).then(ok => { if (ok) run(() => api.remoteRemove(repo.id, r.name), '已删除') }) },
    { separator: true },
    { label: '复制远程地址', icon: 'Copy', run: () => navigator.clipboard?.writeText(r.url) },
  ]

  // Submodule 右键（原版 SubmodulesView.OnItemContextRequested）
  const submoduleMenu = (s: { name: string; path: string; url: string; hash: string; status: string }): MenuItem[] => [
    { label: '更新', icon: 'Loading', run: () => run(() => api.submoduleUpdate(repo.id, true, true), '已更新') },
    { label: '修改远程地址', icon: 'Edit', run: () => {
      const u = prompt('新 URL', s.url)
      if (u) run(() => api.submoduleSetURL(repo.id, s.path, u), '已修改')
    } },
    { label: '修改跟踪分支', icon: 'Track', run: () => {
      const b = prompt('分支名', 'main')
      if (b) run(() => api.submoduleSetBranch(repo.id, s.path, b), '已修改')
    } },
    { label: '取消初始化 (deinit)...', icon: 'Undo', run: () => confirm('取消初始化子模块', `取消初始化 ${s.path}？`, '取消初始化', true).then(ok => { if (ok) run(() => api.submoduleDeinit(repo.id, s.path, true), '已取消初始化') }) },
    { label: '删除', icon: 'Clear', danger: true, run: () => confirm('删除子模块', `删除 ${s.path}？`, '删除', true).then(ok => { if (ok) run(() => api.submoduleRemove(repo.id, s.path), '已删除') }) },
    { separator: true },
    { label: '复制 SHA', icon: 'Copy', run: () => navigator.clipboard?.writeText(s.hash) },
    { label: '复制 URL', icon: 'Copy', run: () => navigator.clipboard?.writeText(s.url) },
  ]

  // Worktree 右键（原版 Repository.OnWorktreeContextRequested）
  const worktreeMenu = (w: { path: string; branch: string; locked: boolean }): MenuItem[] => [
    { separator: true },
    w.locked
      ? { label: '解除工作树锁定', icon: 'Unlock', run: () => run(() => api.worktreeLock(repo.id, w.path, false), '已解锁') }
      : { label: '锁定工作树', icon: 'Lock', run: () => run(() => api.worktreeLock(repo.id, w.path, true), '已锁定') },
    { label: '移除工作树', icon: 'Clear', danger: true, run: () => confirm('移除工作树', `移除 ${w.path}？`, '移除', true).then(ok => { if (ok) run(() => api.worktreeRemove(repo.id, w.path, true), '已移除') }) },
    { separator: true },
    { label: '复制工作树路径', icon: 'Copy', run: () => navigator.clipboard?.writeText(w.path) },
  ]

  // Stash 右键（原版 StashesPage.OnStashContextRequested）
  const stashMenu = (s: Stash): MenuItem[] => [
    { label: '应用(apply)', icon: 'CheckCircled', run: () => run(() => api.stashApply(repo.id, s.index, false), '已应用') },
    { label: '检出新分支', icon: 'Branch.Add', run: () => openModal('stashBranch', { value: String(s.index) }) },
    { label: '删除(drop)', icon: 'Clear', danger: true, run: () => run(() => api.stashDrop(repo.id, s.index), '已删除') },
    { separator: true },
    { label: '另存为补丁...', icon: 'Save', run: () => {
      const p = prompt('补丁文件路径', `stash-${s.index}.patch`)
      if (p) run(() => api.saveStashPatch(repo.id, s.index, p), '已保存')
    } },
    { separator: true },
    { label: '复制描述信息', icon: 'Copy', run: () => navigator.clipboard?.writeText(s.message) },
  ]
  useEffect(() => {
    if (!menu) return
    const close = () => setMenu(null)
    window.addEventListener('click', close)
    return () => window.removeEventListener('click', close)
  }, [menu])

  return (
    <div className="content">
      <div className="tabs">
        {tabs.map(t => <div key={t.key} className={`tab ${tab === t.key ? 'active' : ''}`} onClick={() => setTab(t.key)}>{t.label} <span className="badge">{t.count}</span></div>)}
        <div className="spacer" />
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, paddingRight: 8 }}>
          {tab === 'branches' && <>
            <select className="txt" value={sortMode} onChange={e => setSortMode(e.target.value as any)} style={{ height: 24 }}>
              <option value="name">按名称</option><option value="date">按日期</option>
            </select>
            <button className="btn sm" onClick={() => openModal('branch')}>+ 新建分支</button>
          </>}
          {tab === 'tags' && <>
            <button className="btn sm" onClick={() => openModal('tag')}>+ 新建标签</button>
            <button className="btn sm" disabled={busy || remotes.length === 0} onClick={() => run(() => api.pushTags(repo.id, remotes[0]?.name || 'origin'), '标签已推送')}>推送标签</button>
          </>}
          {tab === 'stashes' && <button className="btn sm" disabled={busy || stashes.length === 0} onClick={() => confirm('清空储藏', '确定清空所有储藏？', '清空', true).then(ok => { if (ok) run(() => api.stashClear(repo.id), '已清空') })}>清空储藏</button>}
          {tab === 'remotes' && <button className="btn sm" onClick={() => openModal('remote')}>+ 添加远程</button>}
          {tab === 'submodules' && <button className="btn sm" onClick={() => openModal('submodule')}>+ 添加子模块</button>}
          {tab === 'worktrees' && <>
            <button className="btn sm" onClick={() => run(() => api.worktreePrune(repo.id), '已清理')}>清理</button>
            <button className="btn sm" onClick={() => openModal('worktree')}>+ 新建 Worktree</button>
          </>}
          <button className="btn sm" onClick={load}>刷新</button>
        </div>
      </div>

      <div className="list">
        {tab === 'branches' && (
          <>
            {[...pinned].filter(n => branches.some(b => b.name === n)).length > 0 && (
              <>
                <div className="row row-head"><div className="col">📌 固定分支</div></div>
                {[...pinned].filter(n => branches.some(b => b.name === n)).map(n => {
                  const b = branches.find(x => x.name === n)!
                  return <div key={n} className="row" onContextMenu={e => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, items: nodeMenu(b) }) }}>
                    <Icon name="Bookmark" size={13} className="yellow" />
                    <span className="col mono">{b.name}</span>
                    {b.isHead && <span className="badge head">当前</span>}
                    <span className="dim mono" style={{ width: 80 }}>{shortSha(b.hash)}</span>
                  </div>
                })}
              </>
            )}
            <div className="row row-head"><div className="col">所有分支</div></div>
            {renderTreeNodes(tree.children, 0)}
          </>
        )}

        {tab === 'tags' && (
          <>
            <div className="row row-head"><div style={{ width: 200 }}>标签</div><div style={{ width: 90 }}>提交</div><div className="col">说明</div><div style={{ width: 70 }} /></div>
            {tags.length === 0 && <Empty text="没有标签" />}
            {tags.map(t => <div key={t.name} className="row" onContextMenu={e => openMenu(e, setMenu, tagMenu(t))}>
              <div style={{ width: 200 }}>🏷 {t.name} {t.isAnnotated && <span className="badge tag">附注</span>}</div>
              <div className="col mono dim" style={{ width: 90 }}>{shortSha(t.hash)}</div>
              <div className="col dim">{t.message}</div>
              <div style={{ width: 70, textAlign: 'right' }}>
                <button className="btn sm danger" disabled={busy} onClick={() => confirm('删除标签', `删除 ${t.name}？`, '删除', true).then(ok => { if (ok) run(() => api.deleteTag(repo.id, t.name), '已删除') })}>删除</button>
              </div>
            </div>)}
          </>
        )}

        {tab === 'remotes' && (
          <>
            <div className="row row-head"><div style={{ width: 160 }}>名称</div><div className="col">URL</div><div className="col">Push URL</div><div style={{ width: 200 }} /></div>
            {remotes.length === 0 && <Empty text="没有远程仓库" />}
            {remotes.map(r => <div key={r.name} className="row" onContextMenu={e => openMenu(e, setMenu, remoteMenu(r))}>
              <div className="col mono" style={{ width: 160 }}>{r.name}</div>
              <div className="col mono dim" title={r.url}>{r.url}</div>
              <div className="col mono dim">{r.pushURL || '—'}</div>
              <div style={{ width: 200, display: 'flex', gap: 4, justifyContent: 'flex-end' }}>
                <button className="btn sm" disabled={busy} onClick={() => run(() => api.fetch(repo.id, { remote: r.name }), '已获取')}>获取</button>
                <button className="btn sm" disabled={busy} onClick={() => run(() => api.remotePrune(repo.id, r.name), '已清理')}>Prune</button>
                <button className="btn sm" onClick={() => openModal('remoteEdit', { name: r.name, value: r.url })}>编辑</button>
                <button className="btn sm danger" onClick={() => confirm('删除远程', `删除 ${r.name}？`, '删除', true).then(ok => { if (ok) run(() => api.remoteRemove(repo.id, r.name), '已删除') })}>删除</button>
              </div>
            </div>)}
          </>
        )}

        {tab === 'stashes' && (
          <>
            <div className="row row-head"><div style={{ width: 80 }}>编号</div><div className="col">说明</div><div style={{ width: 130 }}>时间</div><div style={{ width: 170 }} /></div>
            {stashes.length === 0 && <Empty text="没有储藏" />}
            {stashes.map(s => <div key={s.index} className="row" onContextMenu={e => openMenu(e, setMenu, stashMenu(s))}>
              <div style={{ width: 80 }} className="mono dim">stash@{s.index}</div>
              <div className="col" title={s.sha}>{s.message}</div>
              <div className="dim" style={{ width: 130, fontSize: 11 }}>{formatTime(s.time)}</div>
              <div style={{ width: 170, display: 'flex', gap: 4, justifyContent: 'flex-end' }}>
                <button className="btn sm" disabled={busy} onClick={() => openModal('stashBranch', { value: String(s.index) })}>新建分支</button>
                <button className="btn sm" disabled={busy} onClick={() => run(() => api.stashApply(repo.id, s.index, false), '已应用')}>应用</button>
                <button className="btn sm" disabled={busy} onClick={() => run(() => api.stashApply(repo.id, s.index, true), '已弹出')}>弹出</button>
                <button className="btn sm danger" onClick={() => confirm('删除储藏', `删除 stash@{${s.index}}？`, '删除', true).then(ok => { if (ok) run(() => api.stashDrop(repo.id, s.index), '已删除') })}>删除</button>
              </div>
            </div>)}
          </>
        )}

        {tab === 'submodules' && (
          <>
            <div className="row row-head"><div className="col" style={{ width: 220 }}>路径</div><div className="col">URL</div><div style={{ width: 90 }}>提交</div><div style={{ width: 100 }}>状态</div><div style={{ width: 90 }} /></div>
            {subs.length === 0 && <Empty text="没有子模块" />}
            {subs.map(s => <div key={s.path} className="row" onContextMenu={e => openMenu(e, setMenu, submoduleMenu(s))}>
              <div className="col" style={{ width: 220 }}>▣ {s.path}</div>
              <div className="col mono dim">{s.url}</div>
              <div className="mono dim" style={{ width: 90 }}>{shortSha(s.hash)}</div>
              <div style={{ width: 100 }} className={s.status?.includes('+') ? 'yellow' : 'dim'}>{s.status || '正常'}</div>
              <div style={{ width: 90, textAlign: 'right' }}>
                <button className="btn sm danger" onClick={() => confirm('删除子模块', `删除 ${s.path}？`, '删除', true).then(ok => { if (ok) run(() => api.submoduleRemove(repo.id, s.path), '已删除') })}>删除</button>
              </div>
            </div>)}
          </>
        )}

        {tab === 'worktrees' && (
          <>
            <div className="row row-head"><div className="col" style={{ width: 300 }}>路径</div><div style={{ width: 140 }}>分支</div><div style={{ width: 90 }}>HEAD</div><div style={{ width: 160 }} /></div>
            {worktrees.length === 0 && <Empty text="没有 worktree" />}
            {worktrees.map(w => <div key={w.path} className="row" onContextMenu={e => openMenu(e, setMenu, worktreeMenu(w))}>
              <div className="col mono" style={{ width: 300 }} title={w.path}>{w.bare ? '🌐' : '▣'} {w.path}</div>
              <div style={{ width: 140 }} className="mono">{w.branch || (w.detached ? 'detached' : '—')}</div>
              <div className="mono dim" style={{ width: 90 }}>{shortSha(w.head)}</div>
              <div style={{ width: 160, display: 'flex', gap: 4, justifyContent: 'flex-end' }}>
                <button className="btn sm" disabled={busy} onClick={() => run(() => api.worktreeLock(repo.id, w.path, !w.locked), w.locked ? '已解锁' : '已锁定')}>{w.locked ? '解锁' : '锁定'}</button>
                {!w.bare && <button className="btn sm danger" disabled={busy} onClick={() => confirm('删除 Worktree', `删除 ${w.path}？`, '删除', true).then(ok => { if (ok) run(() => api.worktreeRemove(repo.id, w.path, true), '已删除') })}>删除</button>}
              </div>
            </div>)}
          </>
        )}
      </div>

      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}

      {modal && (
        <Modal title={{
          branch: '新建分支', renameBranch: '重命名分支', upstream: '设置上游', tag: '新建标签',
          remote: '添加远程', remoteEdit: '编辑远程', submodule: '添加子模块', worktree: '新建 Worktree', stashBranch: '从储藏创建分支',
        }[modal] || ''} onClose={() => setModal(null)} footer={<>
          <button className="btn" onClick={() => setModal(null)}>取消</button>
          <button className="btn primary" disabled={busy || !name.trim()} onClick={() => {
            const done = async () => {
              switch (modal) {
                case 'branch': await api.createBranch(repo.id, name.trim(), target || undefined, false); break
                case 'renameBranch': await api.renameBranch(repo.id, name, value); break
                case 'upstream': await api.setUpstream(repo.id, name, value); break
                case 'tag': await api.createTag(repo.id, name.trim(), target || undefined); break
                case 'remote': await api.remoteAdd(repo.id, name.trim(), value); break
                case 'remoteEdit': await api.remoteSetURL(repo.id, name, value); break
                case 'submodule': await api.submoduleAdd(repo.id, value, name.trim(), target || undefined); break
                case 'worktree': await api.worktreeAdd(repo.id, name.trim(), value || undefined); break
                case 'stashBranch': await api.stashBranch(repo.id, name.trim(), parseInt(value || '0') || 0); break
              }
              setModal(null); load(); onRefresh()
            }
            run(done, '已完成')
          }}>确定</button>
        </>}>
          <Field label={modal === 'branch' || modal === 'tag' ? '名称' : modal === 'worktree' ? '路径' : modal === 'submodule' ? '本地路径' : '名称'}>
            <input className="txt" autoFocus value={name} onChange={e => setName(e.target.value)} />
          </Field>
          {modal === 'renameBranch' && <Field label="新名称"><input className="txt" value={value} onChange={e => setValue(e.target.value)} /></Field>}
          {['upstream', 'remote', 'remoteEdit', 'submodule', 'worktree'].includes(modal) && (
            <Field label={modal === 'upstream' ? '上游分支（留空取消）' : modal === 'worktree' ? '分支（可选）' : 'URL'}>
              <input className="txt" value={value} onChange={e => setValue(e.target.value)} placeholder={modal === 'upstream' ? 'origin/main' : ''} />
            </Field>
          )}
          {['branch', 'tag', 'submodule'].includes(modal) && (
            <Field label={modal === 'submodule' ? '分支（可选）' : '起始点（可选）'}>
              <input className="txt" value={target} onChange={e => setTarget(e.target.value)} placeholder="HEAD" />
            </Field>
          )}
        </Modal>
      )}
      {confirmNode}
    </div>
  )

  function renderTreeNodes(nodes: Map<string, TreeNode>, depth: number): React.ReactNode {
    const sorted = [...nodes.values()].sort((a, b) => {
      if (a.branch && !b.branch) return 1
      if (!a.branch && b.branch) return -1
      return naturalCompare(a.name, b.name)
    })
    return sorted.map(node => {
      if (node.branch && node.children.size === 0) {
        const b = node.branch
        return <div key={node.full} className="row" style={{ paddingLeft: 10 + depth * 16 }}
          onContextMenu={e => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, items: nodeMenu(b) }) }}>
          <Icon name="Branch" size={13} className={b.isHead ? 'green' : 'dim'} />
          <span className="col mono">{node.name}</span>
          {b.isHead && <span className="badge head">当前</span>}
          {pinned.has(b.name) && <Icon name="Bookmark" size={11} className="yellow" />}
          {(!!b.ahead || !!b.behind) && <span className="track">{b.ahead || 0}↑ {b.behind || 0}↓</span>}
          <span className="dim mono" style={{ width: 80 }}>{shortSha(b.hash)}</span>
        </div>
      }
      const isCollapsed = collapsed.has(node.full)
      return (
        <div key={node.full}>
          <div className="row" style={{ paddingLeft: 10 + depth * 16 }} onClick={() => setCollapsed(prev => {
            const n = new Set(prev); if (n.has(node.full)) n.delete(node.full); else n.add(node.full); return n
          })}>
            <Icon name={isCollapsed ? 'Down' : 'Up'} size={11} className="dim" />
            <Icon name="Folder" size={13} className="yellow" />
            <span className="col mono">{node.name}</span>
          </div>
          {!isCollapsed && renderTreeNodes(node.children, depth + 1)}
        </div>
      )
    })
  }
}
