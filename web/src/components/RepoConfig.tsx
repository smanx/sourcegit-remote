import { useEffect, useState } from 'react'
import { api } from '../api'
import type { Repo, Remote } from '../types'
import { Field, useToast } from './common'

interface Props { repo: Repo }

export default function RepoConfig({ repo }: Props) {
  const toast = useToast()
  const [defaultRemote, setDefaultRemote] = useState('origin')
  const [mergeMode, setMergeMode] = useState('merge')
  const [remotes, setRemotes] = useState<Remote[]>([])
  const [userName, setUserName] = useState('')
  const [userEmail, setUserEmail] = useState('')
  const [commitTemplates, setCommitTemplates] = useState<{ name: string; content: string }[]>([])
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api.getSettings(repo.id).then(s => { setDefaultRemote(s.defaultRemote); setMergeMode(s.preferredMergeMode) }).catch(() => {})
    api.remotes(repo.id).then(setRemotes).catch(() => {})
  }, [repo.id])

  const save = async () => {
    setBusy(true)
    try {
      await api.putSettings(repo.id, { defaultRemote, preferredMergeMode: mergeMode })
      toast.push('仓库设置已保存', 'success')
    } catch (e) { toast.error(e) } finally { setBusy(false) }
  }

  return (
    <div className="content">
      <div className="toolbar" style={{ height: 36, minHeight: 36 }}>
        <span className="repo-heading">仓库配置 — {repo.name}</span>
        <div className="spacer" />
        <button className="btn primary" disabled={busy} onClick={save}>保存</button>
      </div>
      <div className="list" style={{ padding: 20 }}>
        <div style={{ maxWidth: 700, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ fontSize: 15, fontWeight: 600 }}>Git</div>
          <Field label="用户名"><input className="txt" value={userName} onChange={e => setUserName(e.target.value)} placeholder="从 git config 读取" /></Field>
          <Field label="邮箱"><input className="txt" value={userEmail} onChange={e => setUserEmail(e.target.value)} placeholder="从 git config 读取" /></Field>
          <Field label="默认远程">
            <select className="txt" value={defaultRemote} onChange={e => setDefaultRemote(e.target.value)}>
              {remotes.map(r => <option key={r.name} value={r.name}>{r.name}</option>)}
              {remotes.length === 0 && <option value="origin">origin</option>}
            </select>
          </Field>
          <Field label="首选合并方式">
            <select className="txt" value={mergeMode} onChange={e => setMergeMode(e.target.value)}>
              <option value="merge">默认</option>
              <option value="ff-only">仅快进 (--ff-only)</option>
              <option value="no-ff">始终创建合并提交 (--no-ff)</option>
              <option value="squash">压缩 (--squash)</option>
            </select>
          </Field>

          <div style={{ borderTop: '1px solid var(--border0)', paddingTop: 12, fontSize: 15, fontWeight: 600 }}>提交信息模板</div>
          <div className="dim" style={{ fontSize: 12 }}>模板保存在仓库设置中，提交时可在模板菜单选择。支持变量 ${'{branch_name}'}、${'{files}'}、${'{files:3}'}。</div>
          {commitTemplates.map((t, i) => (
            <div key={i} style={{ display: 'flex', gap: 8 }}>
              <input className="txt" value={t.name} onChange={e => setCommitTemplates(prev => prev.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} style={{ width: 140 }} />
              <input className="txt" value={t.content} onChange={e => setCommitTemplates(prev => prev.map((x, j) => j === i ? { ...x, content: e.target.value } : x))} />
            </div>
          ))}
          <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => setCommitTemplates(prev => [...prev, { name: '', content: '' }])}>+ 添加模板</button>

          <div style={{ borderTop: '1px solid var(--border0)', paddingTop: 12, color: 'var(--fg2)', fontSize: 12, lineHeight: 1.7 }}>
            仓库路径：<span className="mono">{repo.absPath}</span><br />
            配置与 UI 状态保存在服务端数据目录（settings.json），不会修改仓库自身的 .git 配置。
          </div>
        </div>
      </div>
    </div>
  )
}
