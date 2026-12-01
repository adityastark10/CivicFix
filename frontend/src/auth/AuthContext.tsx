import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { get, post, setCsrfToken } from '../api/client'
import type { Meta, User } from '../api/types'

interface AuthState {
  user: User | null; meta: Meta | null; loading: boolean
  login: (phone: string, password: string) => Promise<void>
  register: (input: Record<string, unknown>) => Promise<void>
  logout: () => Promise<void>
}
const Ctx = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [meta, setMeta] = useState<Meta | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    // Restore the session (cookie) and load config data (categories, localities, status labels).
    Promise.allSettled([get('/auth/me'), get('/meta')]).then(([me, m]) => {
      if (me.status === 'fulfilled') { setUser(me.value.user); setCsrfToken(me.value.csrfToken) }
      if (m.status === 'fulfilled') setMeta(m.value)
      setLoading(false)
    })
  }, [])

  const apply = (r: { user: User; csrfToken: string }) => { setUser(r.user); setCsrfToken(r.csrfToken) }
  const login = useCallback(async (phone: string, password: string) => apply(await post('/auth/login', { phone, password })), [])
  const register = useCallback(async (input: Record<string, unknown>) => apply(await post('/auth/register', input)), [])
  const logout = useCallback(async () => { try { await post('/auth/logout') } finally { setUser(null); setCsrfToken(null) } }, [])
  const value = useMemo(() => ({ user, meta, loading, login, register, logout }), [user, meta, loading, login, register, logout])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
export function useAuth() {
  const c = useContext(Ctx)
  if (!c) throw new Error('useAuth must be used inside AuthProvider')
  return c
}
export const isStaff = (u: User | null) => !!u && u.role !== 'citizen'
