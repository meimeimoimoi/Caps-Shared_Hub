/** File name from Content-Disposition; ASP.NET sends filename*=UTF-8''... for non-ASCII names */
export function fileNameOf(disposition: string | undefined, fallback: string) {
  const star = disposition?.match(/filename\*=UTF-8''([^;]+)/i)?.[1]
  if (star) return decodeURIComponent(star)
  return disposition?.match(/filename="?([^";]+)"?/i)?.[1] ?? fallback
}
