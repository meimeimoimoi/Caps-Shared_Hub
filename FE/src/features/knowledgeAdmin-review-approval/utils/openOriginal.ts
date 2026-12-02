import { apiClient } from '@/lib/api-client'
import { fileNameOf } from './fileName'

// Types a browser tab can render; anything else (DOCX) only downloads and would leave the tab blank
const VIEWABLE = /^(application\/pdf|image\/|text\/)/i
const EXTENSIONS: Record<string, string> = {
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    '.docx',
  'application/msword': '.doc',
}

/** Opens the original of a document in a new tab. Crawled documents link to their site; uploads stream from
 * the API with the access token, which a plain link cannot send. Files a tab cannot show are downloaded. */
export async function openOriginal(url: string, name = 'ban-goc') {
  if (!url.startsWith('/api/')) {
    window.open(url, '_blank', 'noopener,noreferrer')
    return
  }
  // Opened before the request so the browser does not block it as a popup
  const tab = window.open('', '_blank')
  try {
    const { data, headers } = await apiClient.get<Blob>(url, {
      responseType: 'blob',
    })
    const objectUrl = URL.createObjectURL(data)
    if (VIEWABLE.test(data.type)) {
      if (tab) tab.location.href = objectUrl
      else window.location.assign(objectUrl)
    } else {
      tab?.close()
      const a = document.createElement('a')
      a.href = objectUrl
      // Cross-origin responses hide Content-Disposition unless CORS exposes it
      a.download = fileNameOf(
        headers['content-disposition'] as string | undefined,
        name.replace(/[\\/:*?"<>|]/g, '-') + (EXTENSIONS[data.type] ?? '')
      )
      a.click()
    }
    // The tab has loaded the file by then
    setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000)
  } catch (e) {
    tab?.close()
    throw e
  }
}
