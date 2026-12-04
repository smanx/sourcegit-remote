// 移植自 SourceGit Models/TemplateEngine.cs —— commit message 模板引擎。
// 语法：${变量}、${变量:N}（取前 N 个）、${变量/正则/替换}。\ 转义 \ 和 $。

type Token =
  | { t: 'text'; v: string }
  | { t: 'var'; name: string }
  | { t: 'slice'; name: string; count: number }
  | { t: 'regex'; name: string; pattern: string; replacement: string }

const isNameChar = (c: string) => /[A-Za-z0-9_]/.test(c)

class Parser {
  private pos = 0
  constructor(private text: string) {}

  parse(): Token[] {
    const tokens: Token[] = []
    let buffer = ''
    const flush = () => { if (buffer) { tokens.push({ t: 'text', v: buffer }); buffer = '' } }

    while (this.pos < this.text.length) {
      const c = this.text[this.pos]
      if (c === '\\') {
        const next = this.text[this.pos + 1]
        if (next === '\\' || next === '$') { buffer += next; this.pos += 2; continue }
        buffer += c; this.pos++; continue
      }
      if (c === '$') {
        const start = this.pos
        const tok = this.tryVariable()
        if (tok) { flush(); tokens.push(tok) }
        else { this.pos = start; buffer += '$'; this.pos++ }
        continue
      }
      buffer += c
      this.pos++
    }
    flush()
    return tokens
  }

  private tryVariable(): Token | null {
    if (this.text[this.pos] !== '$') return null
    this.pos++
    if (this.text[this.pos] !== '{') return null
    this.pos++
    let name = ''
    while (this.pos < this.text.length && isNameChar(this.text[this.pos])) name += this.text[this.pos++]
    if (!name) return null
    const next = this.text[this.pos]
    if (next === '}') { this.pos++; return { t: 'var', name } }
    if (next === ':') {
      this.pos++
      let digits = ''
      while (this.pos < this.text.length && /\d/.test(this.text[this.pos])) digits += this.text[this.pos++]
      if (this.text[this.pos] !== '}' || !digits) return null
      this.pos++
      return { t: 'slice', name, count: parseInt(digits, 10) }
    }
    if (next === '/') {
      this.pos++
      let pattern = ''
      while (this.pos < this.text.length) {
        const ch = this.text[this.pos]
        if (ch === '\\' && this.text[this.pos + 1] === '/') { pattern += '/'; this.pos += 2; continue }
        if (ch === '/') { this.pos++; break }
        if (ch === '\n') return null
        pattern += ch; this.pos++
      }
      if (!pattern) return null
      let replacement = ''
      while (this.pos < this.text.length) {
        const ch = this.text[this.pos]
        if (ch === '\\' && this.text[this.pos + 1] === '}') { replacement += '}'; this.pos += 2; continue }
        if (ch === '}') { this.pos++; break }
        if (ch === '\n') return null
        replacement += ch; this.pos++
      }
      return { t: 'regex', name, pattern, replacement }
    }
    return null
  }
}

export interface TemplateChange { path: string }

export class TemplateEngine {
  eval(text: string, branch: string, changes: TemplateChange[]): string {
    const tokens = new Parser(text).parse()
    return tokens.map(tok => {
      switch (tok.t) {
        case 'text': return tok.v
        case 'var': return this.varValue(tok.name, branch, changes)
        case 'slice': return this.sliceValue(tok.name, tok.count, changes)
        case 'regex': {
          const base = this.varValue(tok.name, branch, changes)
          try { return base.replace(new RegExp(tok.pattern, 'gi'), tok.replacement) } catch { return base }
        }
      }
    }).join('')
  }

  private varValue(name: string, branch: string, changes: TemplateChange[]): string {
    switch (name) {
      case 'branch_name': return branch
      case 'files': return changes.map(c => c.path).join(', ')
      case 'pure_files': return changes.map(c => {
        const parts = c.path.split(/[\\/]/)
        return parts[parts.length - 1]
      }).join(', ')
      default: return ''
    }
  }

  private sliceValue(name: string, count: number, changes: TemplateChange[]): string {
    if (name !== 'files' && name !== 'pure_files') return ''
    const list = changes.map(c => {
      if (name === 'files') return c.path
      const parts = c.path.split(/[\\/]/)
      return parts[parts.length - 1]
    })
    const n = Math.min(count, list.length)
    const result = list.slice(0, n).join(', ')
    if (list.length > n) return `${result} and ${list.length - n} other files`
    return result
  }
}
