// Server-side proxy for address search. Why server-side: keeps the User-Agent/contact required by
// Nominatim's usage policy, enforces its 1 request/second limit, caches results, applies a
// timeout and hides provider failures behind one clear error. External data is untrusted: we only
// pass on a label and two validated numbers.
const { HttpError } = require('../lib/errors')

function createGeocodeService({ config, cache, fetchImpl = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  let lastCall = 0
  const unavailable = () => new HttpError(503, 'Location search is unavailable right now. You can still type the location or pick it on the map.', { code: 'GEOCODER_UNAVAILABLE' })

  async function search(q) {
    if (!config.geocoder.enabled) throw unavailable()
    const key = `geo:${q.toLowerCase()}`
    const hit = cache.get(key)
    if (hit) return hit
    const wait = lastCall + 1100 - Date.now()
    if (wait > 0) await sleep(wait)
    lastCall = Date.now()
    const url = new URL(config.geocoder.url)
    url.search = new URLSearchParams({ q, format: 'jsonv2', limit: '5', countrycodes: 'in', addressdetails: '0' }).toString()
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), config.geocoder.timeoutMs)
    try {
      const res = await fetchImpl(url, { signal: controller.signal, headers: { 'User-Agent': config.geocoder.userAgent, Accept: 'application/json' } })
      if (!res.ok) throw new Error(`geocoder status ${res.status}`)
      const body = await res.json()
      if (!Array.isArray(body)) throw new Error('unexpected geocoder response')
      const results = body.map((r) => ({ label: String(r.display_name || '').slice(0, 200), latitude: Number(r.lat), longitude: Number(r.lon) }))
        .filter((r) => r.label && Number.isFinite(r.latitude) && Number.isFinite(r.longitude)
          && Math.abs(r.latitude) <= 90 && Math.abs(r.longitude) <= 180)
      cache.set(key, results, config.geocoder.cacheTtlMs)
      return results
    } catch {
      throw unavailable()
    } finally {
      clearTimeout(timer)
    }
  }
  return { search }
}
module.exports = { createGeocodeService }
