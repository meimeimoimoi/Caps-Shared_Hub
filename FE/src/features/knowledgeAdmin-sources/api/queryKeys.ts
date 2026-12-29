export const sourcesKeys = {
  overview: ['private', 'knowledge-admin', 'sources'] as const,
  keywords: ['private', 'knowledge-admin', 'sources', 'keywords'] as const,
  search: (keyword: string, page: number) =>
    ['private', 'knowledge-admin', 'vbpl-search-classified', keyword, page] as const,
  run: (id: string) =>
    ['private', 'knowledge-admin', 'sources', 'run', id] as const,
}
