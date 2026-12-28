import { ApiError } from '@/lib/api-client'
import { i18n } from '@/lib/i18n'

/** Wording of a refused field action; codes without one read as a general failure */
export function fieldErrorText(error: unknown): string {
  const key = `errors.${error instanceof ApiError ? error.code : ''}`
  // The app's missing-key handler ignores defaultValue, so check the key first
  return i18n.t((i18n.exists(key, { ns: 'expertFields' }) ? key : 'errors.failed') as never, {
    ns: 'expertFields',
  }) as string
}
