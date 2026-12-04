import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api'
import Icon from '../icons'
import type { Commit, CommitSignInfo, CommitStat, IssueTracker, Ref, Remote, Repo } from '../types'
import { Empty, Field, Modal, formatTime, refBadges, shortSha, useConfirm, useToast } from './common'
import CommitGraphView, { generateGraph, type Highlighting } from './CommitGraph'
import CommitMessage from './CommitMessage'
import DiffView from './DiffView'
import ContextMenu, { type MenuItem as CtxMenuItem } from './ContextMenu'

interface Props {
  repo: Repo
  onOpenBlame: (path: string, rev: string) => void
  onOpenFileHistory?: (path: string) => void
  onRefresh: () => void
}

const SEARCH_MODES = [
  { value: 'message', label: '信息' },
  { value: 'author', label: '作者' },
  { value: 'sha', label: 'SHA' },
  { value: 'path', label: '路径' },
  { value: 'content', label: '内容' },
]

type MenuItem = CtxMenuItem


const AVATAR_COLORS = ['#4a6fa5', '#8c5a8c', '#5a8c6f', '#a5724a', '#4a8c8c', '#8c4a5a']

function Avatar({ name, size = 18 }: { name: string; size?: number }) {
  let h = 0
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0
  return (
    <span className="avatar" style={{ width: size, height: size, background: AVATAR_COLORS[Math.abs(h) % AVATAR_COLORS.length], fontSize: Math.max(9, size * 0.5) }}>
      {(name.trim()[0] || '?').toUpperCase()}
    </span>
  )
}

function relativeTime(t: string): string {
  const d = new Date(t).getTime()
  if (isNaN(d)) return t
  const days = Math.floor((Date.now() - d) / 86400000)
  if (days <= 0) return 'today'
  if (days === 1) return '1 day ago'
  if (days < 30) return `${days} days ago`
  const months = Math.floor(days / 30)
  if (months < 12) return `${months} month${months > 1 ? 's' : ''} ago`
  const years = Math.floor(days / 365)
  return `${years} year${years > 1 ? 's' : ''} ago`
}

export default function HistoryView({ repo, onOpenBlame, onOpenFileHistory, onRefresh }: Props) {
  const toast = useToast()
  const { confirm, node: confirmNode } = useConfirm()
  const [commits, setCommits] = useState<Commit[]>([])
  const [loading, setLoading] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [detail, setDetail] = useState<{ commit: Commit; stats: CommitStat[] } | null>(null)
  const [detailDiff, setDetailDiff] = useState<any[] | null>(null)
  const [all, setAll] = useState(false)
  const [firstParent, setFirstParent] = useState(false)
  const [search, setSearch] = useState('')
  const [searchMode, setSearchMode] = useState('message')
  const [limit, setLimit] = useState(300)
  const [highlighting, setHighlighting] = useState<Highlighting>('all')
  const [action, setAction] = useState<{ type: 'cherryPick' | 'revert' | 'reset' | 'merge' | 'rebase' | 'branch' | 'tag'; sha: string } | null>(null)
  const [actionValue, setActionValue] = useState('')
  const [resetMode, setResetMode] = useState('soft')
  const [signature, setSignature] = useState<CommitSignInfo | null>(null)
  const [containsRefs, setContainsRefs] = useState<Ref[]>([])
  const [relationOpen, setRelationOpen] = useState(false)
  const [issueTrackers, setIssueTrackers] = useState<IssueTracker[]>([])
  const [remotes, setRemotes] = useState<Remote[]>([])
  const [searchResults, setSearchResults] = useState<Commit[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; sha: string } | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const draggingRef = useRef(false)
  const [listHeight, setListHeight] = useState(360)
  const [detailTab, setDetailTab] = useState<'info' | 'changes' | 'files'>('info')

  useEffect(() => {
    const move = (e: PointerEvent) => {
      if (!draggingRef.current || !containerRef.current) return
      const top = containerRef.current.getBoundingClientRect().top
      setListHeight(Math.max(140, Math.min(window.innerHeight - top - 180, e.clientY - top)))
    }
    const up = () => { draggingRef.current = false; document.body.classList.remove('dragging') }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const list = await api.log(repo.id, { limit, all, firstParent })
      setCommits(list)
      if (selected && !list.some(c => c.sha === selected)) setSelected(null)
    } catch (e) { toast.error(e) } finally { setLoading(false) }
  }, [repo.id, limit, all, firstParent, selected, toast])

  useEffect(() => { load() }, [load])

  // 标记当前分支可达的 commit（用于高亮 current 模式）
  const marked = useMemo(() => {
    if (highlighting !== 'current' && highlighting !== 'currentAndSelected') return commits
    const head = commits.find(c => c.refs?.some(r => r.type === 'head'))?.sha
    if (!head) return commits
    const reachable = new Set<string>()
    const stack = [head]
    const map = new Map(commits.map(c => [c.sha, c]))
    while (stack.length) {
      const sha = stack.pop()!
      if (reachable.has(sha)) continue
      reachable.add(sha)
      const c = map.get(sha)
      c?.parents.forEach(p => stack.push(p))
    }
    return commits.map(c => ({ ...c, isMerged: reachable.has(c.sha) }) as Commit)
  }, [commits, highlighting])

  // 服务端搜索（5 种模式），无搜索词时回退到已加载列表
  useEffect(() => {
    const q = search.trim()
    if (!q) { setSearchResults(null); setSearching(false); return }
    let cancelled = false
    setSearching(true)
    const timer = setTimeout(() => {
      api.search(repo.id, searchMode, q, limit)
        .then(list => { if (!cancelled) setSearchResults(list) })
        .catch(e => { if (!cancelled) toast.error(e) })
        .finally(() => { if (!cancelled) setSearching(false) })
    }, 250)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [repo.id, searchMode, search, limit, toast])

  const filtered = useMemo(() => {
    const base = searchResults ?? marked
    if (!searchResults) return base
    return base
  }, [marked, searchResults])

  // 载入 issue tracker 配置与远程 URL（用于 issue 链接）
  useEffect(() => {
    api.issueTrackers(repo.id).then(setIssueTrackers).catch(() => {})
    api.remotes(repo.id).then(setRemotes).catch(() => {})
  }, [repo.id])

  const select = async (sha: string) => {
    setSelected(sha)
    setDetail(null)
    setDetailDiff(null)
    setSignature(null)
    setContainsRefs([])
    try {
      const d = await api.commitDetail(repo.id, sha)
      setDetail(d)
      const diff = await api.diff(repo.id, { kind: 'commit', rev: sha })
      setDetailDiff(diff.files)
      api.signature(repo.id, sha).then(setSignature).catch(() => {})
      api.refsContains(repo.id, sha).then(setContainsRefs).catch(() => {})
    } catch (e) { toast.error(e) }
  }

  const layout = useMemo(() => generateGraph(filtered, firstParent, highlighting, selected ? new Set([selected]) : new Set()), [filtered, firstParent, highlighting, selected])
  const rowHeight = 30

  const runAction = async () => {
    if (!action) return
    try {
      switch (action.type) {
        case 'cherryPick': await api.cherryPick(repo.id, action.sha); toast.push('已挑拣', 'success'); break
        case 'revert': await api.revert(repo.id, action.sha); toast.push('已回滚', 'success'); break
        case 'reset': await api.reset(repo.id, action.sha, resetMode); toast.push('已重置', 'success'); break
        case 'merge': await api.merge(repo.id, action.sha); toast.push('已合并', 'success'); break
        case 'rebase': await api.rebase(repo.id, action.sha); toast.push('已变基', 'success'); break
        case 'branch': {
          await api.createBranch(repo.id, actionValue, action.sha, false)
          toast.push(`已在 ${shortSha(action.sha)} 创建分支 ${actionValue}`, 'success')
          break
        }
        case 'tag': {
          await api.createTag(repo.id, actionValue, action.sha)
          toast.push(`已创建标签 ${actionValue}`, 'success')
          break
        }
      }
      setAction(null)
      setActionValue('')
      onRefresh()
      load()
    } catch (e) { toast.error(e) }
  }

  const openContext = (e: React.MouseEvent, sha: string) => {
    e.preventDefault()
    setSelected(sha)
    setContextMenu({ x: e.clientX, y: e.clientY, sha })
  }

  useEffect(() => {
    if (!contextMenu) return
    const close = () => setContextMenu(null)
    // 不要在 contextmenu 上关闭：新菜单打开时旧监听会把刚弹出的菜单立刻关掉。
    // 菜单组件自身已用 mousedown / click / Escape 处理关闭。
    window.addEventListener('scroll', close, true)
    return () => window.removeEventListener('scroll', close, true)
  }, [contextMenu])

  const buildMenu = (sha: string): MenuItem[] => {
    const c = commits.find(x => x.sha === sha)
    const remoteURL = remotes[0]?.url || ''
    const commitURL = remoteURL
      ? `${remoteURL.replace(/\.git$/, '').replace(/^git@([^:]+):/, 'https://$1/')}/commit/${sha}`
      : ''
    return [
      { label: 'Cherry-Pick', icon: 'CherryPick', run: () => setAction({ type: 'cherryPick', sha }) },
      { label: '回滚 Revert', icon: 'Undo', run: () => setAction({ type: 'revert', sha }) },
      { label: '合并 Merge', icon: 'Merge', run: () => setAction({ type: 'merge', sha }) },
      { label: '变基到 Rebase onto', icon: 'Rebase', run: () => setAction({ type: 'rebase', sha }) },
      { label: '交互式变基', icon: 'Rebase', submenu: [
        { label: '从此提交开始交互式变基...', run: () =>
          api.rebaseTodoList(repo.id, sha).then(() => toast.push('请在交互式变基窗口继续', 'info')).catch(toast.error) },
        { label: '改写此提交 (Reword)...', run: () => {
          const m = prompt('新的提交信息', c?.subject || '')
          if (m) api.rebaseTodoList(repo.id, sha).then(() => toast.push('请在新窗口完成 Reword', 'info')).catch(toast.error)
        } },
        { label: '压缩到父提交 (Squash)...', run: () =>
          api.rebaseTodoList(repo.id, sha).then(() => toast.push('请在新窗口完成 Squash', 'info')).catch(toast.error) },
        { label: '修正到父提交 (Fixup)...', run: () =>
          api.rebaseTodoList(repo.id, sha).then(() => toast.push('请在新窗口完成 Fixup', 'info')).catch(toast.error) },
        { label: '丢弃此提交 (Drop)', danger: true, run: () =>
          api.rebaseTodoList(repo.id, sha).then(() => toast.push('请在新窗口完成 Drop', 'info')).catch(toast.error) },
      ] },
      { separator: true },
      { label: '在此创建分支...', icon: 'Branch.Add', run: () => { setActionValue(''); setAction({ type: 'branch', sha }) } },
      { label: '在此创建标签...', icon: 'Tag', run: () => { setActionValue(''); setAction({ type: 'tag', sha }) } },
      { label: '检出此提交 (detached)', icon: 'Detached', run: () => api.checkoutDetach(repo.id, sha).then(() => { onRefresh(); load() }).catch(toast.error) },
      { separator: true },
      { label: '重置到此处', icon: 'Reset', danger: true, submenu: [
        { label: '软重置 (--soft)', run: () => { setResetMode('soft'); setAction({ type: 'reset', sha }) } },
        { label: '混合重置 (--mixed)', run: () => { setResetMode('mixed'); setAction({ type: 'reset', sha }) } },
        { label: '硬重置 (--hard)', danger: true, run: () => { setResetMode('hard'); setAction({ type: 'reset', sha }) } },
      ] },
      { label: '与当前 HEAD 比较', icon: 'Compare', run: () => toast.push('请在版本比较页选择', 'info') },
      { label: '存档(archive)...', icon: 'Archive', run: () => {
        const p = prompt('归档文件路径', `archive-${sha.slice(0, 10)}.zip`)
        if (p) api.archive(repo.id, sha, p, 'zip').then(() => toast.push('已归档', 'success')).catch(toast.error)
      } },
      { label: '另存为补丁...', icon: 'Save', run: () => {
        const p = prompt('补丁文件路径', `commit-${sha.slice(0, 10)}.patch`)
        if (p) api.formatPatch(repo.id, sha, p).then(() => toast.push('补丁已保存', 'success')).catch(toast.error)
      } },
      ...(commitURL ? [
        { separator: true } as MenuItem,
        { label: '在浏览器中打开提交', icon: 'OpenWith', run: () => window.open(commitURL, '_blank', 'noreferrer') } as MenuItem,
      ] : []),
      { separator: true },
      { label: '复制', icon: 'Copy', submenu: [
        { label: 'SHA - 主题', run: () => navigator.clipboard?.writeText(`${sha.slice(0, 10)} - ${c?.subject || ''}`) },
        { separator: true },
        { label: 'SHA', icon: 'Hash', run: () => navigator.clipboard?.writeText(sha) },
        { label: '主题', icon: 'Subject', run: () => navigator.clipboard?.writeText(c?.subject || '') },
        { label: '提交信息', icon: 'Message', run: () => navigator.clipboard?.writeText(`${c?.subject || ''}\n\n${c?.body || ''}`) },
        { label: '作者', icon: 'User', run: () => navigator.clipboard?.writeText(`${c?.author.name || ''} <${c?.author.email || ''}>`) },
        { label: '提交者', icon: 'User', run: () => navigator.clipboard?.writeText(`${c?.committer.name || ''} <${c?.committer.email || ''}>`) },
        { label: '修改时间', icon: 'DateTime', run: () => navigator.clipboard?.writeText(c?.author.time || '') },
        { label: '提交时间', icon: 'DateTime', run: () => navigator.clipboard?.writeText(c?.committer.time || '') },
        ...(c?.parents?.length ? [
          { separator: true } as MenuItem,
          { label: '父提交 SHA', icon: 'Hash', run: () => navigator.clipboard?.writeText(c.parents[0]) } as MenuItem,
        ] : []),
        ...(c?.tree ? [{ label: '树 SHA', icon: 'Hash', run: () => navigator.clipboard?.writeText(c.tree!) } as MenuItem] : []),
        ...(commitURL ? [{ label: '提交链接', icon: 'Link', run: () => navigator.clipboard?.writeText(commitURL) } as MenuItem] : []),
      ] },
    ]
  }

  return (
    <div className="content">
      <div className="toolbar search-toolbar" style={{ height: 36, minHeight: 36 }}>
        <Icon name="Search" size={13} className="dim" />
        <select className="txt" value={searchMode} onChange={e => setSearchMode(e.target.value)} style={{ height: 26 }} title="搜索方式">
          {SEARCH_MODES.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
        </select>
        <input className="txt" placeholder="搜索提交…" value={search} onChange={e => setSearch(e.target.value)}
          style={{ width: 220, height: 26 }} />
        {search && <button className="btn sm" onClick={() => setSearch('')}>清除</button>}
        <div className="sep" />
        <label className="checkbox"><input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} />所有分支</label>
        <label className="checkbox"><input type="checkbox" checked={firstParent} onChange={e => setFirstParent(e.target.checked)} />仅第一父</label>
        <select className="txt" value={highlighting} onChange={e => setHighlighting(e.target.value as Highlighting)} style={{ height: 26 }}>
          <option value="all">高亮全部</option>
          <option value="current">仅当前分支</option>
          <option value="selected">仅选中</option>
          <option value="currentAndSelected">当前分支与选中</option>
          <option value="selectedFirstParent">选中及第一父</option>
        </select>
        <div className="spacer" />
        <span className="dim">{searching ? '搜索中…' : `${filtered.length} 条`}</span>
      </div>

      <div className="history-vertical" ref={containerRef}>
        <div className="commit-list-pane" style={{ height: listHeight }}>
          <div className="list" ref={scrollRef}>
            <div className="commit-list-head">
              <div style={{ width: layout.width, minWidth: layout.width }} />
              <div className="col subject-col">GRAPH &amp; SUBJECT</div>
              <div style={{ width: 160 }}>AUTHOR</div>
              <div style={{ width: 100 }}>SHA</div>
              <div style={{ width: 120 }}>COMMIT TIME</div>
            </div>
            {filtered.length === 0 && <Empty text={loading || searching ? '加载中…' : '没有提交'} />}
            <div style={{ position: 'relative' }}>
              <div style={{ position: 'absolute', top: 0, left: 0, zIndex: 1 }}>
                <CommitGraphView commits={filtered} rowHeight={rowHeight} firstParentOnly={firstParent}
                  highlighting={highlighting} selectedSha={selected || undefined} onSelect={select} />
              </div>
              {filtered.map(c => (
                <div key={c.sha} className={`row commit-row ${selected === c.sha ? 'selected' : ''}`}
                  style={{ height: rowHeight, paddingLeft: layout.width, marginLeft: 0 }}
                  onClick={() => select(c.sha)}
                  onContextMenu={e => openContext(e, c.sha)}>
                  <div className="col subject-col" title={c.subject}>
                    <span className="commit-subject">
                      <CommitMessage text={c.subject} trackers={issueTrackers} remotes={remotes} />
                    </span>
                    <span className="ref-badges">{refBadges(c.refs)}</span>
                  </div>
                  <div className="author-cell" style={{ width: 160 }} title={c.author.email}>
                    <Avatar name={c.author.name} />
                    <span className="col">{c.author.name}</span>
                  </div>
                  <div className="mono dim" style={{ width: 100, fontSize: 11 }}>{shortSha(c.sha)}</div>
                  <div className="dim" style={{ width: 120, fontSize: 11 }}>{relativeTime(c.author.time)}</div>
                </div>
              ))}
            </div>
            {filtered.length >= limit && (
              <div style={{ padding: 10, textAlign: 'center' }}>
                <button className="btn sm" onClick={() => setLimit(v => v + 300)}>加载更多</button>
              </div>
            )}
          </div>
        </div>

        <div className="v-splitter" onPointerDown={() => { draggingRef.current = true; document.body.classList.add('dragging') }} />

        <div className="commit-detail-pane">
          <div className="detail-tabs">
            <div className={`detail-tab ${detailTab === 'info' ? 'active' : ''}`} onClick={() => setDetailTab('info')}>INFORMATION</div>
            <div className={`detail-tab ${detailTab === 'changes' ? 'active' : ''}`} onClick={() => setDetailTab('changes')}>CHANGES</div>
            <div className={`detail-tab ${detailTab === 'files' ? 'active' : ''}`} onClick={() => setDetailTab('files')}>FILES</div>
            <div className="spacer" />
            {selected && <>
              <button className="btn sm" onClick={() => setAction({ type: 'cherryPick', sha: selected })}>挑拣</button>
              <button className="btn sm" onClick={() => setAction({ type: 'revert', sha: selected })}>回滚</button>
              <button className="btn sm" onClick={() => setAction({ type: 'merge', sha: selected })}>合并</button>
              <button className="btn sm" onClick={() => setAction({ type: 'rebase', sha: selected })}>变基到</button>
              <button className="btn sm danger" onClick={() => setAction({ type: 'reset', sha: selected })}>重置</button>
            </>}
          </div>
          <div className="list">
            {!detail ? <Empty text="选择一个提交查看详情" /> : detailTab === 'info' ? (
              <div className="commit-info" onContextMenu={e => openContext(e, detail.commit.sha)}>
                <div className="commit-info-author">
                  <Avatar name={detail.commit.author.name} size={40} />
                  <div>
                    <div className="author-name">{detail.commit.author.name}</div>
                    <div className="dim">{detail.commit.author.email}</div>
                    <div className="dim" style={{ fontSize: 11 }}>{formatTime(detail.commit.author.time)}</div>
                  </div>
                  {signature && signature.verifyResult !== 'N' && (
                    <span className={`sign-badge ${['G', 'Y'].includes(signature.verifyResult) ? 'good' : ['B', 'X', 'R', 'E'].includes(signature.verifyResult) ? 'bad' : 'unknown'}`}
                      title={`${signature.verifyResult} · ${signature.signer} · ${signature.key}`}>
                      <Icon name={['G', 'Y'].includes(signature.verifyResult) ? 'Check' : 'Info'} size={12} />
                      {signature.verifyResult === 'G' ? '已签名并验证' : `签名 ${signature.verifyResult}`}
                    </span>
                  )}
                </div>
                <div className="commit-info-fields">
                  <div className="field-row">
                    <span className="field-label">SHA</span>
                    <span className="mono">{detail.commit.sha}</span>
                    <button className="row-action" title="复制 SHA" onClick={() => navigator.clipboard?.writeText(detail.commit.sha)}><Icon name="Copy" size={12} /></button>
                    <button className="row-action" title="定位到此提交" onClick={() => select(detail.commit.sha)}><Icon name="Target" size={12} /></button>
                    {remotes.length > 0 && (
                      <button className="row-action" title="在浏览器打开" onClick={() => {
                        const url = remotes[0].url.replace(/\.git$/, '').replace(/^git@([^:]+):/, 'https://$1/')
                        const m = url.match(/https?:\/\/([^/]+)\/(.+)/)
                        if (m) window.open(`https://${m[1]}/${m[2]}/commit/${detail.commit.sha}`, '_blank', 'noreferrer')
                      }}><Icon name="OpenWith" size={12} /></button>
                    )}
                  </div>
                  <div className="field-row">
                    <span className="field-label">PARENTS</span>
                    <span>
                      {detail.commit.parents.length === 0 ? <span className="dim">—</span> : detail.commit.parents.map(p => (
                        <span key={p} className="mono link-text" style={{ marginRight: 8 }} onClick={() => select(p)} title={p}>{shortSha(p, 10)}</span>
                      ))}
                    </span>
                  </div>
                  <div className="field-row">
                    <span className="field-label">REFS</span>
                    <span className="ref-badges">
                      {refBadges(detail.commit.refs)}
                      {containsRefs.filter(r => !detail.commit.refs?.some(x => x.name === r.name && x.type === r.type)).slice(0, 8).map((r, i) => (
                        <span key={i} className={`badge ${r.type === 'tag' ? 'tag' : r.type === 'remote' ? 'remote' : 'head'}`}>{r.name}</span>
                      ))}
                      {containsRefs.length > 8 && <button className="btn sm" onClick={() => setRelationOpen(true)}>+{containsRefs.length - 8} 更多</button>}
                      <button className="btn sm" title="该提交包含于哪些分支/标签" onClick={() => setRelationOpen(true)}>关系追踪</button>
                    </span>
                  </div>
                  <div className="field-row">
                    <span className="field-label">MESSAGE</span>
                    <span className="message-text">
                      <CommitMessage text={detail.commit.subject} trackers={issueTrackers} remotes={remotes} />
                      {detail.commit.body && (
                        <>
                          {'\n\n'}
                          <CommitMessage text={detail.commit.body} trackers={issueTrackers} remotes={remotes} />
                        </>
                      )}
                    </span>
                  </div>
                </div>
              </div>
            ) : detailTab === 'changes' ? (
              detailDiff ? <DiffView files={detailDiff} repoId={repo.id} oldRev={detail.commit.parents[0] || 'HEAD^'} newRev={detail.commit.sha} onBlame={p => onOpenBlame(p, detail.commit.sha)} /> : <div className="dim" style={{ padding: 12 }}>加载中…</div>
            ) : (
              <div style={{ padding: 8 }}>
                {detail.stats.map(s => (
                  <div key={s.path} className="row" style={{ paddingLeft: 0 }}>
                    <span className="status-char yellow">M</span>
                    <span className="col mono" title={s.path}>{s.path}</span>
                    <span className="green">+{s.additions}</span>
                    <span className="red">-{s.deletions}</span>
                    <button className="btn sm" onClick={() => onOpenBlame(s.path, detail.commit.sha)}>Blame</button>
                    {onOpenFileHistory && <button className="btn sm" onClick={() => onOpenFileHistory(s.path)}>文件历史</button>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {contextMenu && <ContextMenu x={contextMenu.x} y={contextMenu.y} items={buildMenu(contextMenu.sha)} onClose={() => setContextMenu(null)} />}

      {action && (
        <Modal title={{ cherryPick: '挑拣提交', revert: '回滚提交', reset: '重置到提交', merge: '合并提交', rebase: '变基到提交', branch: '在此创建分支', tag: '在此创建标签' }[action.type]}
          onClose={() => setAction(null)}
          footer={<>
            <button className="btn" onClick={() => setAction(null)}>取消</button>
            <button className="btn primary" onClick={runAction}>执行</button>
          </>}>
          <div className="mono dim">{action.sha}</div>
          {(action.type === 'branch' || action.type === 'tag') && (
            <Field label={action.type === 'branch' ? '分支名称' : '标签名称'}>
              <input className="txt" autoFocus value={actionValue} onChange={e => setActionValue(e.target.value)} placeholder={action.type === 'branch' ? 'feature/xxx' : 'v1.0.0'} />
            </Field>
          )}
          {action.type === 'reset' && (
            <div className="field">
              <label>模式</label>
              <select className="txt" value={resetMode} onChange={e => setResetMode(e.target.value)}>
                <option value="soft">Soft（保留暂存与工作区）</option>
                <option value="mixed">Mixed（保留工作区）</option>
                <option value="hard">Hard（丢弃所有改动）</option>
                <option value="keep">Keep</option>
              </select>
            </div>
          )}
          {action.type === 'rebase' && (
            <div className="dim">将以当前分支为基准，把该提交作为 --onto 目标进行变基。</div>
          )}
        </Modal>
      )}
      {relationOpen && (
        <Modal title="该提交包含于" onClose={() => setRelationOpen(false)} width={520} footer={<button className="btn" onClick={() => setRelationOpen(false)}>关闭</button>}>
          <div style={{ color: 'var(--fg2)', fontSize: 12, marginBottom: 8 }}>{shortSha(selected || '')} — {detail?.commit.subject || ''}</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, maxHeight: 300, overflow: 'auto' }}>
            {containsRefs.length === 0 && <span className="dim">没有分支或标签包含此提交</span>}
            {containsRefs.map((r, i) => (
              <span key={i} className={`badge ${r.type === 'tag' ? 'tag' : r.type === 'remote' ? 'remote' : 'head'}`} style={{ fontSize: 12, padding: '3px 8px' }}>
                <Icon name={r.type === 'tag' ? 'Tag' : 'Branch'} size={11} /> {r.name}
              </span>
            ))}
          </div>
        </Modal>
      )}
      {confirmNode}
    </div>
  )
}
