/**
 * A stretch of one value, and whether the other value lacks it.
 * @typedef {{ text: string, changed: boolean }} DiffSegment
 */

/**
 * @typedef {{ removed: DiffSegment[], added: DiffSegment[] }} CharacterDiff
 */

/**
 * Characters both values share, or what each has in place of the other.
 * @typedef {{ common: boolean, removed: string[], added: string[] }} Run
 */

/**
 * The characters of one value in a run, and whether the run counts as
 * changed.
 * @typedef {{ changed: boolean, characters: string[] }} Piece
 */

/**
 * A common run shorter than this between two changes counts as changed,
 * because a shared letter or two inside two unrelated values says nothing
 * about them.
 */
const shortestCommonRun = 3

/**
 * The longest middle, in characters, compared character by character. The
 * comparison takes time and memory in proportion to the product of the two
 * middles' lengths, so a longer middle counts as changed whole.
 */
const longestComparedMiddle = 200

/**
 * The length of the longest common subsequence of each pair of suffixes.
 *
 * @param {string[]} a
 * @param {string[]} b
 * @returns {number[][]}
 */
const commonSuffixLengths = (a, b) => {
  const lengths = Array.from({ length: a.length + 1 }, () =>
    Array.from({ length: b.length + 1 }, () => 0)
  )
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lengths[i][j] =
        a[i] === b[j]
          ? lengths[i + 1][j + 1] + 1
          : Math.max(lengths[i + 1][j], lengths[i][j + 1])
    }
  }
  return lengths
}

/**
 * Walks two values in step, saying of each character whether both values
 * share it, or which one alone has it.
 *
 * @param {string[]} a
 * @param {string[]} b
 * @returns {Run[]}
 */
const stepsOf = (a, b) => {
  const lengths = commonSuffixLengths(a, b)
  /** @type {Run[]} */
  const steps = []
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (a[i] === b[j]) {
      steps.push({ common: true, removed: [a[i]], added: [b[j]] })
      i++
      j++
    } else if (
      j === b.length ||
      (i < a.length && lengths[i + 1][j] > lengths[i][j + 1])
    ) {
      steps.push({ common: false, removed: [a[i]], added: [] })
      i++
    } else {
      steps.push({ common: false, removed: [], added: [b[j]] })
      j++
    }
  }
  return steps
}

/**
 * Splits the middles of two values, where they differ, into alternating runs.
 *
 * @param {string[]} a
 * @param {string[]} b
 * @returns {Run[]}
 */
const middleRunsOf = (a, b) => {
  if (a.length > longestComparedMiddle || b.length > longestComparedMiddle) {
    return [{ common: false, removed: a, added: b }]
  }
  /** @type {Run[]} */
  const runs = []
  for (const step of stepsOf(a, b)) {
    const last = runs.at(-1)
    if (last?.common === step.common) {
      last.removed.push(...step.removed)
      last.added.push(...step.added)
    } else {
      runs.push(step)
    }
  }
  return runs
}

/**
 * @param {string[]} a
 * @param {string[]} b
 */
const commonPrefixLength = (a, b) => {
  let length = 0
  while (length < Math.min(a.length, b.length) && a[length] === b[length]) {
    length++
  }
  return length
}

/**
 * Splits two values into alternating runs, each either common to both or
 * holding what each value has in place of the other. The start and end the
 * values share are runs of their own, so a repeated character cannot draw
 * them into the middle.
 *
 * @param {string[]} a
 * @param {string[]} b
 * @returns {Run[]}
 */
const runsOf = (a, b) => {
  const prefix = commonPrefixLength(a, b)
  const suffix = commonPrefixLength(
    a.slice(prefix).reverse(),
    b.slice(prefix).reverse()
  )
  return [
    { common: true, removed: a.slice(0, prefix), added: b.slice(0, prefix) },
    ...middleRunsOf(
      a.slice(prefix, a.length - suffix),
      b.slice(prefix, b.length - suffix)
    ),
    {
      common: true,
      removed: a.slice(a.length - suffix),
      added: b.slice(b.length - suffix)
    }
  ].filter(({ removed, added }) => removed.length || added.length)
}

/**
 * @param {Piece[]} pieces
 * @returns {DiffSegment[]}
 */
const segmentsOf = (pieces) => {
  /** @type {DiffSegment[]} */
  const segments = []
  for (const { changed, characters } of pieces.filter(
    (piece) => piece.characters.length
  )) {
    const last = segments.at(-1)
    if (last?.changed === changed) {
      last.text += characters.join('')
    } else {
      segments.push({ text: characters.join(''), changed })
    }
  }
  return segments
}

/**
 * Compares two values character by character, marking in each the
 * characters the other value lacks, as a code review does.
 *
 * @param {string} before
 * @param {string} after
 * @returns {CharacterDiff}
 */
export const characterDiff = (before, after) => {
  const runs = runsOf(Array.from(before), Array.from(after)).map(
    (run, index, all) => ({
      ...run,
      changed:
        !run.common ||
        (run.removed.length < shortestCommonRun &&
          index > 0 &&
          index < all.length - 1)
    })
  )
  return {
    removed: segmentsOf(
      runs.map(({ changed, removed }) => ({ changed, characters: removed }))
    ),
    added: segmentsOf(
      runs.map(({ changed, added }) => ({ changed, characters: added }))
    )
  }
}
