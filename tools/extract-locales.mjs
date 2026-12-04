// 从 SourceGit 的 Locales/*.axaml 提取为前端 JSON 字典。
// 用法: node tools/extract-locales.mjs [源目录] [输出目录]
import fs from 'node:fs'
import path from 'node:path'

const SRC = process.argv[2] || 'C:/mydata/codes/sourcegit/src/Resources/Locales'
const OUT = process.argv[3] || 'web/src/locales'

fs.mkdirSync(OUT, { recursive: true })
const files = fs.readdirSync(SRC).filter(f => f.endsWith('.axaml'))
const result = {}
for (const file of files) {
  const lang = path.basename(file, '.axaml')
  const xml = fs.readFileSync(path.join(SRC, file), 'utf8')
  const dict = {}
  const re = /<x:String\s+x:Key="([^"]+)"(?:\s+xml:space="preserve")?\s*>([\s\S]*?)<\/x:String>/g
  let m
  while ((m = re.exec(xml)) !== null) {
    let v = m[2]
    // 解码 XAML 实体
    v = v.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    dict[m[1]] = v
  }
  result[lang] = dict
}
for (const [lang, dict] of Object.entries(result)) {
  fs.writeFileSync(path.join(OUT, `${lang}.json`), JSON.stringify(dict, null, 2), 'utf8')
}
console.log(`已提取 ${Object.keys(result).length} 种语言 -> ${OUT}`)
console.log('语言:', Object.keys(result).join(', '))
console.log('每种语言的 key 数:', Object.fromEntries(Object.entries(result).map(([k, v]) => [k, Object.keys(v).length])))
