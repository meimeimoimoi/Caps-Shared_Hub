import { waitForDevice } from './staff-prompt'

type StaffOptions = {
  id: string
  options: PublicKeyCredentialCreationOptionsJSON | PublicKeyCredentialRequestOptionsJSON
}

type StaffPost = <T>(path: string, body: unknown) => Promise<{ data: { data: T } }>

const root = '/api/v1/auth/staff-verification'

export async function staffPasskey(
  post: StaffPost,
  options: { enroll?: boolean; addDevice?: boolean; bootstrap?: string; fingerprint?: string } = {},
) {
  const challenge = await post<StaffOptions>(options.addDevice ? `${root}/add-device` : `${root}/begin`, options)
  const ceremony = challenge.data.data
  const creation = options.enroll
    ? PublicKeyCredential.parseCreationOptionsFromJSON(
        ceremony.options as PublicKeyCredentialCreationOptionsJSON,
      )
    : undefined
  // Prefer the current device without excluding other authenticators.
  if (creation && !options.addDevice) Object.assign(creation, { hints: ['client-device'] })
  const credential = await waitForDevice(() => creation
    ? navigator.credentials.create({
        publicKey: creation,
      })
    : navigator.credentials.get({
        publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(
          ceremony.options as PublicKeyCredentialRequestOptionsJSON,
        ),
      }))
  if (!(credential instanceof PublicKeyCredential)) throw new Error('Passkey verification cancelled')
  const completion = await post<{ proof?: string }>(`${root}/finish`, {
    challenge: ceremony.id,
    credential: credential.toJSON(),
  })
  return completion.data.data.proof
}

async function digest(value: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('').toUpperCase()
}

export async function staffFingerprint(method: string, target: string, body: string) {
  return digest(`${method.toUpperCase()}\n${target}\n${await digest(body)}`)
}
