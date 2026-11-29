export const sourcesKeys = {
  overview: ['private', 'knowledge-admin', 'sources'] as const,
  keywords: ['private', 'knowledge-admin', 'sources', 'keywords'] as const,
  run: (id: string) =>
    ['private', 'knowledge-admin', 'sources', 'run', id] as const,
}
