import { useEffect, useRef, useState } from 'react'
import { api } from '@/lib/api-client'
import { useAuthStore } from '@/features/auth/store/authStore'

const kinds = [['IDENTITY_FRONT','Mặt trước'], ['IDENTITY_BACK','Mặt sau'], ['PASSPORT','Hộ chiếu']]
type Preview = { version: string; image: string; idleMinutes: number }
type Props = { application: string; review?: boolean }

async function raster(file: File) {
  if (file.size > 5 * 1024 * 1024 || !['image/png','image/jpeg'].includes(file.type)) throw Error()
  const bitmap = await createImageBitmap(file)
  try {
    const scale = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.floor(bitmap.width * scale))
    canvas.height = Math.max(1, Math.floor(bitmap.height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw Error()
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob(b =>
      b && b.size <= 5 * 1024 * 1024 ? resolve(b) : reject(Error()), 'image/png'))
  } finally {
    bitmap.close()
  }
}

export function IdentityPreview({ application, review = false }: Props) {
  const session = useAuthStore(s => s.sessionScope)
  const [kind, setKind] = useState(kinds[0][0])
  const [view, setView] = useState<Preview | null>(null)
  const [pending, setPending] = useState(false)
  const [note, setNote] = useState('')
  const generation = useRef(0)
  const base = review ? '/api/v1/admin/experts/applications/' : '/api/v1/experts/me/application/'
  const url = base + encodeURIComponent(application) + '/identity/' + kind

  useEffect(() => {
    const clear = () => {
      generation.current++
      setView(null)
      setNote('')
      setPending(false)
    }
    clear()
    document.addEventListener('visibilitychange', clear)
    window.addEventListener('pagehide', clear)
    return () => {
      generation.current++
      document.removeEventListener('visibilitychange', clear)
      window.removeEventListener('pagehide', clear)
    }
  }, [url, session])

  useEffect(() => {
    if (!view) return
    const timer = window.setTimeout(() => {
      setView(null)
      setNote('Đã đóng ảnh. Hãy mở lại nếu cần tiếp tục.')
    }, view.idleMinutes * 60_000)
    return () => window.clearTimeout(timer)
  }, [view])

  async function run(action: 'show' | 'upload' | 'remove' | 'verify', file?: File) {
    if (pending) return
    if (action === 'verify' && !window.confirm('Xác nhận đã xác minh và xóa ảnh này?')) return
    const turn = ++generation.current
    setPending(true)
    setNote('')
    setView(null)
    try {
      if (action === 'upload' && file) {
        const image = await raster(file)
        if (turn !== generation.current) return
        await api.put(url, image, { headers: { 'Content-Type': 'image/png' } })
      } else if (action === 'show') {
        const response = review
          ? await api.post<{ data: Preview }>(url + '/preview', {})
          : await api.get<{ data: Preview }>(url)
        if (turn === generation.current) setView(response.data)
        return
      } else if (action === 'remove') {
        await api.del(url)
      } else if (action === 'verify' && view) {
        await api.post(url + '/' + encodeURIComponent(view.version) + '/verify', {})
      }
      if (turn === generation.current) setNote(action === 'upload' ? 'Đã lưu ảnh thử.' : 'Đã xóa ảnh.')
    } catch {
      if (turn === generation.current) setNote('Thao tác chưa hoàn tất. Kiểm tra ảnh, quyền truy cập và dịch vụ quét.')
    } finally {
      if (turn === generation.current) setPending(false)
    }
  }

  return <fieldset disabled={pending} className="my-4 space-y-3 rounded-xl border p-4">
    <legend className="px-1 font-semibold">Giấy tờ định danh · Chỉ dùng ảnh giả</legend>
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <select aria-label="Loại ảnh" value={kind} onChange={e => {setView(null); setKind(e.target.value)}} className="rounded border p-2">
        {kinds.map(([code,label]) => <option key={code} value={code}>{label}</option>)}
      </select>
      {!review && <input aria-label="Chọn ảnh giả" type="file" accept="image/jpeg,image/png" onChange={e => {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (file) void run('upload', file)
      }} />}
      <button type="button" className="btn btn-secondary" onClick={() => view ? setView(null) : void run('show')}>
        {view ? 'Đóng ảnh' : review ? 'Xác thực để xem' : 'Xem trước'}
      </button>
      {!review && <button type="button" className="underline" onClick={() => void run('remove')}>Gỡ ảnh</button>}
      {review && view && <button type="button" className="btn btn-primary" onClick={() => void run('verify')}>Xác nhận và xóa ảnh</button>}
    </div>
    {view && <img className="max-h-96 max-w-full object-contain" alt="Bản xem trước giấy tờ giả" draggable={false}
      src={'data:image/png;base64,' + view.image} />}
    {note && <p role="status">{note}</p>}
  </fieldset>
}
