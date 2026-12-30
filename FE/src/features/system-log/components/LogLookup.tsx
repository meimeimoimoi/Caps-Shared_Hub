import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Combobox } from '@/components/ui/forms/combobox'
import { hasAnyPermission, Permission, useAuthStore } from '@/features/auth'
import { getUsers } from '@/features/user-management/api/usersApi'
import { useFormatters } from '@/hooks/useFormatters'
import { api } from '@/lib/api-client'
import { logField, logInput } from './LogControls'

type Dispute = {
  reviewCaseId: string
  requesterUserId: string
  requesterEmail: string | null
  dispute: { openedAt: string }
}

export function useLogLookup(
  mode: 'account' | 'case' | 'scope' | 'alert' = 'account',
  scoped = mode === 'scope'
) {
  const { t } = useTranslation('admin')
  const format = useFormatters()
  const user = useAuthStore((s) => s.user)
  const [value, setValue] = useState('')
  const accounts = useQuery({
    queryKey: ['log-directory', user?.id],
    enabled: hasAnyPermission(user, [Permission.UserManage]),
    queryFn: async ({ signal }) =>
      (await getUsers(signal)).map(({ id, name, email, roles }) => ({
        id,
        name,
        email,
        roles,
      })),
    retry: false,
    gcTime: 0,
  })
  const cases = useQuery({
    queryKey: ['log-cases', scoped ? 'scope' : mode, user?.id],
    enabled:
      (mode === 'case' || scoped) &&
      hasAnyPermission(user, [Permission.DisputeResolve]),
    queryFn: async ({ signal }) => {
      const base = '/api/v1/admin/review-cases/disputes'
      const scope = scoped
        ? new Set(
            (
              await api.get<{ data: string[] }>(base + '/audit-scope', {
                signal,
              })
            ).data
          )
        : null
      if (scope?.size === 0) return []
      const lists = await Promise.all(
        (scope ? [false] : [false, true]).map((closed) =>
          api.get<{ data: Dispute[] }>(base, { signal, params: { closed } })
        )
      )
      return lists.flatMap((list) =>
        list.data
          .filter((row) => !scope || scope.has(row.reviewCaseId))
          .map(
            ({ reviewCaseId, requesterUserId, requesterEmail, dispute }) => ({
              id: reviewCaseId,
              requesterUserId,
              requesterEmail,
              openedAt: dispute.openedAt,
            })
          )
      )
    },
    retry: false,
    gcTime: 0,
  })
  const account = (id: string | null, roles = false) => {
    const person = accounts.data?.find((x) => x.id === id)
    if (!person)
      return id && accounts.isLoading
        ? t('sensitiveAudit.loading')
        : t('logLookup.unknown')
    return (
      <span className="grid gap-1">
        <strong className="font-semibold">{person.name}</strong>
        <span className="text-fg-muted">
          {roles && person.roles?.length
            ? person.roles.map((role) => t(`users.role.${role}`)).join(', ')
            : person.email}
        </span>
      </span>
    )
  }
  const people = mode === 'account'
  const records = (cases.data ?? []).map((row) => {
    const person = accounts.data?.find((x) => x.id === row.requesterUserId)
    const name = person?.name ?? ''
    const email = row.requesterEmail ?? person?.email ?? ''
    return {
      id: row.id,
      name,
      email,
      label: [
        name,
        email,
        format.timestamp(
          row.openedAt,
          Intl.DateTimeFormat().resolvedOptions().timeZone,
          { dateStyle: 'short', timeStyle: 'short' }
        ),
      ]
        .filter(Boolean)
        .join(' · '),
    }
  })
  const record = (id: string) =>
    records.find((row) => row.id === id)?.label ??
    t('logLookup.entities.REVIEW_CASE')
  const options = people
    ? (accounts.data ?? []).map((x) => ({
        id: x.id,
        label: x.name + ' · ' + x.email,
        email: x.email,
        name: x.name,
      }))
    : records
  const text = value.trim().toLowerCase()
  const matches = text
    ? options.filter((x) =>
        [x.label, x.email, x.name].some((v) => v.toLowerCase() === text)
      )
    : []
  const id = matches.length === 1 ? matches[0].id : undefined
  const source = people ? accounts : cases
  const field =
    mode === 'alert' ? (
      <span className="py-3">{t('logLookup.alert')}</span>
    ) : (
      <label className={logField}>
        {people ? t('logLookup.account') : t('logLookup.cases')}
        <Combobox
          className={logInput}
          disabled={!people && !options.length}
          menuClassName="sm:min-w-72 [&_li]:wrap-anywhere"
          value={value}
          onChange={setValue}
          options={options.map((x) => x.label)}
          placeholder={
            source.isLoading
              ? t('sensitiveAudit.loading')
              : source.isError || !source.isEnabled
                ? t('logLookup.failed')
                : !people && !options.length
                  ? t('logLookup.none')
                  : people
                    ? t('logLookup.choose')
                    : t('logLookup.findCase')
          }
        />
        {text && !id && (
          <span className="text-danger text-xs">
            {options.some((x) => x.label.toLowerCase().includes(text))
              ? t('systemLog.choose')
              : t('logLookup.missing')}
          </span>
        )}
      </label>
    )
  return {
    roles: (id: string | null) =>
      accounts.data
        ?.find((x) => x.id === id)
        ?.roles?.map((role) => t(`users.role.${role}`))
        .join(', '),
    name: (id: string | null) =>
      accounts.data?.find((x) => x.id === id)?.name ?? account(id),
    cells: (id: string | null, roles = false) => {
      const person = accounts.data?.find((x) => x.id === id)
      return (
        <>
          <td className="min-w-48 font-semibold">
            {roles ? account(id, true) : (person?.name ?? account(id))}
          </td>
          <td className="text-fg-muted">{person?.email ?? '—'}</td>
        </>
      )
    },
    records,
    cases,
    record,
    field,
    account,
    id,
    invalid: !!text && !id,
    clear: () => setValue(''),
  }
}
