// 忠实移植自 SourceGit Models/TextInlineChange.cs —— 行内 Myers 差异高亮。
// 字符按类别分块：Other(0) 单字符、Letter(1) 拉丁/数字、OtherLetter(2) CJK 等无空格语言。

export interface TextRange { start: number; count: number }

interface Chunk { hash: number; start: number; size: number; modified: boolean }
interface EditResult { state: number; deleteStart: number; deleteEnd: number; addStart: number; addEnd: number }

const enum Edit { None, DeletedRight, DeletedLeft, AddedRight, AddedLeft }

function category(ch: string): 0 | 1 | 2 {
  const c = ch.codePointAt(0)!
  if (c >= 0x3040 && c <= 0x30ff) return 2 // 日文假名
  if (c >= 0x3400 && c <= 0x9fff) return 2 // CJK
  if (c >= 0xac00 && c <= 0xd7af) return 2 // 韩文
  if (c >= 0x0600 && c <= 0x06ff) return 2 // 阿拉伯
  if (c >= 0x0590 && c <= 0x05ff) return 2 // 希伯来
  if (c >= 0x0e00 && c <= 0x0e7f) return 2 // 泰文
  if ((c >= 'a'.charCodeAt(0) && c <= 'z'.charCodeAt(0)) ||
      (c >= 'A'.charCodeAt(0) && c <= 'Z'.charCodeAt(0)) ||
      (c >= '0'.charCodeAt(0) && c <= '9'.charCodeAt(0)) ||
      (c >= 0x00c0 && c <= 0x024f) ||
      (c >= 0x0370 && c <= 0x03ff) ||
      (c >= 0x0400 && c <= 0x04ff)) return 1
  return 0
}

function makeChunks(hashes: Map<string, number>, text: string): Chunk[] {
  const chunks: Chunk[] = []
  const n = text.length
  if (n === 0) return chunks
  let start = 0
  let prev = category(text[0])
  const add = (data: string, at: number) => {
    let hash = hashes.get(data)
    if (hash === undefined) { hash = hashes.size; hashes.set(data, hash) }
    chunks.push({ hash, start: at, size: data.length, modified: false })
  }
  for (let i = 1; i < n; i++) {
    const cur = category(text[i])
    if (cur !== prev || cur === 0) { add(text.slice(start, i), start); start = i }
    prev = cur
  }
  if (start < n) add(text.slice(start), start)
  return chunks
}

function checkModifiedEdit(
  co: Chunk[], so: number, eo: number, cn: Chunk[], sn: number, en: number,
  forward: Int32Array, reverse: Int32Array,
): EditResult {
  const lenOld = eo - so, lenNew = en - sn
  const max = lenOld + lenNew + 1
  const half = max >> 1
  const delta = lenOld - lenNew
  const even = delta % 2 === 0
  const rs: EditResult = { state: Edit.None, deleteStart: 0, deleteEnd: 0, addStart: 0, addEnd: 0 }
  forward[1 + half] = 0
  reverse[1 + half] = lenOld + 1

  for (let i = 0; i <= half; i++) {
    for (let j = -i; j <= i; j += 2) {
      const idx = j + half
      let o: number
      if (j === -i || (j !== i && forward[idx - 1] < forward[idx + 1])) {
        o = forward[idx + 1]; rs.state = Edit.AddedRight
      } else {
        o = forward[idx - 1] + 1; rs.state = Edit.DeletedRight
      }
      let n = o - j
      const sx = o, sy = n
      while (o < lenOld && n < lenNew && co[o + so].hash === cn[n + sn].hash) { o++; n++ }
      forward[idx] = o
      if (!even && j - delta >= -i + 1 && j - delta <= i - 1) {
        const ri = (j - delta) + half
        const ro = reverse[ri], rn = ro - j
        if (ro <= o && rn <= n) {
          if (i === 0) rs.state = Edit.None
          else {
            rs.deleteStart = sx + so; rs.deleteEnd = o + so
            rs.addStart = sy + sn; rs.addEnd = n + sn
          }
          return rs
        }
      }
    }
    for (let j = -i; j <= i; j += 2) {
      const idx = j + half
      let o: number
      if (j === -i || (j !== i && reverse[idx + 1] <= reverse[idx - 1])) {
        o = reverse[idx + 1] - 1; rs.state = Edit.DeletedLeft
      } else {
        o = reverse[idx - 1]; rs.state = Edit.AddedLeft
      }
      let n = o - (j + delta)
      const ex = o, ey = n
      while (o > 0 && n > 0 && co[so + o - 1].hash === cn[sn + n - 1].hash) { o--; n-- }
      reverse[idx] = o
      if (even && j + delta >= -i && j + delta <= i) {
        const fi = (j + delta) + half
        const fo = forward[fi], fn = fo - (j + delta)
        if (fo >= o && fn >= n) {
          if (i === 0) rs.state = Edit.None
          else {
            rs.deleteStart = o + so; rs.deleteEnd = ex + so
            rs.addStart = n + sn; rs.addEnd = ey + sn
          }
          return rs
        }
      }
    }
  }
  rs.state = Edit.None
  return rs
}

function checkModified(
  co: Chunk[], so: number, eo: number, cn: Chunk[], sn: number, en: number,
  forward: Int32Array, reverse: Int32Array,
): void {
  while (so < eo && sn < en && co[so].hash === cn[sn].hash) { so++; sn++ }
  while (so < eo && sn < en && co[eo - 1].hash === cn[en - 1].hash) { eo--; en-- }
  const lo = eo - so, ln = en - sn
  if (lo > 0 && ln > 0) {
    const rs = checkModifiedEdit(co, so, eo, cn, sn, en, forward, reverse)
    if (rs.state === Edit.None) return
    if (rs.state === Edit.DeletedRight && rs.deleteStart - 1 > so) co[--rs.deleteStart].modified = true
    else if (rs.state === Edit.DeletedLeft && rs.deleteEnd < eo) co[rs.deleteEnd++].modified = true
    else if (rs.state === Edit.AddedRight && rs.addStart - 1 > sn) cn[--rs.addStart].modified = true
    else if (rs.state === Edit.AddedLeft && rs.addEnd < en) cn[rs.addEnd++].modified = true
    checkModified(co, so, rs.deleteStart, cn, sn, rs.addStart, forward, reverse)
    checkModified(co, rs.deleteEnd, eo, cn, rs.addEnd, en, forward, reverse)
  } else if (lo > 0) {
    for (let i = so; i < eo; i++) co[i].modified = true
  } else if (ln > 0) {
    for (let i = sn; i < en; i++) cn[i].modified = true
  }
}

export interface InlineChange {
  deletedStart: number
  deletedCount: number
  addedStart: number
  addedCount: number
}

/** 返回两个字符串之间的行内差异范围（字符索引），同时给出删除侧与新增侧。 */
export function inlineCompare(oldValue: string, newValue: string): InlineChange[] {
  const hashes = new Map<string, number>()
  const co = makeChunks(hashes, oldValue)
  const cn = makeChunks(hashes, newValue)
  const sizeOld = co.length, sizeNew = cn.length
  const max = sizeOld + sizeNew + 2
  const forward = new Int32Array(max), reverse = new Int32Array(max)
  checkModified(co, 0, sizeOld, cn, 0, sizeNew, forward, reverse)

  const ret: InlineChange[] = []
  let po = 0, pn = 0
  let last: InlineChange | null = null
  do {
    while (po < sizeOld && pn < sizeNew && !co[po].modified && !cn[pn].modified) { po++; pn++ }
    const bo = po, bn = pn
    let countOld = 0, countNew = 0
    for (; po < sizeOld && co[po].modified; po++) countOld += co[po].size
    for (; pn < sizeNew && cn[pn].modified; pn++) countNew += cn[pn].size
    if (countOld + countNew === 0) continue
    const diff: InlineChange = {
      deletedStart: countOld > 0 ? co[bo].start : 0,
      deletedCount: countOld,
      addedStart: countNew > 0 ? cn[bn].start : 0,
      addedCount: countNew,
    }
    if (last !== null) {
      const midOld = diff.deletedStart - last.deletedStart - last.deletedCount
      const midNew = diff.addedStart - last.addedStart - last.addedCount
      if (midOld === 1 && midNew === 1) {
        last.deletedCount += 1 + countOld
        last.addedCount += 1 + countNew
        continue
      }
    }
    last = diff
    ret.push(diff)
  } while (po < sizeOld && pn < sizeNew)
  return ret
}
