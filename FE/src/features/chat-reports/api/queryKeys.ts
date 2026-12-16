export const chatReportsKeys = {
  all: ['private', 'admin', 'chat-reports'] as const,
  list: (resolved: boolean, reason: string) =>
    [...chatReportsKeys.all, 'list', resolved, reason] as const,
  detail: (id: string) => [...chatReportsKeys.all, 'detail', id] as const,
}
