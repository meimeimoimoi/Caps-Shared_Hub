import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  changeServiceAccess,
  decideCompetency,
  decideFinalApproval,
  getQualificationDetail,
} from '../api/qualificationApi'
import { adminKeys } from '../api/queryKeys'
import { isClaimConflict } from './useReviewClaim'
import { COMPETENCY_CODES } from '../constants'
import type {
  CompetencyAssessment,
  CompetencyResult,
  FinalApprovalDecision,
  QualificationScope,
  ServiceAccessAction,
} from '../types'
import { competencyOutcome } from '../utils/applications'

/** Every competency needs a note; PASS and FAIL must also cite a file */
export const isComplete = (a: CompetencyAssessment) =>
  !!a.result &&
  !!a.note.trim() &&
  (a.result === 'NEED_MORE_INFORMATION' || a.evidenceIds.length > 0)

export function useQualificationReview(
  id: string,
  scope: QualificationScope,
  canRead: boolean
) {
  const qc = useQueryClient()
  const detailQuery = useQuery({
    queryKey: adminKeys.qualification(scope, id),
    enabled: canRead,
    queryFn: ({ signal }) => getQualificationDetail(scope, id, signal),
  })
  const detail = canRead && !detailQuery.error ? detailQuery.data ?? undefined : undefined

  // Only the reviewer's edits. A first review starts empty (no auto-pass, BR-E08); a re-review after more
  // information keeps what a reviewer already passed (result, note, cited files), like Gate 1, so only the
  // competencies sent back are judged again
  const [edits, setEdits] = useState<
    Record<string, Partial<CompetencyAssessment>>
  >({})
  const assessments: CompetencyAssessment[] = COMPETENCY_CODES.map((code) => {
    const previous = detail?.competencies.find((c) => c.code === code)
    const passed = previous?.result === 'PASS'
    return {
      code,
      result: passed ? previous.result : '',
      note: passed ? previous.note : '',
      evidenceIds: passed ? previous.evidenceIds : [],
      ...edits[code],
    }
  })
  const remaining = assessments.filter((a) => !isComplete(a)).length
  const outcome = competencyOutcome(assessments.map((a) => a.result))

  const update = (code: string, change: Partial<CompetencyAssessment>) =>
    setEdits((e) => ({ ...e, [code]: { ...e[code], ...change } }))

  const toggleEvidence = (code: string, evidenceId: string) => {
    const current =
      assessments.find((a) => a.code === code)?.evidenceIds ?? []
    update(code, {
      evidenceIds: current.includes(evidenceId)
        ? current.filter((x) => x !== evidenceId)
        : [...current, evidenceId],
    })
  }

  const decision = useMutation({
    mutationFn: (note: string) =>
      decideCompetency(id, {
        competencies: assessments.map((a) => ({
          code: a.code,
          result: a.result as CompetencyResult,
          note: a.note.trim(),
          evidenceIds: a.evidenceIds,
        })),
        note: note.trim() || null,
      }),
    onSuccess: async (updated) => {
      qc.setQueryData(adminKeys.qualification(scope, id), updated)
      setEdits({})
      await qc.invalidateQueries({ queryKey: adminKeys.qualifications(scope) })
      await qc.invalidateQueries({ queryKey: adminKeys.queueAll() })
    await qc.invalidateQueries({ queryKey: adminKeys.reviewPreview('GATE_2', id) })
    },
    // The claim expired or moved to another reviewer: reload to show who holds it now
    onError: (e: unknown) => {
      if (isClaimConflict(e)) void qc.invalidateQueries({ queryKey: adminKeys.qualification(scope, id) })
    },
  })

  const finalApproval = useMutation({
    mutationFn: (input: { decision: FinalApprovalDecision; note: string }) =>
      decideFinalApproval(id, {
        decision: input.decision,
        note: input.note.trim() || null,
      }),
    onSuccess: async (updated) => {
      qc.setQueryData(adminKeys.qualification(scope, id), updated)
      await qc.invalidateQueries({ queryKey: adminKeys.qualifications(scope) })
      await qc.invalidateQueries({ queryKey: adminKeys.queueAll() })
    await qc.invalidateQueries({ queryKey: adminKeys.reviewPreview('GATE_2', id) })
    },
  })

  const access = useMutation({
    mutationFn: (input: { action: ServiceAccessAction; note: string }) =>
      changeServiceAccess(id, {
        action: input.action,
        note: input.note.trim() || null,
      }),
    onSuccess: async (updated) => {
      qc.setQueryData(adminKeys.qualification(scope, id), updated)
      await qc.invalidateQueries({ queryKey: adminKeys.qualifications(scope) })
      await qc.invalidateQueries({ queryKey: adminKeys.queueAll() })
    await qc.invalidateQueries({ queryKey: adminKeys.reviewPreview('GATE_2', id) })
    },
  })

  return {
    isLoading: detailQuery.isLoading,
    error: detailQuery.error,
    detail,
    /** The reviewer changed something that is not sent yet */
    dirty: Object.keys(edits).length > 0,
    assessments,
    setResult: (code: string, result: CompetencyResult) =>
      update(code, { result }),
    setNote: (code: string, note: string) => update(code, { note }),
    toggleEvidence,
    remaining,
    outcome,
    canDecide: !!detail?.canDecide && remaining === 0 && !decision.isPending,
    decide: (note = '') => decision.mutateAsync(note),
    deciding: decision.isPending,
    approve: (decision: FinalApprovalDecision, note: string) =>
      finalApproval.mutateAsync({ decision, note }),
    approving: finalApproval.isPending || access.isPending,
    changeAccess: (action: ServiceAccessAction, note: string) =>
      access.mutateAsync({ action, note }),
    // Newest first
    history: [...(detail?.history ?? [])].sort((a, b) =>
      b.at.localeCompare(a.at)
    ),
  }
}
