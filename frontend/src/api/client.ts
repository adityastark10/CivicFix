// Thin fetch wrapper. All requests go to /api (proxied to Express by Vite in dev). The session
// lives in an HTTP-only cookie; the CSRF token is kept in memory and sent on unsafe requests.
export class ApiError extends Error {
  status: number
  fieldErrors: Record<string, string>
  constructor(status: number, message: string, fieldErrors: Record<string, string> = {}) {
    super(message); this.status = status; this.fieldErrors = fieldErrors
  }
}

let csrfToken: string | null = null
export const setCsrfToken = (t: string | null) => { csrfToken = t }

export async function api<T = any>(method: string, url: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {}
  let payload: BodyInit | undefined
  if (body instanceof FormData) payload = body
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body) }
  if (method !== 'GET' && csrfToken) headers['X-CSRF-Token'] = csrfToken
  let res: Response
  try {
    res = await fetch(`/api${url}`, { method, headers, body: payload, credentials: 'same-origin' })
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check your connection and try again.')
  }
  const text = await res.text()
  let data: any = null
  try { data = text ? JSON.parse(text) : null } catch { /* non-JSON */ }
  if (!res.ok) throw new ApiError(res.status, data?.message || 'Something went wrong. Please try again.', data?.fieldErrors || {})
  return data as T
}
export const get = <T = any>(u: string) => api<T>('GET', u)
export const post = <T = any>(u: string, b?: unknown) => api<T>('POST', u, b ?? {})
export const patch = <T = any>(u: string, b: unknown) => api<T>('PATCH', u, b)

export const qs = (params: Record<string, string | number | undefined | null | boolean>) => {
  const p = new URLSearchParams()
  Object.entries(params).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') p.set(k, String(v)) })
  const s = p.toString()
  return s ? `?${s}` : ''
}
