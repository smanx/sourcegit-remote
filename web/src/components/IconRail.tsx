import IconButton from './IconButton'

export type RepoView = 'dashboard' | 'workingcopy' | 'stashes' | 'compare' | 'statistics' | 'filehistory' | 'blame' | 'tools' | 'configure' | 'settings'

interface Props {
  view: RepoView
  onChange: (v: RepoView) => void
  changes: number
  stashes: number
  inProgress: boolean
  bare?: boolean
}

export default function IconRail({ view, onChange, changes, stashes, inProgress, bare }: Props) {
  return (
    <nav className="icon-rail">
      <div className="rail-group">
        <IconButton icon="Dashboard" title="提交历史 (Ctrl+1)" active={view === 'dashboard'} onClick={() => onChange('dashboard')} size={18} />
        {!bare && (
          <IconButton icon="Changes" title="工作区 (Ctrl+2)" active={view === 'workingcopy'} onClick={() => onChange('workingcopy')} size={18} badge={changes} dot={inProgress} />
        )}
        {!bare && (
          <IconButton icon="Stashes" title="储藏 (Ctrl+3)" active={view === 'stashes'} onClick={() => onChange('stashes')} size={18} badge={stashes} />
        )}
        <IconButton icon="Merge" title="版本比较" active={view === 'compare'} onClick={() => onChange('compare')} size={18} />
        <IconButton icon="Statistics" title="统计" active={view === 'statistics'} onClick={() => onChange('statistics')} size={18} />
        <IconButton icon="Tool" title="高级工具" active={view === 'tools'} onClick={() => onChange('tools')} size={18} />
      </div>
      <div className="rail-group rail-bottom">
        <IconButton icon="Info" title="通知" size={18} onClick={() => onChange('dashboard')} />
        <IconButton icon="Settings" title="仓库配置 (Ctrl+,)" active={view === 'configure'} onClick={() => onChange('configure')} size={18} />
      </div>
    </nav>
  )
}
