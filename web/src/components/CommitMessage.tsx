import type { IssueTracker, Remote } from '../types'

interface Props {
  text: string
  trackers?: IssueTracker[]
  remotes?: Remote[]
  className?: string
}

/** 从远程仓库 URL 推导默认的 issue 链接模板（对应 SourceGit 的 Remote.TryGetVisitURL）。 */
function defaultIssueURL(remotes: Remote[]): string | null {
  for (const r of remotes) {
    const url = (r.url || '').replace(/\.git$/, '').replace(/^git@([^:]+):/, 'https://$1/')
    const m = url.match(/https?:\/\/([^/]+)\/([^/]+)\/([^/]+)/)
    if (!m) continue
    const [, host, owner, repo] = m
    const full = `${owner}/${repo}`
    if (/github/i.test(host)) return `https://github.com/${full}/issues/$1`
    if (/gitlab/i.test(host)) return `https://gitlab.com/${full}/-/issues/$1`
    if (/gitee/i.test(host)) return `https://gitee.com/${full}/issues/$1`
    if (/bitbucket/i.test(host)) return `https://bitbucket.org/${full}/issues/$1`
    if (/codeberg/i.test(host)) return `https://codeberg.org/${full}/issues/$1`
  }
  return null
}

/** 把 commit message 中的 issue 号渲染为可点击链接。 */
export default function CommitMessage({ text, trackers = [], remotes = [], className }: Props) {
  const rules: { re: RegExp; url: string }[] = []

  // 仓库配置中的 issuetracker.* 规则优先
  for (const t of trackers) {
    try {
      rules.push({ re: new RegExp(t.regex, 'gm'), url: t.url })
    } catch {
      // 忽略非法正则
    }
  }
  if (rules.length === 0) {
    const url = defaultIssueURL(remotes)
    if (url) rules.push({ re: /#(\d+)/g, url })
  }

  if (rules.length === 0) return <span className={className}>{text}</span>

  const parts: React.ReactNode[] = []
  let last = 0
  const used: [number, number][] = []

  for (const rule of rules) {
    rule.re.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = rule.re.exec(text)) !== null) {
      const start = m.index
      const len = m[0].length
      if (used.some(([s, l]) => start < s + l && s < start + len)) continue
      used.push([start, len])

      if (start > last) parts.push(text.slice(last, start))
      let href = rule.url
      for (let i = 1; i < m.length; i++) {
        href = href.split(`$${i}`).join(m[i] ?? '')
      }
      parts.push(
        <a key={`${start}-${len}`} href={href} target="_blank" rel="noreferrer" className="issue-link" onClick={e => e.stopPropagation()}>
          {m[0]}
        </a>,
      )
      last = start + len
    }
  }
  if (last < text.length) parts.push(text.slice(last))

  return <span className={className}>{parts}</span>
}
