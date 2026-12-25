import { api as client, ApiError } from './api-client'
import { knowledgeErrorText } from './knowledge-errors'

// Knowledge screens show error.message as is, so it is translated here, once for every call
const translated = <F extends (...args: never[]) => Promise<unknown>>(call: F) =>
  ((...args: Parameters<F>) =>
    call(...args).catch((e: unknown) => {
      throw e instanceof ApiError
        ? new ApiError(
            knowledgeErrorText(e.message, e.status, e.code, e.details),
            e.status,
            e.code,
            e.details
          )
        : e
    })) as F

export const api: typeof client = {
  get: translated(client.get),
  post: translated(client.post),
  put: translated(client.put),
  patch: translated(client.patch),
  del: translated(client.del),
}
