// 从 SourceGit 的 Icons.axaml 提取 StreamGeometry 为 React 组件。
// 用法: node tools/extract-icons.mjs
import fs from 'node:fs'
import path from 'node:path'

const SRC = process.argv[2] || 'C:/mydata/codes/sourcegit/src/Resources/Icons.axaml'
const OUT = process.argv[3] || 'web/src/icons.tsx'

const xml = fs.readFileSync(SRC, 'utf8')
const re = /<StreamGeometry\s+x:Key="Icons\.([^"]+)">([\s\S]*?)<\/StreamGeometry>/g
const icons = {}
let m
while ((m = re.exec(xml)) !== null) {
  icons[m[1]] = m[2].trim()
}

const entries = Object.entries(icons)
  .map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},`)
  .join('\n')

const out = `// 由 tools/extract-icons.mjs 从 SourceGit Icons.axaml 自动生成，请勿手工编辑。
// 共 ${entries.split('\n').length} 个图标，viewBox 均为 0 0 1024 1024。
const PATHS: Record<string, string> = {
${entries}
}

export interface IconProps {
  name: string
  size?: number | string
  className?: string
  title?: string
}

export default function Icon({ name, size = 16, className, title }: IconProps) {
  const d = PATHS[name]
  if (!d) return <span className={className} style={{ width: size, height: size, display: 'inline-block' }} title={title ?? name} />
  return (
    <svg
      viewBox="0 0 1024 1024"
      width={size}
      height={size}
      className={className}
      fill="currentColor"
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
    >
      {title && <title>{title}</title>}
      <path d={d} />
    </svg>
  )
}

export function hasIcon(name: string) { return name in PATHS }
export const iconNames = Object.keys(PATHS)
`

fs.mkdirSync(path.dirname(OUT), { recursive: true })
fs.writeFileSync(OUT, out, 'utf8')
console.log(`已提取 ${Object.keys(icons).length} 个图标 -> ${OUT}`)
