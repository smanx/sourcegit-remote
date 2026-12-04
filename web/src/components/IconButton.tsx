import Icon from '../icons'

interface Props {
  icon: string
  title?: string
  onClick?: (e: React.MouseEvent) => void
  disabled?: boolean
  active?: boolean
  badge?: number
  dot?: boolean
  size?: number
  className?: string
}

export default function IconButton({ icon, title, onClick, disabled, active, badge, dot, size = 14, className }: Props) {
  return (
    <button
      className={`icon-btn ${active ? 'active' : ''} ${className || ''}`}
      title={title}
      onClick={onClick}
      disabled={disabled}
    >
      <Icon name={icon} size={size} />
      {!!badge && badge > 0 && <span className="icon-badge">{badge > 99 ? '99+' : badge}</span>}
      {dot && <span className="icon-dot" />}
    </button>
  )
}
