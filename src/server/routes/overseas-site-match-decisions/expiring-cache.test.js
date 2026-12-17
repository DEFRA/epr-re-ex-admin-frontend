import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { createExpiringCache } from './expiring-cache.js'

/** @import { ExpiringCache } from './expiring-cache.js' */

const lifetimeMs = 5 * 60 * 1000

/**
 * The value a read serves.
 *
 * @param {ExpiringCache<string>} cache
 * @param {() => Promise<string>} fill
 */
const valueOf = async (cache, fill) => (await cache.read(fill)).value

/** A fill whose result the test settles by hand. */
const settleableFill = () => {
  /** @type {PromiseWithResolvers<string>} */
  const { promise, resolve, reject } = Promise.withResolvers()
  return { fill: vi.fn(() => promise), resolve, reject }
}

describe('#createExpiringCache', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  test('Should fill once and serve the same value until it expires', async () => {
    const cache = createExpiringCache(lifetimeMs)
    const fill = vi.fn().mockResolvedValueOnce('first')

    await expect(valueOf(cache, fill)).resolves.toBe('first')
    vi.advanceTimersByTime(lifetimeMs - 1)

    await expect(valueOf(cache, fill)).resolves.toBe('first')
    expect(fill).toHaveBeenCalledTimes(1)
  })

  test('Should fill again once the value is as old as its lifetime', async () => {
    const cache = createExpiringCache(lifetimeMs)
    const fill = vi
      .fn()
      .mockResolvedValueOnce('first')
      .mockResolvedValueOnce('second')

    await cache.read(fill)
    vi.advanceTimersByTime(lifetimeMs)

    await expect(valueOf(cache, fill)).resolves.toBe('second')
    expect(fill).toHaveBeenCalledTimes(2)
  })

  test('Should count the lifetime from when the fill finished', async () => {
    const cache = createExpiringCache(lifetimeMs)
    const { fill, resolve } = settleableFill()

    const reading = cache.read(fill)
    vi.advanceTimersByTime(lifetimeMs)
    resolve('slow')
    await reading
    vi.advanceTimersByTime(lifetimeMs - 1)

    await expect(valueOf(cache, fill)).resolves.toBe('slow')
    expect(fill).toHaveBeenCalledTimes(1)
  })

  test('Should say when the fill it serves started and when it expires', async () => {
    vi.setSystemTime(new Date('2026-12-17T10:00:00.000Z'))
    const cache = createExpiringCache(lifetimeMs)
    const { fill, resolve } = settleableFill()

    const reading = cache.read(fill)
    vi.advanceTimersByTime(1000)
    resolve('slow')

    await expect(reading).resolves.toEqual({
      value: 'slow',
      startedAt: new Date('2026-12-17T10:00:00.000Z'),
      expiresAt: new Date('2026-12-17T10:05:01.000Z')
    })
  })

  test('Should give a later read the times of the fill it shares', async () => {
    vi.setSystemTime(new Date('2026-12-17T10:00:00.000Z'))
    const cache = createExpiringCache(lifetimeMs)
    await cache.read(vi.fn().mockResolvedValue('first'))
    vi.advanceTimersByTime(lifetimeMs - 1)

    const { startedAt, expiresAt } = await cache.read(vi.fn())

    expect(startedAt).toEqual(new Date('2026-12-17T10:00:00.000Z'))
    expect(expiresAt).toEqual(new Date('2026-12-17T10:05:00.000Z'))
  })

  test('Should share one fill between reads that arrive while it is under way', async () => {
    const cache = createExpiringCache(lifetimeMs)
    const { fill, resolve } = settleableFill()

    const first = cache.read(fill)
    const second = cache.read(fill)
    resolve('shared')

    const readings = await Promise.all([first, second])
    expect(readings.map(({ value }) => value)).toEqual(['shared', 'shared'])
    expect(fill).toHaveBeenCalledTimes(1)
  })

  test('Should keep no failed fill, so the next read fills again', async () => {
    const cache = createExpiringCache(lifetimeMs)
    const failure = new Error('rate limited')
    const fill = vi
      .fn()
      .mockRejectedValueOnce(failure)
      .mockResolvedValueOnce('recovered')

    await expect(cache.read(fill)).rejects.toBe(failure)

    await expect(valueOf(cache, fill)).resolves.toBe('recovered')
    expect(fill).toHaveBeenCalledTimes(2)
  })

  test('Should reject, keeping nothing, when the fill throws before it returns a promise', async () => {
    const cache = createExpiringCache(lifetimeMs)
    const failure = new Error('no session')
    const fill = vi
      .fn()
      .mockImplementationOnce(() => {
        throw failure
      })
      .mockResolvedValueOnce('recovered')

    await expect(cache.read(fill)).rejects.toBe(failure)

    await expect(valueOf(cache, fill)).resolves.toBe('recovered')
  })

  test('Should fail every read that shared a failed fill', async () => {
    const cache = createExpiringCache(lifetimeMs)
    const { fill, reject } = settleableFill()
    const failure = new Error('timed out')

    const first = cache.read(fill)
    const second = cache.read(fill)
    reject(failure)

    await expect(first).rejects.toBe(failure)
    await expect(second).rejects.toBe(failure)
  })

  test('Should keep a fill that started after a cleared one failed', async () => {
    const cache = createExpiringCache(lifetimeMs)
    const stale = settleableFill()
    const fresh = vi.fn().mockResolvedValue('fresh')

    const failing = cache.read(stale.fill)
    cache.clear()
    await cache.read(fresh)
    stale.reject(new Error('late failure'))
    await expect(failing).rejects.toThrow('late failure')

    await expect(valueOf(cache, fresh)).resolves.toBe('fresh')
    expect(fresh).toHaveBeenCalledTimes(1)
  })

  test('Should fill again once cleared', async () => {
    const cache = createExpiringCache(lifetimeMs)
    const fill = vi
      .fn()
      .mockResolvedValueOnce('first')
      .mockResolvedValueOnce('second')

    await cache.read(fill)
    cache.clear()

    await expect(valueOf(cache, fill)).resolves.toBe('second')
  })
})
