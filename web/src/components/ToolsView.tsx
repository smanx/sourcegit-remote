import { useEffect, useState } from 'react'
import { api } from '../api'
import type { Repo } from '../types'
import { Field, useToast } from './common'

interface Props { repo: Repo }

export default function ToolsView({ repo }: Props) {
  const toast = useToast()
  const [action, setAction] = useState('')
  const [value, setValue] = useState('')
  const [rev, setRev] = useState('')
  const [extra, setExtra] = useState('')
  const [result, setResult] = useState('')
  const [busy, setBusy] = useState(false)
  const [config, setConfig] = useState<Record<string, string>>({})
  const [configKey, setConfigKey] = useState('')
  const [configValue, setConfigValue] = useState('')
  const [assumeFiles, setAssumeFiles] = useState<string[]>([])
  const [bisectInfo, setBisectInfo] = useState<{ state: string; head: string } | null>(null)

  const load = () => {
    api.config(repo.id).then(setConfig).catch(() => {})
    api.assumeUnchangedFiles(repo.id).then(setAssumeFiles).catch(() => {})
    api.bisectState(repo.id).then(setBisectInfo).catch(() => {})
  }
  useEffect(load, [repo.id])

  const run = async (fn: () => Promise<any>) => {
    setBusy(true)
    try {
      const r = await fn()
      setResult(typeof r === 'string' ? r : JSON.stringify(r, null, 2))
      toast.push('操作完成', 'success')
      load()
    } catch (e: any) { toast.error(e); setResult(e.message || String(e)) } finally { setBusy(false) }
  }

  const tools = [
    { key: 'format-patch', label: '导出提交为 Patch', fields: ['rev', 'value'], hint: 'rev=提交SHA，value=输出目录', run: () => api.formatPatch(repo.id, rev, value) },
    { key: 'save-patch', label: '保存工作区改动为 Patch', fields: ['value'], hint: 'value=输出文件路径', run: () => api.savePatch(repo.id, value, false) },
    { key: 'archive', label: '归档仓库', fields: ['rev', 'value', 'extra'], hint: 'rev=版本，value=输出文件，extra=zip/tar.gz', run: () => api.archive(repo.id, rev, value, extra || 'zip') },
    { key: 'bisect', label: 'Bisect 二分查找', fields: ['action'], hint: 'action=start/bad/good/reset/skip/view', run: () => api.bisect(repo.id, action) },
    { key: 'am', label: '应用邮件补丁 (git am)', fields: ['value'], hint: 'value=patch 文件路径', run: () => api.am(repo.id, { value }) },
    { key: 'merge-tree', label: '合并冲突预检', fields: ['rev', 'value'], hint: 'rev=ours，value=theirs', run: () => api.mergeTree(repo.id, rev, value) },
    { key: 'replay', label: '重放提交 (git replay)', fields: ['value', 'rev'], hint: 'value=--onto 目标，rev=版本范围', run: () => api.replay(repo.id, value, rev) },
    { key: 'lfs', label: 'Git LFS', fields: ['action', 'value'], hint: 'action=fetch/pull/push/prune/track/locks，value=参数', run: () => api.lfs(repo.id, action, '', value) },
  ]

  const selected = tools.find(t => t.key === action)

  return (
    <div className="content">
      <div className="toolbar" style={{ height: 36, minHeight: 36 }}>
        <span className="repo-heading">高级工具 — {repo.name}</span>
      </div>
      <div className="list" style={{ padding: 20 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 800 }}>
          <div style={{ fontWeight: 600 }}>Git 命令工具</div>
          <Field label="选择工具">
            <select className="txt" value={action} onChange={e => { setAction(e.target.value); setResult('') }}>
              <option value="">—</option>
              {tools.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
            </select>
          </Field>
          {selected && <>
            {selected.fields.includes('rev') && <Field label="版本 / Ours"><input className="txt" value={rev} onChange={e => setRev(e.target.value)} /></Field>}
            {selected.fields.includes('value') && <Field label="目标 / 路径 / Theirs"><input className="txt" value={value} onChange={e => setValue(e.target.value)} /></Field>}
            {selected.fields.includes('action') && <Field label="操作"><input className="txt" value={action === 'bisect' || action === 'lfs' ? value : extra} onChange={e => {
              if (action === 'bisect' || action === 'lfs') setValue(e.target.value); else setExtra(e.target.value)
            }} /></Field>}
            {selected.fields.includes('extra') && <Field label="格式"><input className="txt" value={extra} onChange={e => setExtra(e.target.value)} placeholder="zip" /></Field>}
            <div className="dim" style={{ fontSize: 11 }}>{selected.hint}</div>
            <button className="btn primary" style={{ alignSelf: 'flex-start' }} disabled={busy} onClick={() => run(selected.run)}>执行</button>
          </>}
          {result && <pre className="mono" style={{ whiteSpace: 'pre-wrap', background: 'var(--bg2)', padding: 12, borderRadius: 4, maxHeight: 240, overflow: 'auto' }}>{result}</pre>}

          {bisectInfo && bisectInfo.state !== 'none' && (
            <div style={{ border: '1px solid var(--yellow)', borderRadius: 4, padding: 10, background: 'rgba(220,220,170,.08)' }}>
              <div style={{ fontWeight: 600 }}>Bisect 进行中</div>
              <div className="dim" style={{ fontSize: 12 }}>
                状态：{bisectInfo.state === 'waiting-first-bad' ? '等待标记第一个 bad' : bisectInfo.state === 'waiting-first-good' ? '等待标记第一个 good' : '等待标记当前提交'} · HEAD {bisectInfo.head?.slice(0, 8)}
              </div>
              <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                {['bad', 'good', 'skip'].map(a => <button key={a} className="btn sm" disabled={busy} onClick={() => run(() => api.bisect(repo.id, a))}>{a}</button>)}
                <button className="btn sm danger" disabled={busy} onClick={() => run(() => api.bisect(repo.id, 'reset'))}>reset</button>
              </div>
            </div>
          )}

          <div style={{ borderTop: '1px solid var(--border0)', paddingTop: 14, fontWeight: 600 }}>Git 配置（本地）</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <input className="txt" value={configKey} onChange={e => setConfigKey(e.target.value)} placeholder="key" style={{ flex: 1 }} />
            <input className="txt" value={configValue} onChange={e => setConfigValue(e.target.value)} placeholder="value（留空删除）" style={{ flex: 1 }} />
            <button className="btn" disabled={busy || !configKey.trim()} onClick={() => run(() => api.setConfig(repo.id, configKey, configValue))}>设置</button>
          </div>
          <div style={{ maxHeight: 180, overflow: 'auto' }}>
            {Object.entries(config).filter(([k]) => !k.startsWith('credential')).map(([k, v]) => (
              <div key={k} className="row"><span className="mono" style={{ width: 260 }}>{k}</span><span className="col dim mono">{v}</span></div>
            ))}
          </div>

          <div style={{ borderTop: '1px solid var(--border0)', paddingTop: 14, fontWeight: 600 }}>Git Flow</div>
          <div className="dim" style={{ fontSize: 11 }}>初始化后可用 feature / release / hotfix 的 start / finish。需安装 git-flow。</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input className="txt" value={rev} onChange={e => setRev(e.target.value)} placeholder="production 分支" style={{ width: 150 }} />
            <input className="txt" value={value} onChange={e => setValue(e.target.value)} placeholder="develop 分支" style={{ width: 150 }} />
            <button className="btn" disabled={busy || !rev.trim() || !value.trim()} onClick={() => run(() => api.gitflowInit(repo.id, { production: rev, develop: value, feature: 'feature/', release: 'release/', hotfix: 'hotfix/' }))}>初始化</button>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <select className="txt" value={extra} onChange={e => setExtra(e.target.value)}>
              <option value="">选择类型</option><option value="feature">feature</option><option value="release">release</option><option value="hotfix">hotfix</option>
            </select>
            <input className="txt" value={configKey} onChange={e => setConfigKey(e.target.value)} placeholder="名称" style={{ width: 150 }} />
            <button className="btn" disabled={busy || !extra || !configKey.trim()} onClick={() => run(() => api.gitflowAction(repo.id, { kind: extra, action: 'start', name: configKey }))}>Start</button>
            <button className="btn" disabled={busy || !extra || !configKey.trim()} onClick={() => run(() => api.gitflowAction(repo.id, { kind: extra, action: 'finish', name: configKey }))}>Finish</button>
          </div>

          <div style={{ borderTop: '1px solid var(--border0)', paddingTop: 14, fontWeight: 600 }}>Assume-Unchanged 文件（{assumeFiles.length}）</div>
          {assumeFiles.map(f => <div key={f} className="row"><span className="col mono">{f}</span>
            <button className="btn sm" onClick={() => run(() => api.assumeUnchanged(repo.id, f, false))}>取消标记</button>
          </div>)}
        </div>
      </div>
    </div>
  )
}
