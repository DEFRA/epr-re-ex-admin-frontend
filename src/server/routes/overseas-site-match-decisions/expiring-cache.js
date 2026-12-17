/**
 * @template T
 * @typedef {{
 *   read: (fill: () => Promise<T>) => Promise<T>,
 *   change: (change: (value: T) => T) => void,
 *   clear: () => void
 * }} ExpiringCache
 */

/**
 * A value the cache holds, with when its fill finished, or no time while the
 * fill is under way.
 *
 * @template T
 * @typedef {{ value: Promise<T>, filledAt?: number }} Held
 */

/**
 * Holds one value in this process's memory for `lifetimeMs` from when its fill
 * finished. Reads that arrive while a fill is under way share it, and a fill
 * that fails is not kept, so the next read fills again. A change to the value
 * keeps its age, and waits for a fill under way.
 *
 * @template T
 * @param {number} lifetimeMs
 * @returns {ExpiringCache<T>}
 */
export const createExpiringCache = (lifetimeMs) => {
  /** @type {Held<T> | null} */
  let entry = null

  /** @param {Held<T>} held */
  const isCurrent = ({ filledAt }) =>
    filledAt === undefined || Date.now() - filledAt < lifetimeMs

  return {
    read(fill) {
      if (entry && isCurrent(entry)) {
        return entry.value
      }
      /** @type {Held<T>} */
      const filling = {
        value: Promise.resolve()
          .then(fill)
          .then(
            (value) => {
              filling.filledAt = Date.now()
              return value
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
      return filling.value
    },
    change(change) {
      if (entry) {
        const changed = entry.value.then(change)
        // A failed fill is reported to its reads, not by the change.
        changed.catch(() => {})
        entry.value = changed
      }
    },
    clear() {
      entry = null
    }
  }
}
