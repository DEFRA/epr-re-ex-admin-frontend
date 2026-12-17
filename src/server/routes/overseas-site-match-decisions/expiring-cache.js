/**
 * A value the cache serves, with when the fill that produced it started and
 * when the cache stops serving it.
 *
 * @template T
 * @typedef {{ value: T, startedAt: Date, expiresAt: Date }} Reading
 */

/**
 * @template T
 * @typedef {{
 *   read: (fill: () => Promise<T>) => Promise<Reading<T>>,
 *   clear: () => void
 * }} ExpiringCache
 */

/**
 * A reading the cache holds, with when it expires, or no time while its fill
 * is under way.
 *
 * @template T
 * @typedef {{ reading: Promise<Reading<T>>, expiresAt?: number }} Held
 */

/**
 * Holds one value in this process's memory for `lifetimeMs` from when its fill
 * finished. Reads that arrive while a fill is under way share it, and a fill
 * that fails is not kept, so the next read fills again.
 *
 * @template T
 * @param {number} lifetimeMs
 * @returns {ExpiringCache<T>}
 */
export const createExpiringCache = (lifetimeMs) => {
  /** @type {Held<T> | null} */
  let entry = null

  /** @param {Held<T>} held */
  const isCurrent = ({ expiresAt }) =>
    expiresAt === undefined || Date.now() < expiresAt

  return {
    read(fill) {
      if (entry && isCurrent(entry)) {
        return entry.reading
      }
      const startedAt = new Date()
      /** @type {Held<T>} */
      const filling = {
        reading: Promise.resolve()
          .then(fill)
          .then(
            (value) => {
              const expiresAt = Date.now() + lifetimeMs
              filling.expiresAt = expiresAt
              return { value, startedAt, expiresAt: new Date(expiresAt) }
            },
            /** @param {unknown} error */
            (error) => {
              if (entry === filling) {
                entry = null
              }
              throw error
            }
          )
      }
      entry = filling
      return filling.reading
    },
    clear() {
      entry = null
    }
  }
}
