import { useMemo } from 'react'
import type { Commit } from '../types'

/**
 * 忠实移植自 SourceGit 的 Models/CommitGraph.cs。
 * 逻辑坐标：x 为像素，y 为行单位（渲染时乘 rowHeight）。
 */
const COLORS = [
  '#ffa500', '#228b22', '#40e0d0', '#808000', '#ff00ff',
  '#ff0000', '#f0e68c', '#00ff00', '#4169e1', '#008080',
]

interface Point { x: number; y: number }
interface GraphPath { points: Point[]; color: number; isHighlighted: boolean }
interface GraphLink { start: Point; control: Point; end: Point; color: number; isHighlighted: boolean }
type DotType = 'default' | 'head' | 'merge'
interface GraphDot { type: DotType; center: Point; color: number; isHighlighted: boolean }

export interface GraphLayout {
  paths: GraphPath[]
  links: GraphLink[]
  dots: GraphDot[]
  leftMargins: Map<string, number>
  width: number
}

class ColorPicker {
  private queue: number[] = []
  constructor(private count: number) {}
  next(): number {
    if (this.queue.length === 0) {
      for (let i = 0; i < this.count; i++) this.queue.push(i)
    }
    return this.queue.shift()!
  }
  recycle(idx: number) {
    if (!this.queue.includes(idx)) this.queue.push(idx)
  }
}

class PathHelper {
  path: GraphPath
  next: string
  lastX: number
  private lastY: number
  private endY = 0

  constructor(next: string, isHighlighted: boolean, color: number, start: Point, to?: Point) {
    this.next = next
    this.path = { points: [start], color, isHighlighted }
    if (to) {
      this.lastX = to.x
      this.lastY = to.y
      this.path.points.push(to)
      this.endY = to.y
    } else {
      this.lastX = start.x
      this.lastY = start.y
    }
  }
  get isHighlighted() { return this.path.isHighlighted }
  private add(x: number, y: number) {
    if (this.endY < y) {
      this.path.points.push({ x, y })
      this.endY = y
    }
  }
  pass(x: number, y: number, halfHeight: number) {
    if (x > this.lastX) {
      this.add(this.lastX, this.lastY)
      this.add(x, y - halfHeight)
    } else if (x < this.lastX) {
      this.add(this.lastX, y - halfHeight)
      y += halfHeight
      this.add(x, y)
    }
    this.lastX = x
    this.lastY = y
  }
  goto(x: number, y: number, halfHeight: number) {
    if (x > this.lastX) {
      this.add(this.lastX, this.lastY)
      this.add(x, y - halfHeight)
    } else if (x < this.lastX) {
      let minY = y - halfHeight
      if (minY > this.lastY) minY -= halfHeight
      this.add(this.lastX, minY)
      this.add(x, y)
    }
    this.lastX = x
    this.lastY = y
  }
  end(x: number, y: number, halfHeight: number) {
    if (x > this.lastX) {
      this.add(this.lastX, this.lastY)
      this.add(x, y - halfHeight)
    } else if (x < this.lastX) {
      this.add(this.lastX, y - halfHeight)
    }
    this.add(x, y)
    this.lastX = x
    this.lastY = y
  }
  highlight() {
    const color = this.path.color
    this.add(this.lastX, this.lastY)
    this.path = { points: [{ x: this.lastX, y: this.lastY }], color, isHighlighted: true }
    this.endY = 0
  }
}

export type Highlighting = 'all' | 'current' | 'selected' | 'currentAndSelected' | 'selectedFirstParent'

export function generateGraph(
  commits: Commit[],
  firstParentOnly: boolean,
  highlighting: Highlighting,
  extra: Set<string>,
): GraphLayout {
  const unitWidth = 12
  const halfWidth = 6
  const unitHeight = 1
  const halfHeight = 0.5
  const temp: GraphLayout = { paths: [], links: [], dots: [], leftMargins: new Map(), width: 0 }
  const unsolved: PathHelper[] = []
  const ended: PathHelper[] = []
  let offsetY = -halfHeight
  const picker = new ColorPicker(COLORS.length)
  const extraSet = new Set(extra)
  const defHighlight = highlighting === 'all'

  for (const commit of commits) {
    let major: PathHelper | null = null
    offsetY += unitHeight
    let offsetX = 4 - halfWidth
    const maxOffsetOld = unsolved.length > 0 ? unsolved[unsolved.length - 1].lastX : offsetX + unitWidth
    let isHighlighted = defHighlight

    for (const l of unsolved) {
      if (l.next === commit.sha) {
        if (!major) {
          offsetX += unitWidth
          major = l
          isHighlighted = major.isHighlighted
          if (commit.parents.length > 0) {
            major.next = commit.parents[0]
            major.goto(offsetX, offsetY, halfHeight)
          } else {
            major.end(offsetX, offsetY, halfHeight)
            ended.push(l)
          }
        } else {
          l.end(major.lastX, offsetY, halfHeight)
          ended.push(l)
          if (!isHighlighted && l.isHighlighted) isHighlighted = true
        }
      } else {
        offsetX += unitWidth
        l.pass(offsetX, offsetY, halfHeight)
      }
    }

    for (const l of ended) {
      picker.recycle(l.path.color)
      const i = unsolved.indexOf(l)
      if (i >= 0) unsolved.splice(i, 1)
    }
    ended.length = 0

    if (!isHighlighted) {
      const isMerged = (commit as any).isMerged as boolean | undefined
      switch (highlighting) {
        case 'current':
          isHighlighted = !!isMerged
          break
        case 'selected':
        case 'selectedFirstParent':
          if (extraSet.delete(commit.sha)) {
            isHighlighted = true
            if (commit.parents.length > 0) extraSet.add(commit.parents[0])
          }
          break
        default:
          if (isMerged) isHighlighted = true
          else if (extraSet.delete(commit.sha)) {
            isHighlighted = true
            if (commit.parents.length > 0) extraSet.add(commit.parents[0])
          }
      }
    }
    ;(commit as any).isHighlightedInGraph = isHighlighted

    if (!major) {
      offsetX += unitWidth
      if (commit.parents.length > 0) {
        major = new PathHelper(commit.parents[0], isHighlighted, picker.next(), { x: offsetX, y: offsetY })
        unsolved.push(major)
        temp.paths.push(major.path)
      }
    } else if (isHighlighted && !major.isHighlighted && commit.parents.length > 0) {
      major.highlight()
      temp.paths.push(major.path)
    }

    const position: Point = { x: major?.lastX ?? offsetX, y: offsetY }
    const dotColor = major?.path.color ?? 0
    const head = commit.refs?.some(r => r.type === 'head')
    temp.dots.push({
      type: head ? 'head' : commit.parents.length > 1 ? 'merge' : 'default',
      center: position,
      color: dotColor,
      isHighlighted,
    })

    if (!firstParentOnly) {
      let parentHighlight = isHighlighted
      if (highlighting === 'selectedFirstParent') parentHighlight = false
      for (let j = 1; j < commit.parents.length; j++) {
        const parentHash = commit.parents[j]
        const parent = unsolved.find(x => x.next === parentHash)
        if (parent) {
          if (parentHighlight && !parent.isHighlighted) {
            parent.goto(parent.lastX, offsetY + halfHeight, halfHeight)
            parent.highlight()
            temp.paths.push(parent.path)
          }
          temp.links.push({
            start: position,
            end: { x: parent.lastX, y: offsetY + halfHeight },
            control: { x: parent.lastX, y: position.y },
            color: parent.path.color,
            isHighlighted: parentHighlight,
          })
        } else {
          offsetX += unitWidth
          const l = new PathHelper(parentHash, parentHighlight, picker.next(), position,
            { x: offsetX, y: position.y + halfHeight })
          unsolved.push(l)
          temp.paths.push(l.path)
        }
      }
    }

    temp.leftMargins.set(commit.sha, Math.max(offsetX, maxOffsetOld) + halfWidth + 2)
  }

  for (let i = 0; i < unsolved.length; i++) {
    const path = unsolved[i]
    const endY = (commits.length - 0.5) * unitHeight
    if (path.path.points.length === 1 && Math.abs(path.path.points[0].y - endY) < 0.0001) continue
    path.end((i + 0.5) * unitWidth + 4, endY + halfHeight, halfHeight)
  }
  temp.width = Math.max(32, ...Array.from(temp.leftMargins.values())) + 8
  return temp
}

function pathD(points: Point[], rowHeight: number): string {
  if (points.length === 0) return ''
  let d = `M ${points[0].x} ${points[0].y * rowHeight}`
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1]
    const cur = points[i]
    const sx = prev.x, sy = prev.y * rowHeight
    const ex = cur.x, ey = cur.y * rowHeight
    if (Math.abs(ex - sx) < 0.01) {
      d += ` L ${ex} ${ey}`
    } else if (ex < sx && i < points.length - 1) {
      // 左移且非末点用三次贝塞尔形成 S 弯（与 SourceGit 一致）
      const cy = (sy + ey) / 2
      d += ` C ${sx} ${cy - 4}, ${ex} ${cy + 4}, ${ex} ${ey}`
    } else {
      d += ` Q ${ex} ${sy}, ${ex} ${ey}`
    }
  }
  return d
}

interface Props {
  commits: Commit[]
  rowHeight: number
  firstParentOnly?: boolean
  highlighting?: Highlighting
  extra?: Set<string>
  selectedSha?: string
  onSelect?: (sha: string) => void
}

export default function CommitGraphView({
  commits, rowHeight, firstParentOnly = false, highlighting = 'all', extra, selectedSha, onSelect,
}: Props) {
  const layout = useMemo(
    () => generateGraph(commits, firstParentOnly, highlighting, extra || new Set()),
    [commits, firstParentOnly, highlighting, extra],
  )
  const height = Math.max(0, commits.length * rowHeight)

  return (
    <svg className="graph-svg" width={layout.width} height={height} style={{ flex: 'none' }}>
      {layout.paths.map((p, i) => (
        <path
          key={'p' + i}
          d={pathD(p.points, rowHeight)}
          fill="none"
          stroke={p.isHighlighted ? COLORS[p.color] : '#6e6e6e'}
          strokeOpacity={p.isHighlighted ? 1 : 0.4}
          strokeWidth={2}
          strokeLinejoin="round"
        />
      ))}
      {layout.links.map((l, i) => (
        <path
          key={'l' + i}
          d={`M ${l.start.x} ${l.start.y * rowHeight} Q ${l.control.x} ${l.control.y * rowHeight} ${l.end.x} ${l.end.y * rowHeight}`}
          fill="none"
          stroke={l.isHighlighted ? COLORS[l.color] : '#6e6e6e'}
          strokeOpacity={l.isHighlighted ? 1 : 0.4}
          strokeWidth={2}
        />
      ))}
      {layout.dots.map((d, i) => {
        const cx = d.center.x
        const cy = d.center.y * rowHeight
        const color = d.isHighlighted ? COLORS[d.color] : '#6e6e6e'
        if (d.type === 'head') {
          return (
            <g key={'d' + i}>
              <circle cx={cx} cy={cy} r={5} fill="var(--bg)" stroke={color} strokeWidth={2} />
              <circle cx={cx} cy={cy} r={2.5} fill={color} />
            </g>
          )
        }
        if (d.type === 'merge') {
          return (
            <g key={'d' + i} stroke={color} strokeWidth={2}>
              <circle cx={cx} cy={cy} r={4.5} fill="var(--bg)" />
              <line x1={cx - 6} y1={cy} x2={cx + 6} y2={cy} />
              <line x1={cx} y1={cy - 6} x2={cx} y2={cy + 6} />
            </g>
          )
        }
        return <circle key={'d' + i} cx={cx} cy={cy} r={3.5} fill={color} />
      })}
      {/* 透明点击层 */}
      {commits.map((c, i) => (
        <rect
          key={'hit' + c.sha}
          x={0}
          y={i * rowHeight}
          width={layout.width}
          height={rowHeight}
          fill="transparent"
          style={{ cursor: onSelect ? 'pointer' : 'default' }}
          onClick={() => onSelect?.(c.sha)}
        />
      ))}
      {selectedSha && (() => {
        const idx = commits.findIndex(c => c.sha === selectedSha)
        if (idx < 0) return null
        return <rect x={0} y={idx * rowHeight} width={layout.width} height={rowHeight}
          fill="var(--accent)" fillOpacity={0.12} pointerEvents="none" />
      })()}
    </svg>
  )
}
