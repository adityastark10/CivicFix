// Small in-memory TTL cache with a global "version" so any write can invalidate every
// cached aggregate at once. Good enough for a single-process deployment; swap for Redis if the
// app is ever scaled to several processes (see docs/decisions).
function createCache({ ttlMs = 60_000, max = 500 } = {}) {
  const store = new Map()
  let version = 0
  return {
    get(key) {
      const hit = store.get(key)
      if (!hit) return undefined
      if (hit.version !== version || hit.expires < Date.now()) { store.delete(key); return undefined }
      return hit.value
    },
    set(key, value, ttl = ttlMs) {
      if (store.size >= max) store.delete(store.keys().next().value)
      store.set(key, { value, expires: Date.now() + ttl, version })
    },
    invalidateAll() { version += 1; store.clear() },
    size: () => store.size,
  }
}
module.exports = { createCache }
