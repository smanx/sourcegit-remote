export interface Repo {
  id: string
  name: string
  path: string
  absPath: string
  branch?: string
  isBare?: boolean
  hasError?: boolean
  error?: string
}

export interface Signature {
  name: string
  email: string
  time: string
}

export interface Ref {
  name: string
  hash: string
  type: string
  isHead?: boolean
}

export interface Commit {
  sha: string
  parents: string[]
  tree?: string
  author: Signature
  committer: Signature
  subject: string
  body?: string
  refs?: Ref[]
  additions?: number
  deletions?: number
}

export interface Branch {
  name: string
  hash: string
  isHead: boolean
  upstream?: string
  ahead?: number
  behind?: number
  pinned?: boolean
}

export interface Worktree {
  path: string
  head: string
  branch: string
  bare: boolean
  detached: boolean
  locked: boolean
}

export interface Tag {
  name: string
  hash: string
  message?: string
  isAnnotated?: boolean
  tagger?: Signature
}

export interface Remote {
  name: string
  url: string
  pushURL?: string
}

export interface StatusEntry {
  path: string
  oldPath?: string
  index: string
  worktree: string
  isSubmodule?: boolean
}

export interface RebaseState {
  type: string
  head?: string
  onto?: string
  stoppedAt?: string
}

export interface Status {
  branch: string
  upstream?: string
  ahead?: number
  behind?: number
  entries: StatusEntry[]
  stashCount?: number
  conflicts?: string[]
  rebase?: RebaseState
}

export interface DiffLine {
  oldLine?: number
  newLine?: number
  kind: 'context' | 'add' | 'del' | 'meta'
  content: string
}

export interface DiffHunk {
  header: string
  lines: DiffLine[]
}

export interface DiffFile {
  path: string
  oldPath?: string
  status: string
  isBinary?: boolean
  oldHash?: string
  newHash?: string
  oldMode?: string
  newMode?: string
  additions?: number
  deletions?: number
  hunks?: DiffHunk[]
  content?: string
}

export interface DiffResult {
  files: DiffFile[]
  truncated?: boolean
}

export interface BlameLine {
  line: number
  sha: string
  author: string
  email?: string
  time?: string
  summary?: string
  content: string
  boundary?: boolean
}

export interface TreeEntry {
  path: string
  name: string
  type: string
  mode: string
  size?: number
  hash: string
}

export interface Stash {
  index: number
  sha: string
  message: string
  time?: string
}

export interface CommitStat {
  path: string
  additions: number
  deletions: number
  status: string
}

export interface ProgressEvent {
  id: string
  type: string
  repoId?: string
  message?: string
  percent?: number
  done?: boolean
  failed?: boolean
}

export interface Preferences {
  language: string
  theme: string
  fontSize: number
  maxHistory: number
  subjectGuideLength: number
  showAvatars: boolean
  gitPath: string
  crlfMode: string
  sslVerify: boolean
  commitTemplate: string
  signCommit: boolean
  gpgFormat: string
  shell: string
  editor: string
  aiEndpoint: string
  aiKey: string
  aiModel: string
  aiPrompt: string
  themeOverrides: string
}

export interface CommitSignInfo {
  verifyResult: string
  signer?: string
  key?: string
}

export interface FileVersion {
  sha: string
  hasParent: boolean
  author: Signature
  subject: string
  status?: string
  path?: string
}

export interface StatisticsAuthor {
  name: string
  email: string
  count: number
}

export interface StatisticsSample {
  label: string
  time: string
  total: number
  user?: number
}

export interface StatisticsReport {
  mode: string
  total: number
  authors: StatisticsAuthor[]
  samples: StatisticsSample[]
  maxValue: number
}

export interface IssueTracker {
  name: string
  regex: string
  url: string
}

export interface Credential {
  id: string
  name: string
  type: string
  username?: string
  hasValue?: boolean
  content?: string
}
