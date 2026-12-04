import { useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import type { Repo, StatisticsReport } from '../types'
import { Empty, useToast } from './common'

interface Props { repo: Repo }

const PIE_COLORS = ['#4a9eff', '#4ec9b0', '#dcdcaa', '#c586c0', '#ce9178', '#569cd6', '#9cdcfe', '#b5cea8', '#ff7b72', '#d2a8ff']

export default function StatisticsView({ repo }: Props) {
  const toast = useToast()
  const [mode, setMode] = useState('all')
  const [report, setReport] = useState<StatisticsReport | null>(null)
  const [selectedAuthor, setSelectedAuthor] = useState<string | null>(null)

  useEffect(() => {
    setReport(null)
    api.statistics(repo.id, mode, '', selectedAuthor || '')
      .then(setReport)
      .catch(toast.error)
  }, [repo.id, mode, selectedAuthor, toast])

  const totalByAuthor = useMemo(() => report?.authors.reduce((s, a) => s + a.count, 0) || 0, [report])

  // 饼图路径
  const pieSlices = useMemo(() => {
    if (!report || totalByAuthor === 0) return []
    let angle = -Math.PI / 2
    return report.authors.slice(0, 10).map((a, i) => {
      const sweep = (a.count / totalByAuthor) * Math.PI * 2
      const r = 70, cx = 90, cy = 90
      const x1 = cx + r * Math.cos(angle), y1 = cy + r * Math.sin(angle)
      angle += sweep
      const x2 = cx + r * Math.cos(angle), y2 = cy + r * Math.sin(angle)
      const large = sweep > Math.PI ? 1 : 0
      return { path: `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} Z`, color: PIE_COLORS[i % PIE_COLORS.length], author: a }
    })
  }, [report, totalByAuthor])

  return (
    <div className="content">
      <div className="toolbar" style={{ height: 36, minHeight: 36 }}>
        <span className="repo-heading">统计 — {repo.name}</span>
        <div className="sep" />
        {(['all', 'month', 'week'] as const).map(m => (
          <button key={m} className={`btn sm ${mode === m ? 'primary' : ''}`} onClick={() => setMode(m)}>
            {m === 'all' ? '全部' : m === 'month' ? '本月' : '本周'}
          </button>
        ))}
        <div className="spacer" />
        <span className="badge">{report?.total ?? 0} 次提交</span>
      </div>

      {!report ? <div className="loading">统计中…</div> : report.samples.length === 0 ? <Empty text="没有提交数据" /> : (
        <div className="stats-body">
          <div className="stats-chart">
            <div style={{ fontWeight: 600, marginBottom: 12 }}>提交趋势</div>
            <div className="bar-chart">
              {report.samples.slice().reverse().map(s => (
                <div key={s.time} className="bar-col" title={`${s.time}: ${s.total} 次提交`}>
                  <div className="bar-value">{s.total || ''}</div>
                  <div className="bar" style={{ height: `${Math.max(2, (s.total / report.maxValue) * 180)}px` }} />
                  <div className="bar-label">{s.label}</div>
                </div>
              ))}
            </div>
          </div>
          <div className="stats-side">
            <div style={{ fontWeight: 600, marginBottom: 12 }}>提交者</div>
            <div className="pie-wrap">
              <svg viewBox="0 0 180 180" width={180} height={180}>
                {pieSlices.map((s, i) => (
                  <path key={i} d={s.path} fill={s.color} stroke="var(--bg)" strokeWidth={1}
                    opacity={selectedAuthor && selectedAuthor !== s.author.email ? 0.3 : 1}
                    onClick={() => setSelectedAuthor(selectedAuthor === s.author.email ? null : s.author.email)}
                    style={{ cursor: 'pointer' }}>
                    <title>{`${s.author.name}: ${s.author.count}`}</title>
                  </path>
                ))}
                <circle cx={90} cy={90} r={38} fill="var(--contents)" />
                <text x={90} y={88} textAnchor="middle" fill="var(--fg1)" fontSize={20} fontWeight={600}>{totalByAuthor}</text>
                <text x={90} y={106} textAnchor="middle" fill="var(--fg2)" fontSize={10}>commits</text>
              </svg>
            </div>
            <div className="author-list">
              {report.authors.map((a, i) => (
                <div key={a.email} className={`row ${selectedAuthor === a.email ? 'selected' : ''}`}
                  onClick={() => setSelectedAuthor(selectedAuthor === a.email ? null : a.email)}>
                  <span className="pie-dot" style={{ background: PIE_COLORS[i % PIE_COLORS.length] }} />
                  <span className="col">{a.name}</span>
                  <span className="badge">{a.count}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
