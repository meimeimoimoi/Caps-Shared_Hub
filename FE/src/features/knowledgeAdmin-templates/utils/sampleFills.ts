import type { SchemaField } from '../../drafting/types/index.ts'
import { CHECKED } from './docxFields.ts'

// What a preview writes into each blank. Text blanks get a neutral sample rather than the field's name: fields
// found in the file are named after the printed label, so the name would repeat right next to it. The name still
// shows on hover, and focusing a field highlights its blank.
const sampleValue = (f: Pick<SchemaField, 'label' | 'type'>) =>
  f.type === 'money'
    ? '1.000.000'
    : f.type === 'year'
      ? '2025'
      : f.type === 'date'
        ? ['01', '01', '2026']
        : 'Nội dung mẫu'

/** A sample value at the place of each field that knows where it sits in the template's .docx */
export const sampleFills = (fields: SchemaField[]) =>
  fields.flatMap((f) =>
    f.anchor
      ? [
          f.type === 'checkbox'
            ? {
                id: f.id,
                anchor: f.anchor,
                label: f.label,
                text: CHECKED,
                box: true,
              }
            : {
                id: f.id,
                anchor: f.anchor,
                label: f.label,
                text: sampleValue(f),
              },
        ]
      : []
  )
