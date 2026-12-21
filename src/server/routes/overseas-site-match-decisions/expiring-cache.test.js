import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { createExpiringCache } from './expiring-cache.js'

const lifetimeMs = 5 * 60 * 1000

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

    await expect(cache.read(fill)).resolves.toBe('first')
    vi.advanceTimersByTime(lifetimeMs - 1)

    await expect(cache.read(fill)).resolves.toBe('first')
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

    await expect(cache.read(fill)).resolves.toBe('second')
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

    await expect(cache.read(fill)).resolves.toBe('slow')
    expect(fill).toHaveBeenCalledTimes(1)
  })

  test('Should share one fill between reads that arrive while it is under way', async () => {
    const cache = createExpiringCache(lifetimeMs)
    const { fill, resolve } = settleableFill()

    const first = cache.read(fill)
    const second = cache.read(fill)
    resolve('shared')

    await expect(Promise.all([first, second])).resolves.toEqual([
      'shared',
      'shared'
    ])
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

    await expect(cache.read(fill)).resolves.toBe('recovered')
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

    await expect(cache.read(fill)).resolves.toBe('recovered')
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

    await expect(cache.read(fresh)).resolves.toBe('fresh')
    expect(fresh).toHaveBeenCalledTimes(1)
  })

  test('Should serve a changed value until the value it changed expires', async () => {
    const cache = createExpiringCache(lifetimeMs)
    const fill = vi
      .fn()
      .mockResolvedValueOnce('first')
      .mockResolvedValueOnce('second')

    await cache.read(fill)
    cache.change((value) => `${value}, changed`)

    await expect(cache.read(fill)).resolves.toBe('first, changed')
    vi.advanceTimersByTime(lifetimeMs)
    await expect(cache.read(fill)).resolves.toBe('second')
  })

  test('Should change a value whose fill is under way once the fill finishes', async () => {
    const cache = createExpiringCache(lifetimeMs)
    const { fill, resolve } = settleableFill()

    const reading = cache.read(fill)
    cache.change((value) => `${value}, changed`)
    resolve('slow')

    await expect(reading).resolves.toBe('slow')
    await expect(cache.read(fill)).resolves.toBe('slow, changed')
    expect(fill).toHaveBeenCalledTimes(1)
  })

  test('Should change nothing while it holds no value', async () => {
    const cache = createExpiringCache(lifetimeMs)
    const fill = vi.fn().mockResolvedValueOnce('first')

    cache.change((value) => `${value}, changed`)

    await expect(cache.read(fill)).resolves.toBe('first')
  })

  test('Should fill again once a changed fill fails', async () => {
    const cache = createExpiringCache(lifetimeMs)
    const { fill, reject } = settleableFill()
    const recovered = vi.fn().mockResolvedValue('recovered')

    const failing = cache.read(fill)
    cache.change((value) => `${value}, changed`)
    reject(new Error('timed out'))
    await expect(failing).rejects.toThrow('timed out')

    await expect(cache.read(recovered)).resolves.toBe('recovered')
  })

  test('Should fill again once cleared', async () => {
    const cache = createExpiringCache(lifetimeMs)
    const fill = vi
      .fn()
      .mockResolvedValueOnce('first')
      .mockResolvedValueOnce('second')

    await cache.read(fill)
    cache.clear()

    await expect(cache.read(fill)).resolves.toBe('second')
  })
})
