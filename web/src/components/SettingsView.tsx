import { useEffect, useState } from 'react'
import { api } from '../api'
import Icon from '../icons'
import { LOCALE_NAMES, LOCALE_CODES, type LocaleCode } from '../i18n'
import type { Credential, Preferences } from '../types'
import { Empty, Field, Modal, formatTime, useConfirm, useToast } from './common'

interface Props {
  version: { version: string; git: string } | null
  theme: 'dark' | 'light'
  onThemeChange: (t: 'dark' | 'light') => void
  onLanguageChange?: (lang: string) => void
  onLogout?: () => void
}

type Tab = 'general' | 'appearance' | 'git' | 'gpg' | 'integration' | 'custom' | 'ai' | 'credentials' | 'audit' | 'hotkeys'

const HOTKEYS = [
  { keys: 'Ctrl+,', desc: '打开设置' }, { keys: 'Ctrl+T', desc: '新标签页' }, { keys: 'Ctrl+W', desc: '关闭标签' },
  { keys: 'Ctrl+Tab', desc: '下一标签' }, { keys: 'Ctrl+R', desc: '克隆仓库' }, { keys: 'Ctrl+L', desc: '打开本地仓库' },
  { keys: 'Ctrl+P / Ctrl+K', desc: '命令面板' }, { keys: 'Ctrl+1/2/3', desc: '历史/工作区/储藏' },
  { keys: 'Ctrl+Enter', desc: '提交' }, { keys: 'Ctrl+B', desc: '新建分支' },
  { keys: 'Ctrl+↓ / ⇧+↓ / ⇧+↑', desc: 'Fetch / Pull / Push' }, { keys: 'F5', desc: '刷新仓库' },
]

export default function SettingsView({ version, theme, onThemeChange, onLanguageChange, onLogout }: Props) {
  const toast = useToast()
  const { confirm, node: confirmNode } = useConfirm()
  const [tab, setTab] = useState<Tab>('general')
  const [prefs, setPrefs] = useState<Preferences | null>(null)
  const [creds, setCreds] = useState<Credential[]>([])
  const [audit, setAudit] = useState<{ time: string; action: string; target: string; detail: string; user: string }[]>([])
  const [modal, setModal] = useState(false)
  const [form, setForm] = useState<Credential>({ id: '', name: '', type: 'https', username: '', content: '' })
  const [busy, setBusy] = useState(false)
  const [aiDiff, setAiDiff] = useState('')
  const [aiResult, setAiResult] = useState('')
  const [gitIdentity, setGitIdentity] = useState<{ userName: string; email: string; signingKey: string }>({ userName: '', email: '', signingKey: '' })

  useEffect(() => {
    api.preferences().then(setPrefs).catch(toast.error)
    api.credentials().then(setCreds).catch(() => {})
    api.audit().then(setAudit).catch(() => {})
    api.globalConfig().then(cfg => setGitIdentity({
      userName: cfg['user.name'] || '', email: cfg['user.email'] || '', signingKey: cfg['user.signingkey'] || '',
    })).catch(() => {})
  }, [toast])

  const saveGitConfig = async () => {
    setBusy(true)
    try {
      await api.setGlobalConfig('user.name', gitIdentity.userName)
      await api.setGlobalConfig('user.email', gitIdentity.email)
      await api.setGlobalConfig('user.signingkey', gitIdentity.signingKey)
      toast.push('Git 身份配置已保存', 'success')
    } catch (e) { toast.error(e) } finally { setBusy(false) }
  }

  const update = (patch: Partial<Preferences>) => setPrefs(p => p ? { ...p, ...patch } : p)

  const save = async () => {
    if (!prefs) return
    setBusy(true)
    try {
      await api.savePreferences(prefs)
      onThemeChange(prefs.theme as 'dark' | 'light')
      onLanguageChange?.(prefs.language)
      toast.push('设置已保存', 'success')
    } catch (e) { toast.error(e) } finally { setBusy(false) }
  }

  const run = async (fn: () => Promise<unknown>, msg: string) => {
    setBusy(true)
    try { await fn(); toast.push(msg, 'success'); setCreds(await api.credentials()) }
    catch (e) { toast.error(e) } finally { setBusy(false) }
  }

  const tabs: { key: Tab; label: string; icon: string }[] = [
    { key: 'general', label: '常规', icon: 'Settings' }, { key: 'appearance', label: '外观', icon: 'Settings' },
    { key: 'git', label: 'Git', icon: 'Branch' }, { key: 'gpg', label: 'GPG', icon: 'CheckCircled' },
    { key: 'integration', label: '集成', icon: 'Action' }, { key: 'custom', label: '自定义动作', icon: 'Action' },
    { key: 'ai', label: 'AI', icon: 'AIAssist' }, { key: 'credentials', label: '凭据', icon: 'Settings' },
    { key: 'audit', label: '审计', icon: 'Logs' }, { key: 'hotkeys', label: '快捷键', icon: 'Hotkeys' },
  ]

  if (!prefs) return <div className="loading">加载中…</div>

  return (
    <div className="content">
      <div className="toolbar" style={{ height: 36, minHeight: 36 }}>
        <span className="repo-heading">偏好设置</span>
        <div className="spacer" />
        <button className="btn primary" disabled={busy} onClick={save}>保存</button>
      </div>
      <div className="settings-layout">
        <div className="settings-nav">
          {tabs.map(t => <div key={t.key} className={`settings-nav-item ${tab === t.key ? 'active' : ''}`} onClick={() => setTab(t.key)}>
            <Icon name={t.icon} size={14} /> {t.label}
          </div>)}
        </div>
        <div className="settings-main">
          {tab === 'general' && <>
            <Field label="语言" hint="共 17 种语言，取自原项目本地化资源">
              <select className="txt" value={prefs.language} onChange={e => update({ language: e.target.value })}>
                {LOCALE_CODES.map(k => <option key={k} value={k}>{LOCALE_NAMES[k]}</option>)}
              </select>
            </Field>
            <Field label="提交标题参考长度"><input className="txt" type="number" value={prefs.subjectGuideLength} onChange={e => update({ subjectGuideLength: +e.target.value })} /></Field>
            <Field label="最大历史提交数"><input className="txt" type="number" value={prefs.maxHistory} onChange={e => update({ maxHistory: +e.target.value })} /></Field>
            <label className="checkbox"><input type="checkbox" checked={prefs.showAvatars} onChange={e => update({ showAvatars: e.target.checked })} />显示头像</label>
            <div className="dim">应用版本：{version?.version || '—'} · Git：{version?.git || '—'}</div>
            {onLogout && <div style={{ borderTop: '1px solid var(--border0)', paddingTop: 12 }}>
              <button className="btn" onClick={() => confirm('退出登录', '确定退出登录？', '退出').then(ok => { if (ok) onLogout() })}>退出登录</button>
            </div>}
          </>}

          {tab === 'appearance' && <>
            <Field label="主题"><select className="txt" value={prefs.theme} onChange={e => update({ theme: e.target.value })}>
              <option value="dark">深色</option><option value="light">浅色</option>
            </select></Field>
            <Field label="字号"><input className="txt" type="number" value={prefs.fontSize} onChange={e => update({ fontSize: +e.target.value })} /></Field>
            <Field label="主题覆盖 JSON" hint='高级：覆盖 CSS 变量，如 {"--accent":"#e81123","--green":"#4ec9b0"}；保存后刷新生效'>
              <textarea className="txt" rows={4} value={prefs.themeOverrides || ''} onChange={e => update({ themeOverrides: e.target.value })} placeholder='{"--accent":"#0078d4"}' />
            </Field>
          </>}

          {tab === 'git' && <>
            <Field label="Git 可执行文件路径"><input className="txt" value={prefs.gitPath} onChange={e => update({ gitPath: e.target.value })} /></Field>
            <Field label="用户名称 (user.name)"><input className="txt" value={gitIdentity.userName} onChange={e => setGitIdentity({ ...gitIdentity, userName: e.target.value })} placeholder="全局 git config" /></Field>
            <Field label="用户邮箱 (user.email)"><input className="txt" value={gitIdentity.email} onChange={e => setGitIdentity({ ...gitIdentity, email: e.target.value })} placeholder="全局 git config" /></Field>
            <button className="btn sm" style={{ alignSelf: 'flex-start', marginBottom: 12 }} disabled={busy} onClick={saveGitConfig}>保存 Git 身份</button>
            <Field label="CRLF 模式"><select className="txt" value={prefs.crlfMode} onChange={e => update({ crlfMode: e.target.value })}>
              <option value="auto">自动</option><option value="true">提交时转换 CRLF → LF</option><option value="false">不转换</option>
            </select></Field>
            <label className="checkbox"><input type="checkbox" checked={prefs.sslVerify} onChange={e => update({ sslVerify: e.target.checked })} />启用 HTTP SSL 验证</label>
          </>}

          {tab === 'gpg' && <>
            <Field label="GPG 格式"><select className="txt" value={prefs.gpgFormat} onChange={e => update({ gpgFormat: e.target.value })}>
              <option value="openpgp">OpenPGP</option><option value="ssh">SSH</option><option value="x509">X.509</option>
            </select></Field>
            <Field label="签名密钥 (user.signingkey)"><input className="txt" value={gitIdentity.signingKey} onChange={e => setGitIdentity({ ...gitIdentity, signingKey: e.target.value })} placeholder="全局 git config" /></Field>
            <button className="btn sm" style={{ alignSelf: 'flex-start', marginBottom: 12 }} disabled={busy} onClick={saveGitConfig}>保存签名密钥</button>
            <label className="checkbox"><input type="checkbox" checked={prefs.signCommit} onChange={e => update({ signCommit: e.target.checked })} />默认对提交签名</label>
          </>}

          {tab === 'integration' && <>
            <Field label="Shell / 终端"><input className="txt" value={prefs.shell} onChange={e => update({ shell: e.target.value })} placeholder="auto" /></Field>
            <Field label="外部编辑器"><input className="txt" value={prefs.editor} onChange={e => update({ editor: e.target.value })} placeholder="code" /></Field>
            <div className="dim">Web 版无法调用本地 GUI 程序；这些配置项保留但仅作记录。</div>
          </>}

          {tab === 'custom' && <>
            <div className="dim">自定义动作：以外部命令扩展 Git 操作，支持变量 ${'{REPO}'} / ${'{BRANCH}'} / ${'{SHA}'} / ${'{FILE}'} / ${'{1}'}…</div>
            <button className="btn sm" style={{ alignSelf: 'flex-start' }} disabled>+ 添加动作</button>
            <div className="badge">当前版本：自定义动作配置保留在设置中，执行入口将在后续版本开放</div>
          </>}

          {tab === 'ai' && <>
            <Field label="API 服务地址"><input className="txt" value={prefs.aiEndpoint} onChange={e => update({ aiEndpoint: e.target.value })} placeholder="https://api.openai.com/v1" /></Field>
            <Field label="API Key" hint="加密存储，不会明文回显"><input className="txt" type="password" value={form.content ?? ''} onChange={e => setForm({ ...form, content: e.target.value })} placeholder={prefs.aiKey ? '已保存（留空保持不变）' : '输入密钥'} /></Field>
            <Field label="模型"><input className="txt" value={prefs.aiModel} onChange={e => update({ aiModel: e.target.value })} /></Field>
            <Field label="附加提示词"><textarea className="txt" rows={3} value={prefs.aiPrompt} onChange={e => update({ aiPrompt: e.target.value })} /></Field>
            <button className="btn sm" style={{ alignSelf: 'flex-start' }} disabled={busy || !(form.content ?? '').trim()} onClick={() => run(async () => {
              await api.savePreferences({ ...prefs, aiKey: form.content ?? '' })
              setForm({ ...form, content: '' })
            }, 'API Key 已保存')}>保存 API Key</button>
            <div style={{ borderTop: '1px solid var(--border0)', paddingTop: 12 }}>
              <Field label="测试：粘贴 diff 生成提交信息"><textarea className="txt" rows={4} value={aiDiff} onChange={e => setAiDiff(e.target.value)} placeholder="diff --git a/... " /></Field>
              <button className="btn sm" style={{ alignSelf: 'flex-start' }} disabled={busy || !aiDiff.trim()} onClick={async () => {
                setBusy(true)
                try { const r = await api.aiCommitMessage(aiDiff); setAiResult(r.message) } catch (e) { toast.error(e) } finally { setBusy(false) }
              }}>生成</button>
              {aiResult && <pre className="mono" style={{ whiteSpace: 'pre-wrap', background: 'var(--bg2)', padding: 10, borderRadius: 4 }}>{aiResult}</pre>}
            </div>
          </>}

          {tab === 'credentials' && <>
            <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => { setForm({ id: '', name: '', type: 'https', username: '', content: '' }); setModal(true) }}>+ 添加凭据</button>
            <div className="row row-head"><div className="col" style={{ width: 180 }}>名称</div><div style={{ width: 80 }}>类型</div><div className="col">用户名</div><div style={{ width: 80 }} /></div>
            {creds.length === 0 && <Empty text="没有配置凭据" />}
            {creds.map(c => <div key={c.id} className="row">
              <div className="col" style={{ width: 180 }}>{c.name}</div>
              <div style={{ width: 80 }}><span className="badge">{c.type}</span></div>
              <div className="col dim">{c.username || '—'} {c.hasValue && <span className="green">已保存</span>}</div>
              <div style={{ width: 80, textAlign: 'right' }}>
                <button className="btn sm danger" onClick={() => confirm('删除凭据', `删除 ${c.name}？`, '删除', true).then(ok => { if (ok) run(() => api.removeCredential(c.id), '已删除') })}>删除</button>
              </div>
            </div>)}
          </>}

          {tab === 'audit' && <>
            <div className="row row-head"><div style={{ width: 150 }}>时间</div><div style={{ width: 140 }}>操作</div><div className="col">目标</div><div className="col">详情</div></div>
            {[...audit].reverse().map((a, i) => <div key={i} className="row">
              <div className="dim" style={{ width: 150, fontSize: 11 }}>{formatTime(a.time)}</div>
              <div style={{ width: 140 }} className="mono">{a.action}</div>
              <div className="col mono dim">{a.target}</div>
              <div className="col dim">{a.detail}</div>
            </div>)}
          </>}

          {tab === 'hotkeys' && <>
            <div className="dim">与原项目一致的双平台快捷键（macOS 使用 ⌘ 替代 Ctrl）</div>
            <div className="row row-head"><div style={{ width: 180 }}>快捷键</div><div className="col">功能</div></div>
            {HOTKEYS.map(h => <div key={h.keys} className="row">
              <div className="mono" style={{ width: 180 }}>{h.keys}</div><div className="col">{h.desc}</div>
            </div>)}
          </>}
        </div>
      </div>

      {modal && (
        <Modal title="添加凭据" onClose={() => setModal(false)} footer={<>
          <button className="btn" onClick={() => setModal(false)}>取消</button>
          <button className="btn primary" disabled={busy || !form.name.trim() || !(form.content || '').trim()} onClick={() => run(() => api.saveCredential(form), '已保存')}>保存</button>
        </>}>
          <Field label="名称"><input className="txt" autoFocus value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="类型"><select className="txt" value={form.type} onChange={e => setForm({ ...form, type: e.target.value })}>
            <option value="https">HTTPS Token</option><option value="ssh">SSH 私钥</option>
          </select></Field>
          {form.type === 'https' && <Field label="用户名"><input className="txt" value={form.username} onChange={e => setForm({ ...form, username: e.target.value })} /></Field>}
          <Field label={form.type === 'ssh' ? '私钥内容' : 'Token'} hint="加密存储，不会明文回显">
            <textarea className="txt" rows={form.type === 'ssh' ? 6 : 2} value={form.content} onChange={e => setForm({ ...form, content: e.target.value })} />
          </Field>
        </Modal>
      )}
      {confirmNode}
    </div>
  )
}
