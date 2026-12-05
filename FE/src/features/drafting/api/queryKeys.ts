// Template data never changes after release, so saving or generating leaves it cached
const templateKinds = new Set(['templates', 'template', 'template-file'])

export const draftKeys = {
  scope: (scope: string, scenario: string) =>
    ['drafting', scope, scenario] as const,
  item: (
    scope: string,
    scenario: string,
    kind: string,
    id = '',
    context?: string
  ) => ['drafting', scope, scenario, kind, id, context] as const,
  /** Filter for the drafting data a save or generation can change */
  changed: (scope: string, scenario: string) => ({
    queryKey: ['drafting', scope, scenario] as const,
    predicate: (query: { queryKey: readonly unknown[] }) =>
      !templateKinds.has(String(query.queryKey[3])),
  }),
}
