/** A document body in reading order: a paragraph's text, or a table as rows of cells of paragraph texts. */
export type DocxBlock = string | string[][][]

/** Renders a .docx file into a detached HTML element; the renderer is loaded on first use. */
export async function renderDocx(file: File): Promise<HTMLElement> {
  const { renderAsync } = await import('docx-preview')
  const target = document.createElement('div')
  await renderAsync(file, target, undefined, { inWrapper: false })
  return target
}

const blockEls = (root: Element) => [
  ...root.querySelectorAll('article > p, article > table'),
]
const rowsOf = (table: Element) => [
  ...table.querySelectorAll(':scope > tbody > tr, :scope > tr'),
]
const cellsOf = (row: Element) => [...row.querySelectorAll(':scope > td')]

const texts = (cell: Element) => {
  const ps = [...cell.querySelectorAll('p')]
  return (ps.length ? ps : [cell]).map((p) => (p.textContent ?? '').trim())
}

/** Extracts top-level paragraphs and tables in reading order from a rendered .docx element. */
export const docxBlocks = (root: HTMLElement): DocxBlock[] =>
  blockEls(root).map((el) =>
    el.tagName === 'TABLE'
      ? rowsOf(el).map((tr) => cellsOf(tr).map(texts))
      : (el.textContent ?? '').trim()
  )
