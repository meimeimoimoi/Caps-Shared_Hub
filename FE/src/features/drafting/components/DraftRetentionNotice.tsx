import { Toast } from '@/components/ui/feedback/toast'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api-client'
import { useAuthStore } from '@/features/auth'

type Window = { expiresAt: string; canRenew: boolean; firstNotice: boolean; lastNotice: boolean }

export function DraftRetentionNotice({ id }: { id: string }) {
  const scope = useAuthStore(s => s.sessionScope)
  const queryKey = ['draft-retention', scope, id]
  const url = '/api/v1/documents/' + encodeURIComponent(id) + '/erasure/draft'
  const client = useQueryClient()
  const query = useQuery({
    queryKey, queryFn: ({ signal }) => api.get<Window>(url, { signal }), retry: false,
  })
  const renew = useMutation({
    mutationFn: () => api.post<Window>(url + '/renew', {}),
    onSuccess: data => {
      client.setQueryData(queryKey, data)
      void client.invalidateQueries({ queryKey: ['retention-notices'] })
    },
  })
  if (!query.data) return null
  const state = query.data
  return <div className="flex flex-wrap items-center gap-3 rounded-lg border p-3 text-sm" role="status">
    <span className={state.lastNotice || state.firstNotice ? 'text-warning' : ''}>
      Hạn lưu bản nháp · {new Date(state.expiresAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}
    </span>
    {state.canRenew && <button type="button" className="btn btn-secondary" disabled={renew.isPending}
      onClick={() => renew.mutate()}>Gia hạn</button>}
    {renew.isError && <Toast message={{ tone: 'error', text: 'Không thể gia hạn. Hãy tải lại để kiểm tra hạn lưu.' }} onDone={() => renew.reset()} />}
  </div>
}
