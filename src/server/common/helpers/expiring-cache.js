/**
 * @template T
 * @typedef {{
 *   read: (fill: () => Promise<T>) => Promise<T>,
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
 * that fails is not kept, so the next read fills again.
 *
 * @template T
 * @param {number} lifetimeMs
 * @returns {ExpiringCache<T>}
 */
export const createExpiringCache = (lifetimeMs) => {
  /** @type {Held<T> | undefined} */
  let entry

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
                entry = undefined
              }
              throw error
            }
          )
      }
      entry = filling
      return filling.value
    },
    clear() {
      entry = undefined
    }
  }
}
