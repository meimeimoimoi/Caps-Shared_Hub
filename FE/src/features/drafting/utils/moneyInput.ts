import type { Language } from '@/lib/i18n/language'

/** Strip the language's grouping separator wherever it sits: the field re-formats on every
 * keystroke, so typing or deleting a digit leaves groups like "1.0000" mid-edit.
 * The decimal separator is never stripped, so "1,5" (vi) / "1.5" (en) stay invalid. */
export function parseMoneyInput(value: string, language: Language): string {
  const stripped = value
    .trim()
    .replace(language === 'vi' ? /[.\s ]/g : /[,\s ]/g, '')
  return /^\d*$/.test(stripped) ? stripped : value
}

/** Caret index in `formatted` just after its `digits`-th digit, so re-grouping does not jump the caret to the end. */
export function caretAfterDigits(formatted: string, digits: number): number {
  let seen = 0
  for (let i = 0; i < formatted.length; i++) {
    if (seen === digits) return i
    if (/\d/.test(formatted[i])) seen++
  }
  return formatted.length
}
