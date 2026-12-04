import Icon from '../icons'
import IconButton from './IconButton'
import { useI18n } from '../i18n'
import type { Repo, Status } from '../types'

interface Props {
  repo: Repo
  status: Status | null
  busy: boolean
  onFetch: () => void
  onPull: () => void
  onPush: () => void
  onStash: () => void
  onNewBranch: () => void
  onClean: () => void
  onLogs: () => void
  onStatistics: () => void
  onLocateHead: () => void
  onOpenExternal: () => void
}

export default function TopToolbar({
  repo, status, busy,
  onFetch, onPull, onPush, onStash, onNewBranch, onClean, onLogs, onStatistics, onLocateHead, onOpenExternal,
}: Props) {
  const { tr } = useI18n()
  return (
    <div className="repo-toolbar">
      <div className="toolbar-left">
        <IconButton icon="OpenWith" title="在外部工具中打开" onClick={onOpenExternal} />
        <IconButton icon="Logs" title="命令日志" onClick={onLogs} />
        <IconButton icon="Statistics" title="统计" onClick={onStatistics} />
      </div>
      <div className="toolbar-center">
        <IconButton icon="Fetch" title={tr('Text.Fetch', '获取') + ' (Ctrl+↓)'} onClick={onFetch} disabled={busy} />
        <IconButton icon="Pull" title={tr('Text.Pull', '拉取') + ' (Ctrl+Shift+↓)'} onClick={onPull} disabled={busy} dot={!!status?.behind} />
        <IconButton icon="Push" title={tr('Text.Push', '推送') + ' (Ctrl+Shift+↑)'} onClick={onPush} disabled={busy} dot={!!status?.ahead} />
        <IconButton icon="Stashes.Add" title="储藏全部" onClick={onStash} disabled={busy} />
        <div className="toolbar-sep" />
        <IconButton icon="Branch.Add" title="新建分支 (Ctrl+B)" onClick={onNewBranch} />
        <IconButton icon="Clean" title="清理" onClick={onClean} disabled={busy} />
      </div>
      <div className="toolbar-right">
        <Icon name="Branch" size={13} className="green" />
        <span className="branch-name" title={status?.branch || repo.branch}>{status?.branch || repo.branch || '--'}</span>
        <IconButton icon="Target" title="定位到当前 HEAD" onClick={onLocateHead} />
        <IconButton icon="Magic" title="聚焦当前分支" onClick={onLocateHead} />
      </div>
    </div>
  )
}
