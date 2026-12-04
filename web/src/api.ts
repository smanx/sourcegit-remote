import type {
  BlameLine, Branch, Commit, CommitSignInfo, CommitStat, Credential, DiffResult, FileVersion,
  IssueTracker, Preferences, ProgressEvent, Ref, Remote, Repo, Stash, StatisticsReport, Status, Tag, TreeEntry,
} from './types'

function csrf(): string {
  const m = document.cookie.match(/(?:^|;\s*)sg_csrf=([^;]*)/)
  return m ? decodeURIComponent(m[1]) : ''
}

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method || 'GET').toUpperCase()
  const headers: Record<string, string> = { ...(init.headers as Record<string, string> || {}) }
  if (method !== 'GET' && method !== 'HEAD') {
    headers['Content-Type'] = 'application/json'
    headers['X-CSRF-Token'] = csrf()
  }
  const res = await fetch(path, { ...init, method, headers, credentials: 'same-origin' })
  if (!res.ok) {
    let msg = `HTTP ${res.status}`
    try {
      const body = await res.json()
      msg = body.error || msg
      if (body.details) msg += '\n' + body.details
    } catch { /* ignore */ }
    throw new ApiError(msg, res.status)
  }
  if (res.status === 204) return undefined as T
  const ct = res.headers.get('content-type') || ''
  if (ct.includes('application/json')) return res.json() as Promise<T>
  return res.text() as unknown as Promise<T>
}

function body(v: unknown): string {
  return JSON.stringify(v)
}

export const api = {
  me: () => request<{ authRequired: boolean; user: string; gitVersion: string }>('/api/me'),
  login: (password: string) => request<{ ok: boolean }>('/api/login', { method: 'POST', body: body({ password }) }),
  logout: () => request<{ ok: boolean }>('/api/logout', { method: 'POST' }),
  version: () => request<{ version: string; git: string }>('/api/version'),
  initRepo: (path: string, bare = false) => request<{ path: string }>('/api/init', { method: 'POST', body: body({ path, bare }) }),
  globalConfig: () => request<Record<string, string>>('/api/config/global'),
  setGlobalConfig: (key: string, value: string) => request<{ ok: boolean }>('/api/config/global', { method: 'PUT', body: body({ key, value }) }),
  gc: (id: string) => request(`/api/repos/${id}/gc`, { method: 'POST' }),
  removeFiles: (id: string, files: string[], cached = false) => request(`/api/repos/${id}/remove`, { method: 'POST', body: body({ files, cached }) }),
  moveFile: (id: string, oldPath: string, newPath: string, force = false) => request(`/api/repos/${id}/move`, { method: 'POST', body: body({ old: oldPath, new: newPath, force }) }),
  restoreFromRev: (id: string, rev: string, files: string[]) => request(`/api/repos/${id}/restore-rev`, { method: 'POST', body: body({ rev, files }) }),
  mergeBase: (id: string, rev1: string, rev2: string) => request<{ sha: string }>(`/api/repos/${id}/merge-base?rev1=${encodeURIComponent(rev1)}&rev2=${encodeURIComponent(rev2)}`),
  isAncestor: (id: string, rev1: string, rev2: string) => request<{ result: boolean }>(`/api/repos/${id}/is-ancestor?rev1=${encodeURIComponent(rev1)}&rev2=${encodeURIComponent(rev2)}`),
  branchExists: (id: string, remote: string, branch: string) => request<{ exists: boolean }>(`/api/repos/${id}/branch-exists?remote=${encodeURIComponent(remote)}&branch=${encodeURIComponent(branch)}`),
  authors: (id: string) => request<string[]>(`/api/repos/${id}/authors`),
  addToGitignore: (id: string, patterns: string[], localOnly = false) => request(`/api/repos/${id}/gitignore`, { method: 'POST', body: body({ patterns, localOnly }) }),

  repos: () => request<Repo[]>('/api/repos'),
  addRepo: (path: string, name?: string) => request<Repo>('/api/repos', { method: 'POST', body: body({ path, name }) }),
  cloneRepo: (req: { url: string; target: string; name?: string; branch?: string; depth?: number; recursive?: boolean }) =>
    request<Repo>('/api/repos/clone', { method: 'POST', body: body(req) }),
  removeRepo: (id: string) => request<void>(`/api/repos/${id}`, { method: 'DELETE' }),
  browseFS: (path?: string) => request<{ path: string; parent: string; items: { name: string; path: string; dir: boolean; repo: boolean }[] }>(
    `/api/fs?path=${encodeURIComponent(path || '')}`),
  prUrl: (url: string, branch: string) => request<{ url: string }>(
    `/api/pr-url?url=${encodeURIComponent(url)}&branch=${encodeURIComponent(branch)}`),

  status: (id: string) => request<Status>(`/api/repos/${id}/status`),
  log: (id: string, params: { rev?: string; limit?: number; offset?: number; all?: boolean; firstParent?: boolean; paths?: string[] }) => {
    const q = new URLSearchParams()
    if (params.rev) q.set('rev', params.rev)
    if (params.limit) q.set('limit', String(params.limit))
    if (params.offset) q.set('offset', String(params.offset))
    if (params.all) q.set('all', '1')
    if (params.firstParent) q.set('firstParent', '1')
    params.paths?.forEach(p => q.append('path', p))
    return request<Commit[]>(`/api/repos/${id}/log?${q}`)
  },
  commitDetail: (id: string, sha: string) => request<{ commit: Commit; stats: CommitStat[] }>(`/api/repos/${id}/commits/${sha}`),
  search: (id: string, method: string, q: string, limit = 200) =>
    request<Commit[]>(`/api/repos/${id}/search?method=${encodeURIComponent(method)}&q=${encodeURIComponent(q)}&limit=${limit}`),
  signature: (id: string, sha: string) => request<CommitSignInfo>(`/api/repos/${id}/commits/${sha}/signature`),
  refsContains: (id: string, sha: string) => request<Ref[]>(`/api/repos/${id}/refs/contains?sha=${encodeURIComponent(sha)}`),
  fileHistory: (id: string, path: string, rev?: string) =>
    request<FileVersion[]>(`/api/repos/${id}/file/history?path=${encodeURIComponent(path)}&rev=${encodeURIComponent(rev || '')}`),
  dirHistory: (id: string, dir: string) =>
    request<Commit[]>(`/api/repos/${id}/dir/history?path=${encodeURIComponent(dir)}`),
  bisectState: (id: string) => request<{ state: string; head: string }>(`/api/repos/${id}/bisect/state`),
  issueTrackers: (id: string) => request<IssueTracker[]>(`/api/repos/${id}/issuetrackers`),
  statistics: (id: string, mode: string, branch?: string, author?: string) =>
    request<StatisticsReport>(`/api/repos/${id}/statistics?mode=${mode}&branch=${encodeURIComponent(branch || '')}&author=${encodeURIComponent(author || '')}`),
  compareChanges: (id: string, base: string, to: string, path?: string) =>
    request<{ path: string; oldPath?: string; index: string; status: string }[]>(
      `/api/repos/${id}/compare?base=${encodeURIComponent(base)}&to=${encodeURIComponent(to)}&path=${encodeURIComponent(path || '')}`),
  compareCommits: (id: string, base: string, to: string) =>
    request<{ leftOnly: Commit[]; rightOnly: Commit[] }>(
      `/api/repos/${id}/compare/commits?base=${encodeURIComponent(base)}&to=${encodeURIComponent(to)}`),
  diff: (id: string, params: { kind: string; rev?: string; rev2?: string; paths?: string[]; context?: number }) => {
    const q = new URLSearchParams({ kind: params.kind })
    if (params.rev) q.set('rev', params.rev)
    if (params.rev2) q.set('rev2', params.rev2)
    if (params.context) q.set('context', String(params.context))
    params.paths?.forEach(p => q.append('path', p))
    return request<DiffResult>(`/api/repos/${id}/diff?${q}`)
  },
  blame: (id: string, path: string, rev?: string, ignoreWhitespace = false) =>
    request<BlameLine[]>(`/api/repos/${id}/blame?path=${encodeURIComponent(path)}&rev=${encodeURIComponent(rev || '')}&ignoreWhitespace=${ignoreWhitespace ? 1 : 0}`),
  branches: (id: string) => request<Branch[]>(`/api/repos/${id}/branches`),
  tags: (id: string) => request<Tag[]>(`/api/repos/${id}/tags`),
  remotes: (id: string) => request<Remote[]>(`/api/repos/${id}/remotes`),
  stashes: (id: string) => request<Stash[]>(`/api/repos/${id}/stashes`),
  submodules: (id: string) => request<{ name: string; path: string; url: string; hash: string; status: string }[]>(`/api/repos/${id}/submodules`),
  tree: (id: string, rev?: string, prefix?: string) =>
    request<TreeEntry[]>(`/api/repos/${id}/tree?rev=${encodeURIComponent(rev || '')}&path=${encodeURIComponent(prefix || '')}`),
  file: async (id: string, rev: string, path: string) =>
    request<string>(`/api/repos/${id}/file?rev=${encodeURIComponent(rev)}&path=${encodeURIComponent(path)}`),
  fileBlob: (id: string, rev: string, path: string) =>
    `/api/repos/${id}/file?rev=${encodeURIComponent(rev)}&path=${encodeURIComponent(path)}`,

  applyPatch: (id: string, patch: string, reverse: boolean, ignoreWhitespace: boolean) =>
    request(`/api/repos/${id}/apply`, { method: 'POST', body: body({ patch, reverse, ignoreWhitespace }) }),
  stage: (id: string, files: string[]) => request(`/api/repos/${id}/stage`, { method: 'POST', body: body({ files }) }),
  unstage: (id: string, files: string[]) => request(`/api/repos/${id}/unstage`, { method: 'POST', body: body({ files }) }),
  discard: (id: string, files: string[]) => request(`/api/repos/${id}/discard`, { method: 'POST', body: body({ files }) }),
  commit: (id: string, message: string, amend = false, stageAll = false, opts?: { signOff?: boolean; noVerify?: boolean; resetAuthor?: boolean }) =>
    request<{ sha: string }>(`/api/repos/${id}/commit`, { method: 'POST', body: body({ message, amend, stageAll, ...opts }) }),
  fetch: (id: string, req: { remote?: string; prune?: boolean; all?: boolean }) =>
    request(`/api/repos/${id}/fetch`, { method: 'POST', body: body(req) }),
  pull: (id: string, req: { remote?: string; branch?: string; rebase?: boolean }) =>
    request(`/api/repos/${id}/pull`, { method: 'POST', body: body(req) }),
  push: (id: string, req: { remote?: string; branch?: string; force?: boolean; forceWithLease?: boolean; delete?: boolean; tags?: boolean }) =>
    request(`/api/repos/${id}/push`, { method: 'POST', body: body(req) }),
  checkout: (id: string, ref: string, force = false) =>
    request(`/api/repos/${id}/checkout`, { method: 'POST', body: body({ ref, force }) }),
  createBranch: (id: string, name: string, startPoint?: string, checkout = false) =>
    request(`/api/repos/${id}/branches`, { method: 'POST', body: body({ name, startPoint, checkout }) }),
  renameBranch: (id: string, oldName: string, newName: string) =>
    request(`/api/repos/${id}/branches/rename`, { method: 'POST', body: body({ oldName, newName }) }),
  setUpstream: (id: string, name: string, upstream: string) =>
    request(`/api/repos/${id}/branches/upstream`, { method: 'POST', body: body({ name, upstream }) }),
  remoteAdd: (id: string, name: string, url: string) =>
    request(`/api/repos/${id}/remotes`, { method: 'POST', body: body({ name, url }) }),
  remoteRemove: (id: string, name: string) => request(`/api/repos/${id}/remotes?name=${encodeURIComponent(name)}`, { method: 'DELETE' }),
  remoteRename: (id: string, name: string, newName: string) =>
    request(`/api/repos/${id}/remotes`, { method: 'PUT', body: body({ name, newName }) }),
  remotePrune: (id: string, name: string) => request(`/api/repos/${id}/remotes/prune?name=${encodeURIComponent(name)}`, { method: 'POST' }),
  remoteSetURL: (id: string, name: string, url: string, push = false, del = false) =>
    request(`/api/repos/${id}/remotes/url`, { method: 'PATCH', body: body({ name, url, push, delete: del }) }),
  submoduleAdd: (id: string, url: string, path: string, branch?: string) =>
    request(`/api/repos/${id}/submodules/add`, { method: 'POST', body: body({ name: path, url, path, branch }) }),
  submoduleRemove: (id: string, name: string) => request(`/api/repos/${id}/submodules?name=${encodeURIComponent(name)}`, { method: 'DELETE' }),
  submoduleSetURL: (id: string, name: string, url: string) =>
    request(`/api/repos/${id}/submodules/url`, { method: 'PATCH', body: body({ name, url }) }),
  submoduleDeinit: (id: string, name: string, force = false) => request(`/api/repos/${id}/submodules/deinit?name=${encodeURIComponent(name)}&force=${force ? 1 : 0}`, { method: 'POST' }),
  submoduleSetBranch: (id: string, name: string, branch: string) =>
    request(`/api/repos/${id}/submodules/branch`, { method: 'PATCH', body: body({ name, branch }) }),
  worktrees: (id: string) => request<{ path: string; head: string; branch: string; bare: boolean; detached: boolean; locked: boolean }[]>(`/api/repos/${id}/worktrees`),
  worktreeAdd: (id: string, path: string, branch?: string, force = false) =>
    request(`/api/repos/${id}/worktrees`, { method: 'POST', body: body({ path, branch, force }) }),
  worktreeRemove: (id: string, path: string, force = false) => request(`/api/repos/${id}/worktrees?path=${encodeURIComponent(path)}&force=${force ? 1 : 0}`, { method: 'DELETE' }),
  worktreePrune: (id: string) => request(`/api/repos/${id}/worktrees/prune`, { method: 'POST' }),
  worktreeLock: (id: string, path: string, lock: boolean) => request(`/api/repos/${id}/worktrees/lock?path=${encodeURIComponent(path)}&lock=${lock ? 1 : 0}`, { method: 'POST' }),
  getSettings: (id: string) => request<{ defaultRemote: string; preferredMergeMode: string }>(`/api/repos/${id}/settings`),
  putSettings: (id: string, settings: { defaultRemote: string; preferredMergeMode: string }) =>
    request(`/api/repos/${id}/settings`, { method: 'PUT', body: body(settings) }),
  deleteBranch: (id: string, name: string, force = false) =>
    request(`/api/repos/${id}/branches?name=${encodeURIComponent(name)}&force=${force ? 1 : 0}`, { method: 'DELETE' }),
  createTag: (id: string, name: string, target?: string, message?: string, annotated = false) =>
    request(`/api/repos/${id}/tags`, { method: 'POST', body: body({ name, target, message, annotated }) }),
  deleteTag: (id: string, name: string) => request(`/api/repos/${id}/tags?name=${encodeURIComponent(name)}`, { method: 'DELETE' }),
  stash: (id: string, message: string, includeUntracked = false, files?: string[]) =>
    request(`/api/repos/${id}/stash`, { method: 'POST', body: body({ message, includeUntracked, files }) }),
  stashApply: (id: string, index: number, pop: boolean) =>
    request(`/api/repos/${id}/stash/apply?pop=${pop ? 1 : 0}`, { method: 'POST', body: body({ index }) }),
  stashDrop: (id: string, index: number) => request(`/api/repos/${id}/stash?index=${index}`, { method: 'DELETE' }),
  merge: (id: string, ref: string, noFF = false, squash = false) =>
    request<{ output: string }>(`/api/repos/${id}/merge`, { method: 'POST', body: body({ ref, noFF, squash }) }),
  mergeAbort: (id: string) => request(`/api/repos/${id}/merge/abort`, { method: 'POST' }),
  mergeContinue: (id: string) => request(`/api/repos/${id}/merge/continue`, { method: 'POST' }),
  cherryPick: (id: string, sha: string, noCommit = false) =>
    request<{ output: string }>(`/api/repos/${id}/cherry-pick`, { method: 'POST', body: body({ sha, noCommit }) }),
  revert: (id: string, sha: string, noCommit = false, mainline = 1) =>
    request<{ output: string }>(`/api/repos/${id}/revert`, { method: 'POST', body: body({ sha, noCommit, mainline }) }),
  sequence: (id: string, kind: string, action: string) =>
    request(`/api/repos/${id}/sequence`, { method: 'POST', body: body({ kind, action }) }),
  reset: (id: string, rev: string, mode: string) =>
    request(`/api/repos/${id}/reset`, { method: 'POST', body: body({ rev, mode }) }),
  rebase: (id: string, onto: string, branch?: string) =>
    request<{ output: string }>(`/api/repos/${id}/rebase`, { method: 'POST', body: body({ onto, branch }) }),
  rebaseTodoList: (id: string, onto: string) =>
    request<Commit[]>(`/api/repos/${id}/rebase/todo?onto=${encodeURIComponent(onto)}`),
  interactiveRebase: (id: string, onto: string, items: { action: string; sha: string; message: string }[]) =>
    request<{ output: string }>(`/api/repos/${id}/rebase/interactive`, { method: 'POST', body: body({ onto, items }) }),
  rebaseAction: (id: string, action: string) => request(`/api/repos/${id}/rebase/action?action=${action}`, { method: 'POST' }),
  clean: (id: string, directories: boolean, force: boolean) =>
    request(`/api/repos/${id}/clean`, { method: 'POST', body: body({ directories, force }) }),
  submoduleUpdate: (id: string, recursive: boolean, init: boolean) =>
    request(`/api/repos/${id}/submodules/update?recursive=${recursive ? 1 : 0}&init=${init ? 1 : 0}`, { method: 'POST' }),

  credentials: () => request<Credential[]>('/api/credentials'),
  saveCredential: (c: Credential) => request('/api/credentials', { method: 'POST', body: body(c) }),
  removeCredential: (id: string) => request(`/api/credentials/${id}`, { method: 'DELETE' }),
  audit: () => request<{ time: string; action: string; target: string; detail: string; user: string }[]>('/api/audit'),
  preferences: () => request<Preferences>('/api/preferences'),
  savePreferences: (p: Preferences) => request('/api/preferences', { method: 'PUT', body: body(p) }),
  aiCommitMessage: (diff: string, repoId?: string, changes?: string) => request<{ message: string }>('/api/ai/commit-message', { method: 'POST', body: body({ diff, repoId, changes }) }),
  am: (id: string, req: any) => request(`/api/repos/${id}/am`, { method: 'POST', body: body(req) }),
  formatPatch: (id: string, rev: string, output: string) => request(`/api/repos/${id}/format-patch`, { method: 'POST', body: body({ rev, value: output }) }),
  savePatch: (id: string, output: string, staged: boolean, paths?: string[]) => request(`/api/repos/${id}/save-patch`, { method: 'POST', body: body({ value: output, action: staged ? 'staged' : 'unstaged', paths }) }),
  saveStashPatch: (id: string, index: number, output: string) => request(`/api/repos/${id}/save-stash-patch`, { method: 'POST', body: body({ index, value: output }) }),
  archive: (id: string, rev: string, output: string, format = 'zip') => request(`/api/repos/${id}/archive`, { method: 'POST', body: body({ rev, value: output, extra: format }) }),
  bisect: (id: string, action: string) => request<{ output: string }>(`/api/repos/${id}/bisect`, { method: 'POST', body: body({ action }) }),
  config: (id: string) => request<Record<string, string>>(`/api/repos/${id}/config`),
  setConfig: (id: string, key: string, value: string) => request(`/api/repos/${id}/config`, { method: 'PUT', body: body({ key, value }) }),
  assumeUnchanged: (id: string, file: string, assume: boolean) => request(`/api/repos/${id}/assume-unchanged`, { method: 'POST', body: body({ file, assume }) }),
  assumeUnchangedFiles: (id: string) => request<string[]>(`/api/repos/${id}/assume-unchanged`),
  lfs: (id: string, action: string, extra?: string, value?: string) => request(`/api/repos/${id}/lfs`, { method: 'POST', body: body({ action, extra, value }) }),
  mergeTree: (id: string, ours: string, theirs: string) => request<{ code: number; output: string }>(`/api/repos/${id}/merge-tree`, { method: 'POST', body: body({ ours, theirs }) }),
  replay: (id: string, onto: string, revisions: string) => request<{ output: string }>(`/api/repos/${id}/replay`, { method: 'POST', body: body({ value: onto, rev: revisions }) }),
  gitflowConfig: (id: string) => request<Record<string, string>>(`/api/repos/${id}/gitflow`),
  gitflowInit: (id: string, cfg: any) => request(`/api/repos/${id}/gitflow/init`, { method: 'POST', body: body(cfg) }),
  gitflowAction: (id: string, req: any) => request(`/api/repos/${id}/gitflow/action`, { method: 'POST', body: body(req) }),
  fetchInto: (id: string, remote: string, remoteBranch: string, localBranch: string) =>
    request(`/api/repos/${id}/fetch-into`, { method: 'POST', body: body({ remote, remoteBranch, localBranch }) }),
  checkoutDetach: (id: string, sha: string, force = false) =>
    request(`/api/repos/${id}/checkout/detach`, { method: 'POST', body: body({ value: sha, force }) }),
  checkoutSide: (id: string, files: string[], ours: boolean) =>
    request(`/api/repos/${id}/checkout/side`, { method: 'POST', body: body({ files, ours }) }),
  stashBranch: (id: string, name: string, index: number) =>
    request(`/api/repos/${id}/stash/branch`, { method: 'POST', body: body({ name, index }) }),
  stashClear: (id: string) => request(`/api/repos/${id}/stash/clear`, { method: 'DELETE' }),
  pushTags: (id: string, remote = 'origin') => request(`/api/repos/${id}/push/tags?remote=${encodeURIComponent(remote)}`, { method: 'POST' }),
  deleteRemoteBranch: (id: string, remote: string, branch: string) =>
    request(`/api/repos/${id}/remote-branch?remote=${encodeURIComponent(remote)}&branch=${encodeURIComponent(branch)}`, { method: 'DELETE' }),
}

export function connectWS(onEvent: (e: ProgressEvent) => void): () => void {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:'
  const ws = new WebSocket(`${proto}//${location.host}/ws/events`)
  ws.onmessage = (ev) => {
    try { onEvent(JSON.parse(ev.data)) } catch { /* ignore */ }
  }
  return () => ws.close()
}
