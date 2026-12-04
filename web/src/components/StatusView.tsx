import { useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import Icon from '../icons'
import type { DiffFile, Repo, Status, StatusEntry } from '../types'
import { Empty, Field, Modal, useConfirm, useToast } from './common'
import DiffView from './DiffView'
import ConflictEditor from './ConflictEditor'
import ContextMenu, { openMenu, type MenuItem } from './ContextMenu'
import { TemplateEngine } from '../template'

interface Props {
  repo: Repo
  status: Status | null
  onChange: () => void
  onOpenDiff: (file: string, kind: string) => void
  onOpenBlame: (path: string) => void
  onFileHistory?: (path: string) => void
}

type ViewMode = 'list' | 'grid' | 'tree'

const CONVENTIONAL = ['feat', 'fix', 'docs', 'style', 'refactor', 'perf', 'test', 'build', 'ci', 'chore', 'revert']

function ChangeIcon({ code }: { code: string }) {
  const map: Record<string, { c: string; bg: string }> = {
    '?': { c: '?', bg: '#4a8c8c' }, M: { c: 'M', bg: '#b8860b' }, A: { c: '+', bg: '#2e7d32' },
    D: { c: '−', bg: '#c42b1c' }, R: { c: '➜', bg: '#8c4a8c' }, C: { c: '❏', bg: '#b8860b' },
    U: { c: '!', bg: '#d84315' }, T: { c: 'T', bg: '#b8860b' }, ' ': { c: ' ', bg: 'transparent' },
  }
  const v = map[code] || map[' ']
  return <span className="change-icon" style={{ background: v.bg }}>{v.c.trim() ? v.c : ''}</span>
}

function buildTree(entries: StatusEntry[]) {
  const root: any = { dirs: new Map<string, any>(), files: [] as StatusEntry[] }
  for (const e of entries) {
    const parts = e.path.split(/[\\/]/)
    let cur = root
    for (let i = 0; i < parts.length - 1; i++) {
      const seg = parts[i]
      if (!cur.dirs.has(seg)) cur.dirs.set(seg, { dirs: new Map(), files: [] })
      cur = cur.dirs.get(seg)
    }
    cur.files.push(e)
  }
  return root
}

export default function StatusView({ repo, status, onChange, onOpenDiff, onOpenBlame, onFileHistory }: Props) {
  const toast = useToast()
  const { confirm, node: confirmNode } = useConfirm()
  const [message, setMessage] = useState('')
  const [selectedUnstaged, setSelectedUnstaged] = useState<Set<string>>(new Set())
  const [selectedStaged, setSelectedStaged] = useState<Set<string>>(new Set())
  const [filter, setFilter] = useState('')
  const [amend, setAmend] = useState(false)
  const [signOff, setSignOff] = useState(false)
  const [noVerify, setNoVerify] = useState(false)
  const [resetAuthor, setResetAuthor] = useState(false)
  const [viewMode, setViewMode] = useState<ViewMode>('list')
  const [busy, setBusy] = useState(false)
  const [stashOpen, setStashOpen] = useState(false)
  const [stashMsg, setStashMsg] = useState('')
  const [stashUntracked, setStashUntracked] = useState(false)
  const [preview, setPreview] = useState<DiffFile[] | null>(null)
  const [templateOpen, setTemplateOpen] = useState(false)
  const [templates, setTemplates] = useState<{ name: string; content: string }[]>([])
  const [conflictPath, setConflictPath] = useState<string | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null)

  useEffect(() => { setSelectedUnstaged(new Set()); setSelectedStaged(new Set()); setMessage('') }, [repo.id])

  const { unstaged, staged } = useMemo(() => {
    const q = filter.trim().toLowerCase()
    const all = (status?.entries || []).filter(e => !q || e.path.toLowerCase().includes(q))
    return {
      unstaged: all.filter(e => e.index === '?' || e.index === ' ' || e.worktree !== ' '),
      staged: all.filter(e => e.index !== '?' && e.index !== ' '),
    }
  }, [status, filter])

  const run = async (fn: () => Promise<unknown>, okMsg?: string) => {
    setBusy(true)
    try {
      await fn()
      if (okMsg) toast.push(okMsg, 'success')
      setSelectedUnstaged(new Set()); setSelectedStaged(new Set())
      onChange()
    } catch (e) { toast.error(e) } finally { setBusy(false) }
  }

  // 载入提交模板（来自 git config commit.template 的简化内置模板）
  useEffect(() => {
    setTemplates([
      { name: '默认', content: '${subject}\n\n${body}' },
      { name: '分支名 + 文件', content: '${branch_name}: ${files}' },
      { name: '文件列表（前3）', content: '${files:3}' },
    ])
  }, [])

  const applyTemplate = (content: string) => {
    const rendered = new TemplateEngine().eval(content, status?.branch || 'HEAD', [
      ...staged.map(e => ({ path: e.path })),
      ...unstaged.map(e => ({ path: e.path })),
    ])
    setMessage(rendered)
    setTemplateOpen(false)
  }

  const doCommit = () => run(async () => {
    const r = await api.commit(repo.id, message, amend, false, { signOff, noVerify, resetAuthor })
    setMessage('')
    toast.push(`已提交 ${r.sha.slice(0, 8)}`, 'success')
  })

  // 工作区文件右键菜单（对应原版 WorkingCopy.CreateContextMenuForUnstaged/StagedChanges）
  const buildChangeMenu = (e: StatusEntry, isStaged: boolean): MenuItem[] => {
    const files = [e.path]
    const isConflict = e.index === 'U' || e.worktree === 'U' || (e.index === 'A' && e.worktree === 'A')
    const items: MenuItem[] = []

    if (isConflict) {
      items.push(
        { label: '使用 THEIRS (checkout --theirs)', icon: 'Incoming', run: () => run(() => api.checkoutSide(repo.id, files, false), '已使用 THEIRS') },
        { label: '使用 MINE (checkout --ours)', icon: 'Local', run: () => run(() => api.checkoutSide(repo.id, files, true), '已使用 MINE') },
        { separator: true },
        { label: '解决冲突（内部工具）', icon: 'Conflict', run: () => setConflictPath(e.path) },
        { separator: true },
      )
    }

    if (isStaged) {
      items.push(
        { label: '从暂存中移除', icon: 'File.Remove', shortcut: 'Enter', run: () => run(() => api.unstage(repo.id, files)) },
        { label: '贮藏...', icon: 'Stashes.Add', run: () => run(() => api.stash(repo.id, '', false, files), '已贮藏') },
        { label: '另存为补丁...', icon: 'Save', run: () => {
          const p = prompt('补丁文件路径', `${e.path.replace(/[\\/]/g, '_')}.patch`)
          if (p) run(() => api.savePatch(repo.id, p, true, files), '补丁已保存')
        } },
      )
    } else {
      items.push(
        { label: '暂存(add)', icon: 'File.Add', shortcut: 'Enter', run: () => run(() => api.stage(repo.id, files)) },
        { label: '放弃更改...', icon: 'Undo', shortcut: 'Delete', run: () => confirm('放弃改动', `确定丢弃 ${e.path} 的改动？`, '丢弃', true).then(ok => { if (ok) run(() => api.discard(repo.id, files)) }) },
        { label: '贮藏...', icon: 'Stashes.Add', run: () => run(() => api.stash(repo.id, '', false, files), '已贮藏') },
        { label: '另存为补丁...', icon: 'Save', run: () => {
          const p = prompt('补丁文件路径', `${e.path.replace(/[\\/]/g, '_')}.patch`)
          if (p) run(() => api.savePatch(repo.id, p, false, files), '补丁已保存')
        } },
      )
      if (e.index !== '?') {
        items.push(
          { separator: true },
          { label: '不跟踪此文件的更改', icon: 'File.Ignore', run: () => run(() => api.assumeUnchanged(repo.id, e.path, true), '已标记') },
        )
      }
    }

    const ext = e.path.includes('.') ? e.path.slice(e.path.lastIndexOf('.')) : ''
    const dir = e.path.includes('/') ? e.path.slice(0, e.path.lastIndexOf('/')) : ''
    items.push(
      { separator: true },
      { label: 'Git Ignore', icon: 'GitIgnore', submenu: [
        { label: '忽略此文件', run: () => run(() => api.addToGitignore(repo.id, [e.path]), '已加入 .gitignore') },
        { label: '忽略此文件（仅本地）', run: () => run(() => api.addToGitignore(repo.id, [e.path], true), '已加入本地排除') },
        ...(ext ? [
          { label: `忽略所有 *${ext} 文件`, run: () => run(() => api.addToGitignore(repo.id, [`*${ext}`]), '已加入 .gitignore') },
          ...(dir ? [{ label: `忽略 ${dir} 目录下所有 *${ext} 文件`, run: () => run(() => api.addToGitignore(repo.id, [`${dir}/*${ext}`]), '已加入 .gitignore') }] : []),
        ] : []),
        ...(dir ? [{ label: `忽略 ${dir} 目录下所有未跟踪文件`, run: () => run(() => api.addToGitignore(repo.id, [`${dir}/`]), '已加入 .gitignore') }] : []),
      ] },
      { label: 'Git LFS', icon: 'LFS', submenu: [
        { label: '跟踪此文件 (Track)', run: () => run(() => api.lfs(repo.id, 'track', undefined, e.path), '已跟踪') },
        ...(ext ? [{ label: `按扩展名跟踪 (*${ext})`, run: () => run(() => api.lfs(repo.id, 'track', undefined, `*${ext}`), '已跟踪') }] : []),
        { label: '锁定 (Lock)', run: () => run(() => api.lfs(repo.id, 'lock', undefined, e.path), '已锁定') },
        { label: '解锁 (Unlock)', run: () => run(() => api.lfs(repo.id, 'unlock', undefined, e.path), '已解锁') },
      ] },
      { separator: true },
      { label: '文件历史', icon: 'Histories', run: () => onFileHistory?.(e.path) },
      { label: 'Blame (HEAD-only)', icon: 'Blame', run: () => onOpenBlame(e.path) },
      { separator: true },
      { label: '复制路径', icon: 'Copy', shortcut: 'Ctrl+C', run: () => navigator.clipboard?.writeText(e.path) },
      { label: '复制完整路径', icon: 'Copy', run: () => navigator.clipboard?.writeText(`${repo.absPath}/${e.path}`) },
    )
    return items
  }

  const renderChangeRow = (e: StatusEntry, isStaged: boolean) => {
    const code = isStaged ? e.index : (e.worktree !== ' ' ? e.worktree : e.index)
    const sel = isStaged ? selectedStaged : selectedUnstaged
    const setSel = isStaged ? setSelectedStaged : setSelectedUnstaged
    return (
      <div key={e.path} className={`row ${sel.has(e.path) ? 'selected' : ''}`}
        onClick={ev => {
          const next = new Set(ev.ctrlKey || ev.metaKey ? sel : [])
          if (ev.ctrlKey || ev.metaKey) { if (next.has(e.path)) next.delete(e.path); else next.add(e.path) }
          else next.add(e.path)
          setSel(next)
          // 预览
          api.diff(repo.id, { kind: isStaged ? 'staged' : 'unstaged', paths: [e.path] })
            .then(r => setPreview(r.files)).catch(() => {})
        }}
        onDoubleClick={() => onOpenDiff(e.path, isStaged ? 'staged' : 'unstaged')}
        onContextMenu={ev => {
          if (!sel.has(e.path)) { setSel(new Set([e.path])) }
          openMenu(ev, setMenu, buildChangeMenu(e, isStaged))
        }}>
        <ChangeIcon code={code} />
        <span className="col mono" title={e.oldPath ? `${e.oldPath} → ${e.path}` : e.path}>{e.path}</span>
        <button className="btn sm" onClick={ev => {
          ev.stopPropagation()
          run(() => isStaged ? api.unstage(repo.id, [e.path]) : api.stage(repo.id, [e.path]))
        }}>{isStaged ? '↓' : '↑'}</button>
        <button className="btn sm danger" onClick={ev => {
          ev.stopPropagation()
          confirm('丢弃改动', `确定丢弃 ${e.path} 的改动？`, '丢弃', true).then(ok => {
            if (ok) run(() => api.discard(repo.id, [e.path]))
          })
        }}>×</button>
      </div>
    )
  }

  const renderList = (list: StatusEntry[], isStaged: boolean) => {
    if (viewMode === 'tree') {
      const tree = buildTree(list)
      const renderNode = (node: any, prefix: string, depth: number): React.ReactNode => (
        <>
          {[...node.dirs.entries()].map(([name, child]: any) => (
            <div key={prefix + name}>
              <div className="row" style={{ paddingLeft: 10 + depth * 16 }}>
                <Icon name="Folder" size={14} className="yellow" />
                <span className="col mono">{name}</span>
              </div>
              {renderNode(child, prefix + name + '/', depth + 1)}
            </div>
          ))}
          {node.files.map((e: StatusEntry) => (
            <div key={e.path} style={{ paddingLeft: depth * 16 }}>{renderChangeRow(e, isStaged)}</div>
          ))}
        </>
      )
      return <div className="list">{renderNode(tree, '', 0)}</div>
    }
    return (
      <div className="list">
        <div className="row row-head">
          <div style={{ width: 22 }} />
          <div className="col">{viewMode === 'grid' ? '文件' : '路径'}</div>
          <div style={{ width: 34 }} /><div style={{ width: 34 }} />
        </div>
        {list.map(e => renderChangeRow(e, isStaged))}
      </div>
    )
  }

  return (
    <div className="content">
      {!!status?.conflicts?.length && (
        <div className="inprogress-bar">
          <Icon name="Info" size={14} className="red" />
          <span className="red">{status.conflicts.length} 个文件存在冲突</span>
          <div className="spacer" />
          <button className="btn sm" onClick={() => setConflictPath(status.conflicts![0])}>解决冲突</button>
        </div>
      )}

      {status?.rebase && (
        <div className="inprogress-bar">
          <Icon name="Info" size={14} className="yellow" />
          <span className="yellow">{status.rebase.type === 'rebase' ? '变基' : status.rebase.type === 'merge' ? '合并' : status.rebase.type} 进行中</span>
          <span className="dim">{status.rebase.stoppedAt?.slice(0, 8)}</span>
          <div className="spacer" />
          <button className="btn sm" disabled={busy} onClick={() => {
            const kind = status.rebase!.type
            const act = async () => {
              if (kind === 'rebase') await api.rebaseAction(repo.id, 'continue')
              else if (kind === 'merge') await api.mergeContinue(repo.id)
              else await api.sequence(repo.id, kind, 'continue')
            }
            run(act)
          }}>继续</button>
          {status.rebase.type !== 'merge' && <button className="btn sm" disabled={busy} onClick={() => run(() => api.sequence(repo.id, status.rebase!.type, 'skip'))}>跳过</button>}
          <button className="btn sm danger" disabled={busy} onClick={() => {
            const kind = status.rebase!.type
            run(async () => {
              if (kind === 'rebase') await api.rebaseAction(repo.id, 'abort')
              else if (kind === 'merge') await api.mergeAbort(repo.id)
              else await api.sequence(repo.id, kind, 'abort')
            })
          }}>终止</button>
        </div>
      )}

      <div className="split" style={{ minHeight: 0 }}>
        <div className="pane" style={{ flex: '0 0 46%' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 8px', borderBottom: '1px solid var(--border0)' }}>
            <Icon name="Filter" size={13} className="dim" />
            <input className="txt" placeholder="Filter Changes" value={filter} onChange={e => setFilter(e.target.value)} style={{ flex: 1, height: 26 }} />
            {filter && <button className="btn sm" onClick={() => setFilter('')}>清除</button>}
            <button className="btn sm" title="丢弃所有改动" disabled={busy} onClick={() => confirm('丢弃所有改动', '确定丢弃所有未暂存改动？', '丢弃', true).then(ok => {
              if (ok) run(() => api.discard(repo.id, unstaged.map(e => e.path)))
            })}><Icon name="Undo" size={13} /></button>
            <div className="view-switcher">
              {(['list', 'grid', 'tree'] as ViewMode[]).map(m => (
                <button key={m} className={viewMode === m ? 'active' : ''} onClick={() => setViewMode(m)}>{m === 'list' ? '列表' : m === 'grid' ? '网格' : '树'}</button>
              ))}
            </div>
          </div>

          <div className="pane-head">
            <span className="orange">未暂存 ({unstaged.length})</span>
            <div className="spacer" />
            <button className="btn sm" disabled={busy || selectedUnstaged.size === 0}
              onClick={() => run(() => api.stage(repo.id, [...selectedUnstaged]))}>↑ 暂存所选</button>
            <button className="btn sm" disabled={busy || unstaged.length === 0}
              onClick={() => run(() => api.stage(repo.id, unstaged.map(e => e.path)))}>暂存全部</button>
          </div>
          <div style={{ height: '28%', minHeight: 90, display: 'flex', flexDirection: 'column' }}>
            {renderList(unstaged, false)}
          </div>

          <div className="pane-head">
            <span className="green">已暂存 ({staged.length})</span>
            <div className="spacer" />
            <button className="btn sm" disabled={busy || selectedStaged.size === 0}
              onClick={() => run(() => api.unstage(repo.id, [...selectedStaged]))}>↓ 取消暂存</button>
            <button className="btn sm" disabled={busy || staged.length === 0}
              onClick={() => run(() => api.unstage(repo.id, staged.map(e => e.path)))}>全部取消暂存</button>
          </div>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
            {renderList(staged, true)}
          </div>
        </div>

        <div className="pane" style={{ flex: 1 }}>
          <div className="pane-head"><span>差异</span><div className="spacer" /><span className="dim">双击文件查看</span></div>
          <div className="list">
            {preview && preview.length > 0
              ? <DiffView files={preview} repoId={repo.id} oldRev="HEAD" newRev="WORKTREE" onBlame={p => onOpenBlame(p)}
                  onApplyPatch={async (patch, reverse) => {
                    await run(() => api.applyPatch(repo.id, patch, reverse, false), reverse ? '已还原所选行' : '已应用所选行')
                  }} />
              : <Empty text="选择文件查看差异" />}
          </div>
        </div>
      </div>

      <div className="commit-area">
        <textarea className="txt" value={message} onChange={e => setMessage(e.target.value)}
          placeholder="提交信息（Ctrl+Enter 提交）"
          onKeyDown={e => { if (e.ctrlKey && e.key === 'Enter') doCommit() }}
          style={{ flex: 1, minHeight: 60, border: 'none', background: 'var(--contents)', padding: 8, outline: 'none' }} />
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 6, flexWrap: 'wrap' }}>
          <button className="btn sm" onClick={() => setTemplateOpen(true)}><Icon name="Menu" size={12} /> 模板</button>
          <button className="btn sm" onClick={() => setMessage(prev => `feat: ${prev}`)}><Icon name="CommitMessageGenerator" size={12} /> 约定式提交</button>
          <button className="btn sm" disabled={busy || (staged.length === 0 && !amend)} title="用 AI 分析暂存的改动生成提交信息" onClick={async () => {
            setBusy(true)
            try {
              const d = await api.diff(repo.id, { kind: 'staged' })
              const diffText = (d.files || []).map((f: any) => (f.hunks || []).map((h: any) => h.lines.map((l: any) => (l.kind === 'add' ? '+' : l.kind === 'del' ? '-' : ' ') + l.content).join('\n')).join('\n')).join('\n').slice(0, 30000)
              const changes = staged.map(e => `${e.index} ${e.path}`).join('\n')
              const r = await api.aiCommitMessage(diffText, repo.id, changes)
              setMessage(r.message)
              toast.push('已生成提交信息', 'success')
            } catch (e) { toast.error(e) } finally { setBusy(false) }
          }}><Icon name="AIAssist" size={12} /> AI 生成</button>
          <div className="spacer" />
          <label className="checkbox"><input type="checkbox" checked={signOff} onChange={e => setSignOff(e.target.checked)} />SignOff</label>
          <label className="checkbox"><input type="checkbox" checked={noVerify} onChange={e => setNoVerify(e.target.checked)} />NoVerify</label>
          <label className="checkbox"><input type="checkbox" checked={amend} onChange={e => setAmend(e.target.checked)} />Amend</label>
          {amend && <label className="checkbox"><input type="checkbox" checked={resetAuthor} onChange={e => setResetAuthor(e.target.checked)} />ResetAuthor</label>}
          <button className="btn sm" disabled={busy} onClick={() => setStashOpen(true)}>储藏…</button>
          <button className="btn primary" disabled={busy || (!amend && !message.trim())} onClick={doCommit}>提交 (Ctrl+Enter)</button>
        </div>
      </div>

      {stashOpen && (
        <Modal title="储藏改动" onClose={() => setStashOpen(false)} footer={<>
          <button className="btn" onClick={() => setStashOpen(false)}>取消</button>
          <button className="btn primary" disabled={busy} onClick={() => run(async () => {
            await api.stash(repo.id, stashMsg, stashUntracked); setStashOpen(false); setStashMsg('')
          }, '已储藏')}>储藏</button>
        </>}>
          <Field label="信息"><input className="txt" value={stashMsg} onChange={e => setStashMsg(e.target.value)} placeholder="可选" /></Field>
          <label className="checkbox"><input type="checkbox" checked={stashUntracked} onChange={e => setStashUntracked(e.target.checked)} />包含未跟踪文件</label>
        </Modal>
      )}

      {templateOpen && (
        <Modal title="提交信息模板" onClose={() => setTemplateOpen(false)} footer={<button className="btn" onClick={() => setTemplateOpen(false)}>关闭</button>}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {templates.map(t => (
              <button key={t.name} className="btn" style={{ justifyContent: 'flex-start' }} onClick={() => applyTemplate(t.content)}>{t.name}</button>
            ))}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
              {CONVENTIONAL.map(t => (
                <button key={t} className="btn sm" onClick={() => { setMessage(prev => prev ? `${t}: ${prev}` : `${t}: `); setTemplateOpen(false) }}>{t}</button>
              ))}
            </div>
          </div>
        </Modal>
      )}
      {conflictPath && (
        <ConflictEditor repo={repo} path={conflictPath} onClose={() => setConflictPath(null)} onSaved={onChange} />
      )}
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
      {confirmNode}
    </div>
  )
}
