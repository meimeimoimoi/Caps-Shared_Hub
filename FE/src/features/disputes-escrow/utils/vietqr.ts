/** EMVCo tag: id + 2-digit length + value */
const tag = (id: string, value: string) =>
  id + String(value.length).padStart(2, '0') + value

/** CRC-16/CCITT-FALSE, as VietQR requires for tag 63 */
export function crc16(text: string) {
  let crc = 0xffff
  for (let i = 0; i < text.length; i++) {
    crc ^= text.charCodeAt(i) << 8
    for (let b = 0; b < 8; b++)
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff
  }
  return crc.toString(16).toUpperCase().padStart(4, '0')
}

// Lengths count characters and banking apps reject accents, so the note is plain ASCII
const ascii = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^\x20-\x7e]/g, '')
    .slice(0, 50)

/** VietQR (NAPAS 247) payload a banking app scans to prefill account, amount and note */
export function vietQrPayload(
  bankBin: string,
  accountNumber: string,
  // Without an amount the app only opens the transfer, which shows the holder name to compare
  amount?: number,
  description = ''
) {
  const body =
    tag('00', '01') +
    tag('01', '12') +
    tag(
      '38',
      tag('00', 'A000000727') +
        tag('01', tag('00', bankBin) + tag('01', accountNumber)) +
        tag('02', 'QRIBFTTA')
    ) +
    tag('53', '704') +
    (amount == null ? '' : tag('54', String(Math.round(amount)))) +
    tag('58', 'VN') +
    (description ? tag('62', tag('08', ascii(description))) : '') +
    '6304'
  return body + crc16(body)
}
