import type { SchemaField } from '../../drafting/types/index.ts'
import type { NewTemplateInput, TemplateLegalMetadata } from '../types/index.ts'

/** Why a JSON file cannot be imported; `field` is the 1-based position of the field it is about */
export type TemplateJsonError =
  | { key: 'invalidJson' | 'notObject' | 'code' | 'name' | 'taxYear' }
  | { key: 'fields' | 'legalMetadata' }
  | { key: 'field'; field: number }
  | { key: 'duplicateId'; field: number; id: string }

export type TemplateJsonResult =
  | { ok: true; input: NewTemplateInput }
  | { ok: false; error: TemplateJsonError }

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

/**
 * Reads a file shaped like the body of `POST /api/v1/admin/templates`
 * (code, name, description, taxYear, fieldSchema, legalMetadata).
 * Fields are kept exactly as written (ids, formulas, min/max, options and any other key), since formulas and
 * evaluation snapshots refer to them by id; workflow checks the full rules when the draft is saved.
 */
export function parseTemplateJson(
  json: string,
  fallbackTaxYear = new Date().getFullYear()
): TemplateJsonResult {
  let body: unknown
  try {
    // A BOM from Windows editors would break JSON.parse
    body = JSON.parse(json.replace(/^﻿/, ''))
  } catch {
    return { ok: false, error: { key: 'invalidJson' } }
  }
  if (!isObject(body)) return { ok: false, error: { key: 'notObject' } }

  const code = text(body.code)
  if (!code) return { ok: false, error: { key: 'code' } }
  const title = text(body.name)
  if (!title) return { ok: false, error: { key: 'name' } }

  const year = body.taxYear ?? fallbackTaxYear
  if (
    typeof year !== 'number' ||
    !Number.isInteger(year) ||
    year < 2000 ||
    year > 2100
  )
    return { ok: false, error: { key: 'taxYear' } }

  const schema = body.fieldSchema
  if (!Array.isArray(schema) || schema.length === 0)
    return { ok: false, error: { key: 'fields' } }
  const ids = new Set<string>()
  for (const [i, f] of schema.entries()) {
    if (!isObject(f) || !text(f.id) || !text(f.label) || !text(f.type))
      return { ok: false, error: { key: 'field', field: i + 1 } }
    const id = f.id as string
    if (ids.has(id))
      return { ok: false, error: { key: 'duplicateId', field: i + 1, id } }
    ids.add(id)
  }

  const meta = body.legalMetadata
  if (meta !== undefined && meta !== null && !isObject(meta))
    return { ok: false, error: { key: 'legalMetadata' } }

  return {
    ok: true,
    input: {
      fileName: '',
      code,
      title,
      description: text(body.description),
      category: text(body.category),
      changelog: text(body.changelog),
      taxYear: year,
      // The server accepts field types and keys the form editor does not offer (e.g. `number`), so they pass through untouched
      fields: structuredClone(schema) as SchemaField[],
      ...(isObject(meta)
        ? { legalMetadata: structuredClone(meta) as TemplateLegalMetadata }
        : {}),
    },
  }
}
