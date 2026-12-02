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
 * A common run shorter than this between two changes counts as changed,
 * because a lone shared letter inside two unrelated values says nothing about
 * them.
 */
const shortestCommonRun = 2

/**
 * The length of the longest common subsequence of each pair of suffixes.
 *
 * @param {string[]} a
 * @param {string[]} b
 */
const commonSuffixLengths = (a, b) => {
  const lengths = Array.from({ length: a.length + 1 }, () =>
    new Array(b.length + 1).fill(0)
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
  const steps = []
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (a[i] === b[j]) {
      steps.push({ common: true, removed: [a[i++]], added: [b[j++]] })
    } else if (i === a.length || lengths[i][j + 1] >= lengths[i + 1][j]) {
      steps.push({ common: false, removed: [], added: [b[j++]] })
    } else {
      steps.push({ common: false, removed: [a[i++]], added: [] })
    }
  }
  return steps
}

/**
 * Splits two values into alternating runs, each either common to both or
 * holding what each value has in place of the other.
 *
 * @param {string[]} a
 * @param {string[]} b
 */
const runsOf = (a, b) => {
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
 * @param {{ changed: boolean, characters: string[] }[]} pieces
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
