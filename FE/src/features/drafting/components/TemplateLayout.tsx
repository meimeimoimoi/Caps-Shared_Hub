import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Download,
  Maximize2,
  Minimize2,
  Printer,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { DocxPreview } from '@/features/knowledgeAdmin-templates/components/DocxPreview'
import { useDraftPresentation } from '../hooks/useDraftPresentation'
import { useTemplateFile } from '../hooks/useDrafting'
import { docxValues, fieldValue } from '../utils/docxValues'
import type { InputValues, TemplateVersion } from '../types'
import { DraftLoading, Paper } from './DraftUi'

const ZOOM_STEPS = [0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2]
const iconButton =
  'motion-interactive text-text-muted hover:bg-sunken hover:text-text-strong focus-visible:ring-accent inline-flex size-11 items-center justify-center rounded-lg focus-visible:ring-2 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40'

/** The template's own Word layout with the values written into its blanks; only for versions that have a file.
 * With `setValue`, the blanks are inputs the user types into, kept in step with the form. */
export function TemplateLayout({
  template,
  input,
  scroll = true,
  setValue,
  disabled = false,
  embedded = false,
  focusId,
  changedIds,
  fileOverride,
  onDownload,
}: {
  template: TemplateVersion
  input: InputValues
  /** Keep the page inside a scroll box, for a side panel next to a long form */
  scroll?: boolean
  setValue?: (id: string, value: string) => void
  disabled?: boolean
  embedded?: boolean
  focusId?: string
  changedIds?: ReadonlySet<string>
  fileOverride?: File
  /** A download button: null shows it locked and keeps the layout from printing (the client before accepting) */
  onDownload?: (() => void) | null
}) {
  const { t } = useTranslation('drafting')
  const display = useDraftPresentation()
  const templateFile = useTemplateFile(template)
  const file = fileOverride ? { ...templateFile, data: fileOverride } : templateFile
  const [zoomIndex, setZoomIndex] = useState(ZOOM_STEPS.indexOf(1))
  const zoom = ZOOM_STEPS[zoomIndex]
  // Full screen shows the whole panel (toolbar and live blanks) on the screen, not a copy of it
  const frame = useRef<HTMLDivElement>(null)
  const [fullscreen, setFullscreen] = useState(false)
  useEffect(() => {
    const sync = () =>
      setFullscreen(document.fullscreenElement === frame.current)
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen()
    else void frame.current?.requestFullscreen()
  }
  const locked = onDownload === null
  const Container = embedded ? 'div' : Paper
  return (
    <Container
      className={
        embedded
          ? 'relative min-h-[75vh] min-w-0 flex-1 xl:min-h-0 print:min-h-0'
          : undefined
      }
    >
      <div
        ref={frame}
        className={`${embedded ? 'absolute inset-0 flex min-h-0 flex-col print:static print:block' : ''} [&:fullscreen]:bg-paper [&:fullscreen]:flex [&:fullscreen]:h-dvh [&:fullscreen]:min-h-0 [&:fullscreen]:flex-col [&:fullscreen]:overflow-hidden [&:fullscreen]:p-6 md:[&:fullscreen]:px-10`}
      >
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
          <h2 className="text-h2 flex items-center gap-2">
            {t('templateLayout')}
            <HelpTip label={t('templateLayout')}>
              {t(setValue ? 'templateLayoutEditHelp' : 'templateLayoutHelp')}
            </HelpTip>
          </h2>
          <div
            role="toolbar"
            aria-label={t('templateLayoutTools')}
            className="border-border flex items-center gap-0.5 rounded-xl border p-0.5"
          >
            <button
              type="button"
              className={iconButton}
              disabled={!file.data || zoomIndex === 0}
              onClick={() => setZoomIndex((i) => Math.max(0, i - 1))}
              aria-label={t('zoomOut')}
              title={t('zoomOut')}
            >
              <ZoomOut size={16} aria-hidden="true" />
            </button>
            {/* The percentage doubles as "back to 100%" */}
            <button
              type="button"
              className="motion-interactive font-num text-text-strong hover:bg-sunken focus-visible:ring-accent h-11 min-w-12 rounded-lg px-1.5 text-xs font-semibold tabular-nums focus-visible:ring-2 focus-visible:outline-none disabled:opacity-40"
              disabled={!file.data}
              onClick={() => setZoomIndex(ZOOM_STEPS.indexOf(1))}
              aria-label={t('zoomReset')}
              title={t('zoomReset')}
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              className={iconButton}
              disabled={!file.data || zoomIndex === ZOOM_STEPS.length - 1}
              onClick={() =>
                setZoomIndex((i) => Math.min(ZOOM_STEPS.length - 1, i + 1))
              }
              aria-label={t('zoomIn')}
              title={t('zoomIn')}
            >
              <ZoomIn size={16} aria-hidden="true" />
            </button>
            <span aria-hidden="true" className="bg-border mx-0.5 h-5 w-px" />
            {!locked && (
              <button
                type="button"
                className={iconButton}
                disabled={!file.data}
                onClick={() => window.print()}
                aria-label={t('printTemplateLayout')}
                title={t('printTemplateLayout')}
              >
                <Printer size={16} aria-hidden="true" />
              </button>
            )}
            {onDownload !== undefined && (
              // aria-disabled, not disabled: the locked button keeps its tooltip saying when it opens
              <button
                type="button"
                className={`${iconButton} aria-disabled:cursor-not-allowed aria-disabled:opacity-40`}
                aria-disabled={locked || undefined}
                onClick={onDownload ?? undefined}
                aria-label={t(
                  locked ? 'downloadAfterAcceptance' : 'downloadRevised'
                )}
                title={t(
                  locked ? 'downloadAfterAcceptance' : 'downloadRevised'
                )}
              >
                <Download size={16} aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              className={iconButton}
              disabled={!file.data}
              onClick={toggleFullscreen}
              aria-label={fullscreen ? t('exitFullscreen') : t('fullscreen')}
              title={fullscreen ? t('exitFullscreen') : t('fullscreen')}
            >
              {fullscreen ? (
                <Minimize2 size={16} aria-hidden="true" />
              ) : (
                <Maximize2 size={16} aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
        {file.isError ? (
          <div
            role="alert"
            className="text-fg-muted mt-4 flex flex-wrap items-center gap-3 text-sm"
          >
            <span>{t('templateLayoutUnavailable')}</span>
            <button
              type="button"
              disabled={file.isFetching}
              onClick={() => void file.refetch()}
              className="btn btn-press btn-secondary !h-9 !px-3 !text-sm"
            >
              {t('retry')}
            </button>
          </div>
        ) : file.data ? (
          // .print-sheet: printing the page prints this layout alone (globals.css); locked, it is left out
          <div
            role="region"
            aria-label={t('templateLayout')}
            tabIndex={scroll || fullscreen ? 0 : undefined}
            className={`${locked ? 'print:hidden' : 'print-sheet'} focus-visible:outline-accent mt-4 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 [:fullscreen_&]:min-h-0 [:fullscreen_&]:flex-1 [:fullscreen_&]:overflow-auto [:fullscreen_&]:overscroll-contain ${embedded ? 'min-h-0 flex-1 overflow-auto overscroll-contain print:overflow-visible' : scroll ? 'max-h-[75vh] overflow-auto overscroll-contain print:max-h-none print:overflow-visible [:fullscreen_&]:max-h-none' : ''}`}
          >
            {/* A disabled fieldset also locks the inputs placed inside the rendered file */}
            {/* Screen-only zoom: printing always uses the real page size */}
            <fieldset
              disabled={disabled}
              className="min-w-0 [zoom:var(--sheet-zoom)] print:[zoom:1]"
              style={{ '--sheet-zoom': zoom } as CSSProperties}
            >
              <DocxPreview
                file={file.data}
                focusId={focusId}
                fills={docxValues(
                  template.fields,
                  input,
                  (n) => display.number(n),
                  Boolean(setValue)
                ).map((f) =>
                  changedIds?.has(f.id) ? { ...f, changed: true } : f
                )}
                onEdit={
                  setValue &&
                  ((fill, parts) => {
                    const field = template.fields.find((f) => f.id === fill.id)
                    if (!field) return
                    const value = fieldValue(field, parts, display.language)
                    if (value !== null) setValue(field.id, value)
                  })
                }
              />
            </fieldset>
          </div>
        ) : (
          <DraftLoading message={t('templateLayout')} />
        )}
      </div>
    </Container>
  )
}
