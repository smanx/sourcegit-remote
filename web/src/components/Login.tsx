import { useState } from 'react'
import { api } from '../api'
import { useToast } from './common'

export default function Login({ onDone }: { onDone: () => void }) {
  const toast = useToast()
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    setBusy(true)
    try {
      await api.login(password)
      onDone()
    } catch (e) { toast.error(e) } finally { setBusy(false) }
  }

  return (
    <div className="login-wrap">
      <div className="login-box">
        <h1>SourceGit Remote</h1>
        <p>请输入访问密码</p>
        <input className="txt" type="password" autoFocus value={password}
          onChange={e => setPassword(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') submit() }}
          style={{ width: '100%', height: 34, marginBottom: 12 }} />
        <button className="btn primary" disabled={busy} onClick={submit}>{busy ? '登录中…' : '登录'}</button>
      </div>
    </div>
  )
}
