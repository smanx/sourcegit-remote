// 忠实移植自 SourceGit Models/PatchGenerator.cs —— 从选中的 diff 行生成 unified patch。
// 支持 combined（并排合并视图）与 single-side 两种模式，以及 revert（生成反向补丁）。

import type { DiffFile, DiffLine } from './types'

type LineKind = 'context' | 'add' | 'del' | 'meta'

interface FlatLine {
  kind: LineKind
  content: string   // 去掉前缀符号后的内容（与 RawContent 对应）
  header?: string
}

const RE_INDICATOR = /^@@ -(\d+),?\d* \+(\d+),?\d* @@/

/** 把 DiffFile 的 hunk 展开为扁平行序列，同时保留 indicator 行。 */
export function flattenDiff(file: DiffFile): FlatLine[] {
  const lines: FlatLine[] = []
  for (const h of file.hunks || []) {
    lines.push({ kind: 'meta', content: h.header, header: h.header })
    for (const l of h.lines) {
      if (l.kind === 'add' || l.kind === 'del' || l.kind === 'context') {
        lines.push({ kind: l.kind, content: l.content })
      }
    }
  }
  return lines
}

function parseHeader(header: string): { oldStart: number; newStart: number } | null {
  const m = header.match(RE_INDICATOR)
  if (!m) return null
  return { oldStart: parseInt(m[1], 10), newStart: parseInt(m[2], 10) }
}

/** 判断是否为有意义的选择（至少包含一个改动行）。 */
export function hasChanges(lines: FlatLine[], start: number, end: number, isOldSide: boolean): boolean {
  for (let i = start; i <= end && i < lines.length; i++) {
    const l = lines[i]
    if (l.kind === 'add' && !isOldSide) return true
    if (l.kind === 'del' && isOldSide) return true
  }
  return false
}

export interface PatchOptions {
  file: DiffFile
  start: number
  end: number
  revert?: boolean
  isOldSide?: boolean
}

/** 生成 unified patch 文本；无有效选择时返回 null。 */
export function generatePatch({ file, start, end, revert = false, isOldSide = false }: PatchOptions): string | null {
  const lines = flattenDiff(file)
  if (!hasChanges(lines, start, end, isOldSide)) return null

  let ignoredAdds = 0, ignoredDeletes = 0
  for (let i = 0; i < start; i++) {
    if (lines[i].kind === 'add') ignoredAdds++
    else if (lines[i].kind === 'del') ignoredDeletes++
  }

  const out: string[] = []
  out.push(`diff --git "a/${file.path}" "b/${file.path}"`)
  const oldMode = file.oldMode ? parseInt(file.oldMode, 8) : 0
  const newMode = file.newMode ? parseInt(file.newMode, 8) : 0
  if (oldMode === 0) {
    if (newMode === 0 || revert) {
      out.push(`index ${file.oldHash}..${file.newHash}`)
      out.push(`--- a/${file.path}`)
    } else {
      out.push(`new file mode ${file.newMode}`)
      out.push('--- /dev/null')
    }
  } else if (newMode === 0) {
    out.push(`index ${file.oldHash}..${file.newHash} ${file.oldMode}`)
    out.push(`--- a/${file.path}`)
  } else {
    out.push(`--- a/${file.path}`)
  }
  out.push(`+++ b/${file.path}`)

  // 找到末尾上下文锚点
  let tail: FlatLine | null = null
  if (end < lines.length - 1) {
    const last = lines[end]
    if (last.kind === 'add' || last.kind === 'del') {
      for (let i = end + 1; i < lines.length; i++) {
        const l = lines[i]
        if (l.kind === 'meta') break
        if (revert) {
          if (l.kind === 'context' || l.kind === 'add') { tail = l; break }
        } else {
          if (l.kind === 'context' || l.kind === 'del') { tail = l; break }
        }
      }
    }
  }

  const append = (prefix: string, l: FlatLine) => { out.push(prefix + l.content) }

  // 起始行不是 indicator 时，向前补写最近 indicator 到起始行之间的上下文
  if (lines[start].kind !== 'meta') {
    let indicator = start
    for (let i = start - 1; i >= 0; i--) {
      if (lines[i].kind === 'meta') { indicator = i; break }
    }
    let igAdds = 0, igRemoves = 0
    for (let i = 0; i < indicator; i++) {
      if (lines[i].kind === 'add') igAdds++
      else if (lines[i].kind === 'del') igRemoves++
    }
    for (let i = indicator; i < start; i++) {
      const l = lines[i]
      if (l.kind === 'meta') {
        if (!processIndicator(l, i, igRemoves, igAdds, revert, tail !== null)) break
      } else if (l.kind === 'add') {
        if (revert) append(' ', l)
      } else if (l.kind === 'del') {
        if (!revert) append(' ', l)
      } else {
        append(' ', l)
      }
    }
  }

  // 写选择范围
  for (let i = start; i <= end && i < lines.length; i++) {
    const l = lines[i]
    if (l.kind === 'meta') {
      // ignoreAdds/ignoredDeletes 修正新侧起始行
      if (!processIndicator(l, i, ignoredDeletes, ignoredAdds, revert, tail !== null)) break
    } else if (l.kind === 'context') {
      append(' ', l)
    } else if (l.kind === 'add') {
      if (isOldSide && !revert) { ignoredAdds++; continue }
      append('+', l)
    } else if (l.kind === 'del') {
      if (!isOldSide) append('-', l)
      else if (revert) append('+', l)
      else { ignoredDeletes++; continue }
    }
  }

  if (tail) append(' ', tail)
  return out.join('\n') + '\n'

  function processIndicator(indicatorLine: FlatLine, idx: number, ignoreRemoves: number, ignoreAdds: number, rev: boolean, tailed: boolean): boolean {
    const h = parseHeader(indicatorLine.content || indicatorLine.header || '')
    if (!h) return false
    const oldStart = h.oldStart
    const newStart = h.newStart + ignoreRemoves - ignoreAdds
    let oldCount = 0, newCount = 0
    for (let i = idx + 1; i <= end && i < lines.length; i++) {
      const test = lines[i]
      if (test.kind === 'meta') break
      if (test.kind === 'context') { oldCount++; newCount++ }
      else if (test.kind === 'add') {
        if (i < start) {
          if (rev) { newCount++; oldCount++ }
        } else {
          if (isOldSide) {
            if (rev) { newCount++; oldCount++ }
          } else {
            newCount++
          }
        }
        if (i === end && tailed) { newCount++; oldCount++ }
      } else if (test.kind === 'del') {
        if (i < start) {
          if (!rev) { oldCount++; newCount++ }
        } else {
          if (isOldSide) { oldCount++ }
          else { oldCount++; if (!rev) newCount++ }
        }
        if (i === end && tailed) { oldCount++; newCount++ }
      }
    }
    if (oldCount === 0 && newCount === 0) return false
    out.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`)
    return true
  }
}
