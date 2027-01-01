import type { Frequency, RUN_TRIGGER, SOURCE_STATUS } from '../constants'

export interface CollectionSchedule {
  frequency: Frequency
  lastRunAt: string | null
  lastRunOk: boolean
  nextRunAt: string
}

export interface VbplTitle {
  id: string
  title: string
  scope: 'DIRECT' | 'RELATED' | 'OUT_OF_SCOPE'
}

export interface CollectionSource {
  id: string
  name: string
  /** Địa chỉ trang để thu thập; null = chưa cấu hình */
  url: string | null
  /** Phạm vi thu thập; null = chưa cấu hình */
  scope: string | null
  status: keyof typeof SOURCE_STATUS
}

export interface CollectionRun {
  /** Crawl job id; only set by the API */
  id?: string
  at: string
  trigger: keyof typeof RUN_TRIGGER
  /** Người bấm chạy (chỉ có khi chạy thủ công) */
  actor?: string
  /** Only set by the API: RUNNING and FAILED runs have no counts yet */
  status?: 'RUNNING' | 'SUCCEEDED' | 'FAILED'
  /** Current crawler step while RUNNING, the error when FAILED */
  note?: string
  newDocs: number
  /** The crawler does not split new versions from new documents, so the API leaves it out */
  newVersions?: number
  unchanged: number
  /** Số văn bản trích xuất lỗi */
  errors: number
}

/** Dữ liệu form thêm/sửa nguồn */
export type SourceInput = Omit<CollectionSource, 'id'>

/** Toàn bộ dữ liệu màn Nguồn thu thập, lấy trong 1 lần gọi */
export interface CollectionOverview {
  /** null = the server has no periodic schedule yet */
  schedule: CollectionSchedule | null
  sources: CollectionSource[]
  runs: CollectionRun[]
}

/** Body of POST /crawl-jobs: topN newest per document type, or every result with all */
export interface RunInput {
  sources: string[]
  topN?: number
  all?: boolean
  /** Search every keyword of the saved keyword set; topN and all are ignored */
  keywordSet?: boolean
}

/** One group of the crawl keyword set (same fields as a table of crawler/keywords/*.toml) */
export interface KeywordGroup {
  name: string
  enabled: boolean
  terms: string[]
  aliases: string[]
  requireAny: string[]
  /** Empty = the set's default document types */
  docTypes: string[]
}

export interface KeywordSet {
  docTypes: string[]
  groups: KeywordGroup[]
  /** Document numbers fetched for sure */
  seeds: string[]
}

/** GET/PUT /crawl-keywords */
export interface KeywordSetInfo {
  set: KeywordSet
  /** True until an admin saves: the built-in default is shown */
  isDefault: boolean
  searchCount: number
  updatedAt: string | null
}
