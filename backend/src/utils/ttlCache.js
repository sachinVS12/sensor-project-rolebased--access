// Share the answer of a slow, read-only lookup for a few seconds.
// Several open dashboards (or tabs) asking at the same time get ONE database query instead of one each, and a request that
// arrives while the query is still running waits for it instead of starting another. Errors are never kept.
function createTtlCache(ttlMs, { now = Date.now, max = 200 } = {}) {
  const entries = new Map(); // key -> { value, expires } or { promise }

  return function shared(key, load) {
    const hit = entries.get(key);
    if (hit) {
      if (hit.promise) return hit.promise;
      if (hit.expires > now()) return Promise.resolve(hit.value);
      entries.delete(key);
    }
    const promise = Promise.resolve().then(load).then(
      (value) => {
        entries.set(key, { value, expires: now() + ttlMs });
        return value;
      },
      (err) => {
        entries.delete(key);
        throw err;
      },
    );
    if (entries.size >= max) entries.delete(entries.keys().next().value);
    entries.set(key, { promise });
    return promise;
  };
}

module.exports = { createTtlCache };
