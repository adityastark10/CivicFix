import { useCallback, useEffect, useRef, useState } from 'react'

// Loads data and exposes loading / error / reload so every screen has real loading + error states.
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const seq = useRef(0)
  const run = useCallback(() => {
    const id = ++seq.current
    setLoading(true)
    fn().then((d) => { if (id === seq.current) { setData(d); setError(null) } })
      .catch((e) => { if (id === seq.current) setError(e.message || 'Failed to load.') })
      .finally(() => { if (id === seq.current) setLoading(false) })
  }, deps) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { run() }, [run])
  return { data, error, loading, reload: run }
}
