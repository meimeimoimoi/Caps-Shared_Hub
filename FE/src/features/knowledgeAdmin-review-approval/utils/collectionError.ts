import { ApiError } from '@/lib/api-client'

/** Do not expose raw service exceptions or internal identifiers in the collection UI. */
export function collectionErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.status === 403)
    return 'Bạn không có quyền xem dữ liệu tra cứu AI.'
  if (error instanceof ApiError && error.status === 429)
    return 'Có quá nhiều yêu cầu. Vui lòng chờ một lát rồi thử lại.'
  return 'Dịch vụ tra cứu AI hiện chưa sẵn sàng hoặc kết nối bị gián đoạn. Vui lòng thử lại sau.'
}
