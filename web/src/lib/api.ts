const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000'

export class ApiError extends Error {
  status: number
  code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export async function apiPost<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new ApiError(
      res.status,
      data?.error?.code ?? 'UNKNOWN',
      data?.error?.message ?? 'Something went wrong',
    )
  }
  return data as T
}

export interface AuthTokens {
  accessToken: string
  refreshToken: string
}

export function login(identifier: string, password: string) {
  const isEmail = identifier.includes('@')
  return apiPost<AuthTokens & Record<string, unknown>>('/auth/login', {
    ...(isEmail ? { email: identifier } : { phone: identifier }),
    password,
  })
}
