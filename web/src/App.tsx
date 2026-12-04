import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, connectWS } from './api'
import { loadLocale, I18nContext } from './i18n'
import type { Branch, ProgressEvent, Remote, Repo, Status, Tag } from './types'
import Icon from './icons'
import { Empty, Field, Modal, useConfirm, useToast } from './components/common'
import Login from './components/Login'
import TabBar from './components/TabBar'
import TopToolbar from './components/TopToolbar'
import IconRail, { type RepoView } from './components/IconRail'
import FilterPanel from './components/FilterPanel'
import StatusView from './components/StatusView'
import HistoryView from './components/HistoryView'
import BranchesView from './components/BranchesView'
import BlameView from './components/BlameView'
import SettingsView from './components/SettingsView'
import RepoConfig from './components/RepoConfig'
import CompareView from './components/CompareView'
import StatisticsView from './components/StatisticsView'
import FileHistoryView from './components/FileHistoryView'
import ToolsView from './components/ToolsView'
import PathBrowser from './components/PathBrowser'
import TreeView from './components/TreeView'
import InteractiveRebase from './components/InteractiveRebase'
import DirHistoryView from './components/DirHistoryView'

type Theme = 'dark' | 'light'

export default function App() {
  const toast = useToast()
  const { confirm, node: confirmNode } = useConfirm()
  const [authed, setAuthed] = useState<boolean | null>(null)
  const [repos, setRepos] = useState<Repo[]>([])
  const [openTabs, setOpenTabs] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem('sg-tabs') || '[]') } catch { return [] }
  })
  const [activeId, setActiveId] = useState<string | null>(() => localStorage.getItem('sg-repo'))
  const [status, setStatus] = useState<Status | null>(null)
  const [view, setView] = useState<RepoView>('dashboard')
  const [version, setVersion] = useState<{ version: string; git: string; platform?: string; sep?: string } | null>(null)
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem('sg-theme') as Theme) || 'dark')
  const [blame, setBlame] = useState<{ path: string; rev?: string } | null>(null)
  const [filter, setFilter] = useState('')
  const [branches, setBranches] = useState<Branch[]>([])
  const [tags, setTags] = useState<Tag[]>([])
  const [remotes, setRemotes] = useState<Remote[]>([])
  const [submodules, setSubmodules] = useState<{ name: string; path: string }[]>([])
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [paletteQuery, setPaletteQuery] = useState('')
  const [locale, setLocale] = useState(() => localStorage.getItem('sg-lang') || 'zh_CN')
  const [dict, setDict] = useState<Record<string, string>>({})
  const [branchesTab, setBranchesTab] = useState('stashes')
  const [fileHistoryPath, setFileHistoryPath] = useState('')
  const [dirHistoryPath, setDirHistoryPath] = useState('')
  const loadStatusRef = useRef<(() => void) | null>(null)

  const [addModal, setAddModal] = useState(false)
  const [initModal, setInitModal] = useState(false)
  const [cloneModal, setCloneModal] = useState(false)
  const [newBranchModal, setNewBranchModal] = useState(false)
  const [addPath, setAddPath] = useState('')
  const [initPath, setInitPath] = useState('')
  const [initBare, setInitBare] = useState(false)
  const [cloneUrl, setCloneUrl] = useState('')
  const [cloneTarget, setCloneTarget] = useState('')
  const [newBranch, setNewBranch] = useState('')
  const [pathBrowser, setPathBrowser] = useState<{ mode: 'add' | 'clone' | 'init' } | null>(null)
  const [interactiveRebaseOpen, setInteractiveRebaseOpen] = useState(false)
  const [logsOpen, setLogsOpen] = useState(false)
  const [logs, setLogs] = useState<{ time: string; action: string; target: string; detail: string; user: string }[]>([])
  const [busy, setBusy] = useState(false)

  // 后端平台决定占位符（Docker/Linux 显示 /repos/...，Windows 显示 C:\...）
  const isWindows = version?.platform === 'windows'
  const pathPlaceholder = isWindows ? 'C:\\projects\\myrepo' : '/repos/myrepo'
  const clonePlaceholder = isWindows ? 'C:\\projects\\repo' : '/repos/repo'

  useEffect(() => { document.documentElement.dataset.theme = theme }, [theme])

  // 主题覆盖 JSON：把 {"--accent":"#f00",...} 注入为 CSS 变量（对应原项目 ThemeOverrides）
  useEffect(() => {
    api.preferences().then(p => {
      if (!p.themeOverrides) return
      try {
        const obj = JSON.parse(p.themeOverrides) as Record<string, string>
        let el = document.getElementById('sg-theme-overrides') as HTMLStyleElement | null
        if (!el) { el = document.createElement('style'); el.id = 'sg-theme-overrides'; document.head.appendChild(el) }
        el.textContent = `:root { ${Object.entries(obj).filter(([k, v]) => k.startsWith('--') && v).map(([k, v]) => `${k}: ${v};`).join(' ')} }`
      } catch { /* 忽略非法 JSON */ }
    }).catch(() => {})
  }, [])
  useEffect(() => { localStorage.setItem('sg-tabs', JSON.stringify(openTabs)) }, [openTabs])
  useEffect(() => { if (activeId) localStorage.setItem('sg-repo', activeId) }, [activeId])

  useEffect(() => {
    api.me().then(() => setAuthed(true)).catch(() => setAuthed(false))
    api.version().then(setVersion).catch(() => {})
  }, [])

  useEffect(() => connectWS((e: ProgressEvent) => {
    ;(window as any).__wslog = (window as any).__wslog || []
    ;(window as any).__wslog.push(e)
    if (e.type === 'result' && e.done) toast.push(e.failed ? `操作失败：${e.message}` : `已完成：${e.message}`, e.failed ? 'error' : 'success')
    else if (e.type === 'repo.changed') loadStatusRef.current?.()
    else if (e.type === 'progress' && e.message) console.log('[git]', e.message)
  }), [toast])

  const loadRepos = useCallback(async () => {
    try {
      const list = await api.repos()
      setRepos(list)
      setOpenTabs(prev => {
        const ids = prev.filter(id => list.some(r => r.id === id))
        const all = list.map(r => r.id)
        return ids.length ? ids : all
      })
      if (activeId && !list.some(r => r.id === activeId)) setActiveId(list[0]?.id || null)
      if (!activeId && list.length) setActiveId(list[0].id)
    } catch (e) { toast.error(e) }
  }, [activeId, toast])

  const loadStatus = useCallback(async () => {
    if (!activeId) { setStatus(null); return }
    try {
      const [s, b, t, r, sm] = await Promise.all([
        api.status(activeId), api.branches(activeId), api.tags(activeId),
        api.remotes(activeId), api.submodules(activeId),
      ])
      setStatus(s); setBranches(b); setTags(t); setRemotes(r); setSubmodules(sm as any)
    } catch (e) { toast.error(e) }
  }, [activeId, toast])

  // 加载当前语言的字典（zh_CN 作为默认无需加载）
  useEffect(() => {
    if (locale === 'zh_CN') { setDict({}); return }
    loadLocale(locale).then(setDict).catch(() => setDict({}))
  }, [locale])

  useEffect(() => { if (authed) loadRepos() }, [authed, loadRepos])
  useEffect(() => { loadStatusRef.current = loadStatus }, [loadStatus])
  useEffect(() => { loadStatus() }, [loadStatus])

  const repo = repos.find(r => r.id === activeId) || null
  const openRepos = useMemo(() => openTabs.map(id => repos.find(r => r.id === id)).filter(Boolean) as Repo[], [openTabs, repos])

  const action = async (fn: () => Promise<unknown>, ok: string) => {
    if (!repo) return
    setBusy(true)
    try { await fn(); toast.push(ok, 'success'); loadStatus(); loadRepos() }
    catch (e) { toast.error(e) } finally { setBusy(false) }
  }

  const openBlame = (path: string, rev = 'HEAD') => { setBlame({ path, rev }); setView('blame') }
  const openFileHistory = (path: string) => { setFileHistoryPath(path); setView('filehistory') }

  const closeTab = (id: string) => {
    setOpenTabs(prev => {
      const next = prev.filter(x => x !== id)
      if (id === activeId) setActiveId(next[0] || null)
      return next
    })
  }

  // 快捷键
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      if (e.ctrlKey || e.metaKey) {
        if (e.key === '1') { e.preventDefault(); setView('dashboard') }
        if (e.key === '2') { e.preventDefault(); setView('workingcopy') }
        if (e.key === '3') { e.preventDefault(); setView('stashes') }
        if (e.key === 'p' || e.key === 'k') { e.preventDefault(); setPaletteOpen(v => !v) }
        if (e.key === 'b' && repo) { e.preventDefault(); setNewBranchModal(true) }
        if (e.key === ',') { e.preventDefault(); setView('settings') }
        if (e.key === 't') { e.preventDefault(); setAddModal(true) }
        if (e.key === 'r') { e.preventDefault(); setCloneModal(true) }
        if (e.key === 'l') { e.preventDefault(); setAddModal(true) }
        if (e.key === 'ArrowDown' && e.shiftKey && repo) { e.preventDefault(); action(() => api.pull(repo.id, {}), '已拉取') }
        else if (e.key === 'ArrowDown' && repo) { e.preventDefault(); action(() => api.fetch(repo.id, {}), '已获取') }
        if (e.key === 'ArrowUp' && e.shiftKey && repo) { e.preventDefault(); action(() => api.push(repo.id, {}), '已推送') }
      }
      if (e.key === 'F5') { e.preventDefault(); loadStatus() }
      if (e.key === 'Escape') setPaletteOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [repo])

  const paletteCommands = [
    { label: '提交历史', icon: 'Dashboard', run: () => setView('dashboard') },
    { label: '工作区', icon: 'Changes', run: () => setView('workingcopy') },
    { label: '储藏', icon: 'Stashes', run: () => setView('stashes') },
    { label: '获取 Fetch', icon: 'Fetch', run: () => action(() => api.fetch(repo!.id, {}), '已获取') },
    { label: '拉取 Pull', icon: 'Pull', run: () => action(() => api.pull(repo!.id, {}), '已拉取') },
    { label: '推送 Push', icon: 'Push', run: () => action(() => api.push(repo!.id, {}), '已推送') },
    { label: '新建分支', icon: 'Branch.Add', run: () => setNewBranchModal(true) },
    { label: '注册仓库', icon: 'Plus', run: () => setAddModal(true) },
    { label: '初始化新仓库', icon: 'Plus', run: () => setInitModal(true) },
    { label: '克隆仓库', icon: 'Remote', run: () => setCloneModal(true) },
    { label: '命令日志', icon: 'Logs', run: () => { api.audit().then(setLogs).catch(toast.error); setLogsOpen(true) } },
    { label: '全局设置', icon: 'Settings', run: () => setView('settings') },
    { label: '仓库配置', icon: 'Settings', run: () => setView('configure') },
    { label: '版本比较', icon: 'Merge', run: () => setView('compare') },
    { label: '统计', icon: 'Statistics', run: () => setView('statistics') },
    { label: '交互式变基', icon: 'Rebase', run: () => setInteractiveRebaseOpen(true) },
  ].filter(c => !paletteQuery || c.label.toLowerCase().includes(paletteQuery.toLowerCase()))

  const i18nValue = {
    locale, dict,
    tr: (key: string, defaultText: string) => dict[key] ?? defaultText,
  }

  if (authed === null) return <I18nContext.Provider value={i18nValue}><div className="loading">加载中…</div></I18nContext.Provider>
  if (authed === false) return <I18nContext.Provider value={i18nValue}><><Login onDone={() => setAuthed(true)} /><div className="toast-area" /></></I18nContext.Provider>

  return (
    <I18nContext.Provider value={i18nValue}>
    <div className="launcher">
      <TabBar
        repos={openRepos}
        activeId={activeId}
        onSelect={id => { setActiveId(id); setView('dashboard'); setBlame(null) }}
        onClose={closeTab}
        onAdd={() => setAddModal(true)}
        onPalette={() => setPaletteOpen(true)}
        onSettings={() => setView('settings')}
        onCloseOther={id => setOpenTabs(prev => prev.filter(x => x === id))}
        onCloseRight={id => setOpenTabs(prev => {
          const idx = prev.indexOf(id)
          return idx < 0 ? prev : prev.slice(0, idx + 1)
        })}
      />

      <div className="launcher-body">
        {view === 'configure' ? (
          repo ? <RepoConfig repo={repo} onRemoved={() => {
            setOpenTabs(prev => prev.filter(x => x !== repo.id))
            setActiveId(null)
            loadRepos()
          }} /> : <div className="content"><Empty text="请先打开仓库" /></div>
        ) : view === 'settings' ? (
          <SettingsView version={version} theme={theme}
            onThemeChange={t => { setTheme(t); localStorage.setItem('sg-theme', t) }}
            onLanguageChange={lang => { localStorage.setItem('sg-lang', lang); setLocale(lang) }}
            onLogout={() => { api.logout().catch(() => {}); setAuthed(false) }} />
        ) : !repo ? (
          <div className="content"><Empty text="没有打开的仓库，点击 + 注册或克隆" /></div>
        ) : (
          <div className="repo-view">
            <TopToolbar
              repo={repo} status={status} busy={busy}
              onFetch={() => action(() => api.fetch(repo.id, {}), '已获取')}
              onPull={() => action(() => api.pull(repo.id, {}), '已拉取')}
              onPush={() => action(() => api.push(repo.id, {}), '已推送')}
              onStash={() => action(() => api.stash(repo.id, 'Web stash'), '已储藏')}
              onNewBranch={() => setNewBranchModal(true)}
              onClean={() => action(() => api.clean(repo.id, true, false), '已清理')}
              onLogs={() => { api.audit().then(setLogs).catch(toast.error); setLogsOpen(true) }}
              onStatistics={() => setView('statistics')}
              onLocateHead={() => setView('dashboard')}
              onOpenExternal={() => navigator.clipboard?.writeText(repo.absPath).then(() => toast.push('路径已复制', 'success'))}
            />
            <div className="repo-main">
              <IconRail
                view={view}
                onChange={v => setView(v)}
                changes={status?.entries.length || 0}
                stashes={status?.stashCount || 0}
                inProgress={!!status?.rebase}
                bare={repo.isBare}
              />
              {view === 'dashboard' && (
                <FilterPanel
                  repo={repo}
                  branches={branches} tags={tags} remotes={remotes} submodules={submodules}
                  filter={filter} onFilter={setFilter}
                  onCheckout={name => action(() => api.checkout(repo.id, name), `已切换到 ${name}`)}
                  onOpenBranches={tab => { setBranchesTab(tab); setView('stashes') }}
                  onCompare={() => setView('compare')}
                  onRefresh={loadStatus}
                />
              )}
              <div className="repo-content">
                {view === 'dashboard' && <HistoryView repo={repo} onOpenBlame={openBlame} onOpenFileHistory={openFileHistory} onRefresh={loadStatus} />}
                {view === 'workingcopy' && <StatusView repo={repo} status={status} onChange={loadStatus} onOpenDiff={() => {}} onOpenBlame={p => openBlame(p)} onFileHistory={p => { setFileHistoryPath(p); setView('filehistory') }} />}
                {view === 'stashes' && <BranchesView key={branchesTab} repo={repo} initialTab={branchesTab} onRefresh={loadStatus} />}
                {view === 'compare' && <CompareView repo={repo} />}
                {view === 'statistics' && <StatisticsView repo={repo} />}
                {view === 'tree' && <TreeView repo={repo} rev={status?.branch} onBlame={(p, r) => openBlame(p, r)} onDirHistory={d => { setDirHistoryPath(d); setView('dirhistory') }} onFileHistory={p => { setFileHistoryPath(p); setView('filehistory') }} />}
                {view === 'dirhistory' && <DirHistoryView repo={repo} dir={dirHistoryPath} />}
                {view === 'tools' && <ToolsView repo={repo} />}
                {view === 'filehistory' && <FileHistoryView repo={repo} path={fileHistoryPath} />}
                {view === 'blame' && blame && (
                  <div className="content" style={{ display: 'flex', flexDirection: 'column' }}>
                    <div className="toolbar" style={{ height: 30, minHeight: 30 }}>
                      <button className="btn sm" onClick={() => setView('dashboard')}>← 返回</button>
                      <span className="mono">{blame.path}</span>
                    </div>
                    <div style={{ flex: 1, minHeight: 0 }}>
                      <BlameView repo={repo} path={blame.path} rev={blame.rev} />
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        <div className="status-bar">
          <span>SourceGit Remote v0.1</span>
          <span>Git {version?.git || '—'}</span>
          <span>{repo?.branch || ''}</span>
          <div className="spacer" />
          <span>{status?.stashCount ? `${status.stashCount} 个储藏` : ''}</span>
          <span>{repos.length} 个仓库</span>
        </div>
      </div>

      {paletteOpen && (
        <div className="palette-mask" onClick={() => setPaletteOpen(false)}>
          <div className="palette" onClick={e => e.stopPropagation()}>
            <input autoFocus value={paletteQuery} onChange={e => setPaletteQuery(e.target.value)} placeholder="输入命令…" />
            <div className="palette-list">
              {paletteCommands.map((c, i) => (
                <div key={i} className="palette-item" onClick={() => { c.run(); setPaletteOpen(false); setPaletteQuery('') }}>
                  <Icon name={c.icon} size={14} />
                  <span>{c.label}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {addModal && (
        <Modal title="注册本地仓库" onClose={() => setAddModal(false)} footer={<>
          <button className="btn" onClick={() => setAddModal(false)}>取消</button>
          <button className="btn primary" disabled={busy || !addPath.trim()} onClick={async () => {
            setBusy(true)
            try {
              const r = await api.addRepo(addPath.trim())
              setAddModal(false); setAddPath(''); await loadRepos()
              setOpenTabs(prev => [...prev, r.id]); setActiveId(r.id); toast.push('已注册', 'success')
            } catch (e) { toast.error(e) } finally { setBusy(false) }
          }}>注册</button>
        </>}>
          <Field label="仓库路径">
            <div style={{ display: 'flex', gap: 6 }}>
              <input className="txt" autoFocus value={addPath} onChange={e => setAddPath(e.target.value)} placeholder={pathPlaceholder} style={{ flex: 1 }} />
              <button className="btn" onClick={() => setPathBrowser({ mode: 'add' })}>浏览…</button>
            </div>
          </Field>
        </Modal>
      )}

      {initModal && (
        <Modal title="初始化新仓库" onClose={() => setInitModal(false)} footer={<>
          <button className="btn" onClick={() => setInitModal(false)}>取消</button>
          <button className="btn primary" disabled={busy || !initPath.trim()} onClick={async () => {
            setBusy(true)
            try {
              await api.initRepo(initPath.trim(), initBare)
              const r = await api.addRepo(initPath.trim())
              setInitModal(false); setInitPath(''); setInitBare(false); await loadRepos()
              setOpenTabs(prev => [...prev, r.id]); setActiveId(r.id); toast.push('仓库已初始化并注册', 'success')
            } catch (e) { toast.error(e) } finally { setBusy(false) }
          }}>初始化</button>
        </>}>
          <Field label="目录路径" hint="在该目录执行 git init；目录可不存在，将自动创建">
            <div style={{ display: 'flex', gap: 6 }}>
              <input className="txt" autoFocus value={initPath} onChange={e => setInitPath(e.target.value)} placeholder={pathPlaceholder} style={{ flex: 1 }} />
              <button className="btn" onClick={() => setPathBrowser({ mode: 'init' })}>浏览…</button>
            </div>
          </Field>
          <label className="checkbox"><input type="checkbox" checked={initBare} onChange={e => setInitBare(e.target.checked)} />裸仓库 (--bare)</label>
        </Modal>
      )}

      {cloneModal && (
        <Modal title="克隆仓库" onClose={() => setCloneModal(false)} footer={<>
          <button className="btn" onClick={() => setCloneModal(false)}>取消</button>
          <button className="btn primary" disabled={busy || !cloneUrl.trim() || !cloneTarget.trim()} onClick={async () => {
            setBusy(true)
            try {
              const r = await api.cloneRepo({ url: cloneUrl.trim(), target: cloneTarget.trim() })
              setCloneModal(false); setCloneUrl(''); setCloneTarget(''); await loadRepos()
              setOpenTabs(prev => [...prev, r.id]); setActiveId(r.id); toast.push('已克隆', 'success')
            } catch (e) { toast.error(e) } finally { setBusy(false) }
          }}>克隆</button>
        </>}>
          <Field label="远程 URL"><input className="txt" autoFocus value={cloneUrl} onChange={e => setCloneUrl(e.target.value)} placeholder="https://github.com/owner/repo.git" /></Field>
          <Field label="目标路径" hint="新目录，必须不存在">
            <div style={{ display: 'flex', gap: 6 }}>
              <input className="txt" value={cloneTarget} onChange={e => setCloneTarget(e.target.value)} placeholder={clonePlaceholder} style={{ flex: 1 }} />
              <button className="btn" onClick={() => setPathBrowser({ mode: 'clone' })}>浏览…</button>
            </div>
          </Field>
        </Modal>
      )}

      {newBranchModal && repo && (
        <Modal title="新建分支" onClose={() => setNewBranchModal(false)} footer={<>
          <button className="btn" onClick={() => setNewBranchModal(false)}>取消</button>
          <button className="btn primary" disabled={busy || !newBranch.trim()} onClick={async () => {
            await action(() => api.createBranch(repo.id, newBranch.trim(), undefined, true), `已创建 ${newBranch}`)
            setNewBranchModal(false); setNewBranch('')
          }}>创建并切换</button>
        </>}>
          <Field label="分支名称"><input className="txt" autoFocus value={newBranch} onChange={e => setNewBranch(e.target.value)} placeholder="feature/xxx" /></Field>
        </Modal>
      )}

      {pathBrowser && (
        <Modal title="选择目录" onClose={() => setPathBrowser(null)} width={720} footer={null}>
          <PathBrowser
            initialPath={pathBrowser.mode === 'add' ? addPath : pathBrowser.mode === 'init' ? initPath : cloneTarget}
            onSelect={p => {
              if (pathBrowser.mode === 'add') setAddPath(p)
              else if (pathBrowser.mode === 'init') setInitPath(p)
              else setCloneTarget(p)
              setPathBrowser(null)
            }}
            onClose={() => setPathBrowser(null)}
          />
        </Modal>
      )}

      {interactiveRebaseOpen && repo && (
        <InteractiveRebase repo={repo} branches={branches}
          onClose={() => setInteractiveRebaseOpen(false)}
          onDone={() => { loadStatus(); toast.push('变基完成', 'success') }} />
      )}

      {logsOpen && (
        <Modal title="命令日志" width={720} onClose={() => setLogsOpen(false)} footer={
          <button className="btn" onClick={() => setLogsOpen(false)}>关闭</button>
        }>
          <div className="row row-head"><div style={{ width: 150 }}>时间</div><div style={{ width: 160 }}>操作</div><div className="col">目标</div><div className="col">详情</div></div>
          <div style={{ maxHeight: 420, overflow: 'auto' }}>
            {logs.length === 0 && <Empty text="暂无命令记录" />}
            {[...logs].reverse().map((a, i) => <div key={i} className="row" style={{ fontSize: 11 }}>
              <div className="dim" style={{ width: 150 }}>{new Date(a.time).toLocaleString()}</div>
              <div className="mono" style={{ width: 160 }} title={a.action}>{a.action}</div>
              <div className="col mono dim" title={a.target}>{a.target}</div>
              <div className="col dim" title={a.detail}>{a.detail}</div>
            </div>)}
          </div>
        </Modal>
      )}

      {confirmNode}
    </div>
    </I18nContext.Provider>
  )
}
