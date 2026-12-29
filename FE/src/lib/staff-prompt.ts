import { create } from 'zustand'
import { currentEpoch } from './access-token'

type Prompt = {
  action?: string
  answer: (accepted: boolean) => void
}

export const useStaffPrompt = create<{
  prompt: Prompt | null
  deferred: number | null
  register: boolean
  devicePrompts: number
}>(() => ({ prompt: null, deferred: null, register: false, devicePrompts: 0 }))

export async function waitForDevice<T>(request: () => Promise<T>) {
  useStaffPrompt.setState((s) => ({ devicePrompts: s.devicePrompts + 1 }))
  try {
    return await request()
  } finally {
    useStaffPrompt.setState((s) => ({ devicePrompts: s.devicePrompts - 1 }))
  }
}

export function requestStaffConfirmation(action?: string) {
  const epoch = currentEpoch()
  const { prompt, deferred } = useStaffPrompt.getState()
  // Background retries must not reopen a dismissed prompt or replace a pending action.
  if (prompt || (!action && deferred === epoch)) return Promise.resolve(false)
  return new Promise<boolean>((resolve) => {
    const next: Prompt = {
      action,
      answer(accepted) {
        if (useStaffPrompt.getState().prompt !== next) return
        useStaffPrompt.setState({
          prompt: null,
          deferred: action ? deferred : epoch,
        })
        resolve(accepted && epoch === currentEpoch())
      },
    }
    useStaffPrompt.setState({ prompt: next })
  })
}
