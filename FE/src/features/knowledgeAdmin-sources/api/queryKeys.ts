export const sourcesKeys = {
  overview: ['private', 'knowledge-admin', 'sources'] as const,
  run: (id: string) => ['private', 'knowledge-admin', 'sources', 'run', id] as const,
}
