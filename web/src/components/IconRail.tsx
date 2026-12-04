import IconButton from './IconButton'
import { useI18n } from '../i18n'

export type RepoView = 'dashboard' | 'workingcopy' | 'stashes' | 'compare' | 'statistics' | 'tree' | 'filehistory' | 'dirhistory' | 'blame' | 'tools' | 'configure' | 'settings'

interface Props {
  view: RepoView
  onChange: (v: RepoView) => void
  changes: number
  stashes: number
  inProgress: boolean
  bare?: boolean
}

export default function IconRail({ view, onChange, changes, stashes, inProgress, bare }: Props) {
  const { tr } = useI18n()
  return (
    <nav className="icon-rail">
      <div className="rail-group">
        <IconButton icon="Dashboard" title={tr('Text.Dashboard', '提交历史') + ' (Ctrl+1)'} active={view === 'dashboard'} onClick={() => onChange('dashboard')} size={18} />
        {!bare && (
          <IconButton icon="Changes" title={tr('Text.WorkingCopy', '工作区') + ' (Ctrl+2)'} active={view === 'workingcopy'} onClick={() => onChange('workingcopy')} size={18} badge={changes} dot={inProgress} />
        )}
        {!bare && (
          <IconButton icon="Stashes" title={tr('Text.Stashes', '储藏') + ' (Ctrl+3)'} active={view === 'stashes'} onClick={() => onChange('stashes')} size={18} badge={stashes} />
        )}
        <IconButton icon="Folder.Open" title={tr('Text.RevisionFiles', '文件树')} active={view === 'tree'} onClick={() => onChange('tree')} size={18} />
        <IconButton icon="Merge" title={tr('Text.Compare', '版本比较')} active={view === 'compare'} onClick={() => onChange('compare')} size={18} />
        <IconButton icon="Statistics" title={tr('Text.Statistics', '统计')} active={view === 'statistics'} onClick={() => onChange('statistics')} size={18} />
        <IconButton icon="Tool" title={tr('Text.CustomAction', '高级工具')} active={view === 'tools'} onClick={() => onChange('tools')} size={18} />
      </div>
      <div className="rail-group rail-bottom">
        <IconButton icon="Info" title="通知" size={18} onClick={() => onChange('dashboard')} />
        <IconButton icon="Settings" title="仓库配置 (Ctrl+,)" active={view === 'configure'} onClick={() => onChange('configure')} size={18} />
      </div>
    </nav>
  )
}
