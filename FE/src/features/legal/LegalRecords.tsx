import { PageHeader } from '@/components/ui/layout/page-header'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { Button } from '@/components/ui/actions/button'
import { Download } from 'lucide-react'
import { Toast } from '@/components/ui/feedback/toast'
import { errorToast } from '@/components/ui/feedback/toast-content'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useAuthStore } from '@/features/auth'
import {
  downloadSource,
  type DocumentKey,
  register,
  receipts,
  original,
  type Snapshot,
  type Revision,
} from './api/legal'
const stamp = (v: string) =>
  new Date(v).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })
export function Register({ audit = false }: { audit?: boolean }) {
  const [source, setSource] = useState<'experts' | 'review-cases'>('experts')
  const [page, setPage] = useState(1)
  const scope = useAuthStore((s) => s.sessionScope)
  const q = useQuery({
    queryKey: ['private', 'legal-register', scope, source, page, audit],
    queryFn: async () =>
      audit ? await receipts(page) : await register(source, page),
    retry: false,
    gcTime: 0,
  })
  return (
    <>
      {' '}
      {!audit && (
        <PageHeader
          title="Hợp đồng đã ký"
          actions={
            <CustomSelect
              label="Nguồn hợp đồng"
              className="w-full sm:w-80"
              value={source}
              onChange={(v) => {
                setSource(v as typeof source)
                setPage(1)
              }}
              options={[
                { value: 'experts', label: 'Hợp tác chuyên gia và bảo mật' },
                { value: 'review-cases', label: 'Dịch vụ rà soát hồ sơ thuế' },
              ]}
            />
          }
        />
      )}{' '}
      <section className="paper mt-5 p-5">
        {audit && (
          <h2 className="mb-4 text-lg font-semibold">
            Xác nhận của người dùng
          </h2>
        )}
        {q.isError ? (
          <button className="btn btn-secondary" onClick={() => q.refetch()}>
            Không tải được dữ liệu. Thử lại
          </button>
        ) : q.isLoading ? (
          <p>Đang tải…</p>
        ) : !q.data?.length ? (
          <EmptyState
            appearance="accent"
            title={
              page > 1
                ? 'Trang này không còn bản ghi'
                : audit
                  ? 'Chưa có người dùng xác nhận văn bản'
                  : 'Chưa có hợp đồng nào được ký'
            }
          />
        ) : (
          <div className="overflow-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr>
                  {(audit
                    ? ['Tài khoản', 'Văn bản', 'Ngôn ngữ', 'Xác nhận lúc']
                    : ['Mã hồ sơ', 'Phiên bản gốc', 'Phương thức', 'Ký lúc']
                  ).map((h) => (
                    <th key={h} className="p-3">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {q.data.map((r) => (
                  <tr
                    key={r.id + ('userId' in r ? r.userId : r.version)}
                    className="border-border border-t"
                  >
                    {('kind' in r
                      ? [
                          r.userId,
                          original(r.kind).vi.title + ' · v' + r.version,
                          r.language,
                          stamp(r.acceptedAt!),
                        ]
                      : [
                          r.id,
                          r.otherVersion
                            ? 'Khách ' +
                              r.version +
                              ' · Chuyên gia ' +
                              r.otherVersion
                            : r.version,
                          r.method,
                          stamp(r.signedAt),
                        ]
                    ).map((v, i) => (
                      <td key={i} className="p-3">
                        {i === 1 && 'otherVersion' in r && r.otherVersion ? (
                          <a
                            className="text-accent-text underline"
                            target="_blank"
                            rel="noreferrer"
                            href={
                              '/contract?signed=' +
                              encodeURIComponent(r.version)
                            }
                          >
                            {v}
                          </a>
                        ) : (
                          v
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {(page > 1 || q.data?.length === 30) && (
          <div className="mt-4 flex items-center gap-3">
            <button
              className="btn btn-secondary"
              disabled={page === 1}
              onClick={() => setPage(page - 1)}
            >
              Trước
            </button>
            {page}
            <button
              className="btn btn-secondary"
              disabled={q.data?.length !== 30}
              onClick={() => setPage(page + 1)}
            >
              Sau
            </button>
          </div>
        )}
      </section>
    </>
  )
}
function lines(v: Revision | undefined, lang: 'vi' | 'en') {
  if (!v) return []
  const text = v.copy[lang]
  return [
    text.title,
    text.intro,
    ...text.sections.map((s) => s.title + '\n' + s.body),
  ]
}
export function Records({
  data,
  audit,
  kind,
}: {
  data: Snapshot
  audit: boolean
  kind: DocumentKey
}) {
  const [failed, setFailed] = useState(false)
  const rows = data.versions
  const [left, setLeft] = useState(rows[1]?.id ?? '')
  const [right, setRight] = useState(rows[0]?.id ?? '')
  const [lang, setLang] = useState<'vi' | 'en'>('vi')
  const a = lines(
      rows.find((v) => v.id === left),
      lang
    ),
    b = lines(
      rows.find((v) => v.id === right),
      lang
    )
  const label = (id: string | null) => {
    const v = rows.find((x) => x.id === id)
    return v ? 'v' + v.version : '—'
  }
  return (
    <>
      <section className="paper mt-5 p-5">
        {!rows.length && (
          <EmptyState
            appearance="accent"
            title={
              audit
                ? 'Chưa ghi nhận thay đổi nào'
                : 'Chưa có phiên bản nào được lưu'
            }
          />
        )}
        {rows.map((v) => (
          <div
            key={v.id}
            className="border-border grid gap-2 border-t py-4 text-sm lg:grid-cols-[1fr_2fr_1fr]"
          >
            <div>
              <strong>
                {v.publishedAt ? 'Công bố' : 'Lưu nháp'} · {label(v.previousId)}{' '}
                → v{v.version}
              </strong>
              <p>{stamp(v.createdAt)}</p>
            </div>
            <div className="break-words">
              {!audit &&
                (['vi', 'en'] as const).map((l) =>
                  (l === 'vi' ? v.sourceViId : v.sourceEnId) ? (
                    <Button
                      key={l}
                      size="sm"
                      variant="outline"
                      className="mr-2 mb-2"
                      onClick={() =>
                        downloadSource(kind, v, l).catch(() => setFailed(true))
                      }
                    >
                      <Download size={14} />
                      Word gốc · {l.toUpperCase()}
                    </Button>
                  ) : null
                )}
              <div>{v.reason ?? 'Chưa ghi lý do'}</div>
              {v.appendixTo && <p>Phụ lục của {label(v.appendixTo)}</p>}
              {v.effectiveAt && (
                <p>
                  Hiệu lực {stamp(v.effectiveAt)}{' '}
                  {v.requireAcceptance && '· Cần xác nhận lại'}{' '}
                  {v.feeChange && '· Đổi phí'}
                </p>
              )}
            </div>
            <div className="break-all">
              Người thực hiện
              <br />
              {v.authorId}
            </div>
          </div>
        ))}
      </section>
      {failed && (
        <Toast
          message={errorToast(
            'Không tải được tệp Word. Vui lòng kiểm tra bộ quét.'
          )}
          onDone={() => setFailed(false)}
        />
      )}
      {audit ? (
        <Register audit />
      ) : (
        rows.length > 0 && (
          <section className="paper mt-5 p-5">
            <div className="mb-4 flex flex-wrap items-center gap-4">
              <h2 className="text-lg font-semibold">So sánh nội dung</h2>
              {[left, right].map((id, i) => (
                <CustomSelect
                  key={i}
                  label={i ? 'Bản sau' : 'Bản trước'}
                  className="w-32"
                  value={id}
                  onChange={i ? setRight : setLeft}
                  options={[
                    { value: '', label: 'Trống' },
                    ...rows.map((v) => ({
                      value: v.id,
                      label: 'v' + v.version,
                    })),
                  ]}
                />
              ))}
              <CustomSelect
                label="Ngôn ngữ"
                className="w-40"
                value={lang}
                onChange={setLang}
                options={[
                  { value: 'vi', label: 'Tiếng Việt' },
                  { value: 'en', label: 'English' },
                ]}
              />
            </div>
            {JSON.stringify(a) === JSON.stringify(b) && (
              <p>Nội dung giống nhau.</p>
            )}
            {Array.from(
              { length: Math.max(a.length, b.length) },
              (_, i) =>
                a[i] !== b[i] && (
                  <div
                    className="mb-3 grid gap-3 whitespace-pre-wrap md:grid-cols-2"
                    key={i}
                  >
                    <div className="rounded-lg bg-red-50 p-4 break-words text-red-950">
                      {a[i] ?? '—'}
                    </div>
                    <div className="rounded-lg bg-green-50 p-4 break-words text-green-950">
                      {b[i] ?? '—'}
                    </div>
                  </div>
                )
            )}
          </section>
        )
      )}
    </>
  )
}
