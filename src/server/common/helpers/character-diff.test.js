import { characterDiff } from './character-diff.js'

describe('characterDiff', () => {
  test('Should mark nothing changed in two equal values', () => {
    expect(characterDiff('Kolkata', 'Kolkata')).toEqual({
      removed: [{ text: 'Kolkata', changed: false }],
      added: [{ text: 'Kolkata', changed: false }]
    })
  })

  test('Should mark the characters each value has that the other lacks', () => {
    expect(characterDiff('Unit 4', 'Unit 5')).toEqual({
      removed: [
        { text: 'Unit ', changed: false },
        { text: '4', changed: true }
      ],
      added: [
        { text: 'Unit ', changed: false },
        { text: '5', changed: true }
      ]
    })
  })

  test('Should mark characters only one value has, leaving the other value unchanged', () => {
    expect(characterDiff('Mill Road', 'Mill Road North')).toEqual({
      removed: [{ text: 'Mill Road', changed: false }],
      added: [
        { text: 'Mill Road', changed: false },
        { text: ' North', changed: true }
      ]
    })
  })

  test('Should mark changes in the middle and keep the common text around them', () => {
    expect(characterDiff('12 Mill Road', '12 Mile Road')).toEqual({
      removed: [
        { text: '12 Mil', changed: false },
        { text: 'l', changed: true },
        { text: ' Road', changed: false }
      ],
      added: [
        { text: '12 Mil', changed: false },
        { text: 'e', changed: true },
        { text: ' Road', changed: false }
      ]
    })
  })

  test('Should count a single common character between changes as changed, so unrelated values are not speckled', () => {
    expect(characterDiff('Kolkata', 'Howrah')).toEqual({
      removed: [{ text: 'Kolkata', changed: true }],
      added: [{ text: 'Howrah', changed: true }]
    })
  })

  test('Should keep a single common character at the start unchanged', () => {
    expect(characterDiff('12 Mill Road', '14 Mill Road')).toEqual({
      removed: [
        { text: '1', changed: false },
        { text: '2', changed: true },
        { text: ' Mill Road', changed: false }
      ],
      added: [
        { text: '1', changed: false },
        { text: '4', changed: true },
        { text: ' Mill Road', changed: false }
      ]
    })
  })

  test('Should keep a single common character at the end unchanged', () => {
    expect(characterDiff('12 Mill Road', '12 Mill Rd')).toEqual({
      removed: [
        { text: '12 Mill R', changed: false },
        { text: 'oa', changed: true },
        { text: 'd', changed: false }
      ],
      added: [{ text: '12 Mill Rd', changed: false }]
    })
  })

  test('Should keep a character outside the basic plane whole', () => {
    expect(characterDiff('Café 😀', 'Café 😁')).toEqual({
      removed: [
        { text: 'Café ', changed: false },
        { text: '😀', changed: true }
      ],
      added: [
        { text: 'Café ', changed: false },
        { text: '😁', changed: true }
      ]
    })
  })

  test('Should mark the whole of a value when the other is empty', () => {
    expect(characterDiff('', 'Howrah')).toEqual({
      removed: [],
      added: [{ text: 'Howrah', changed: true }]
    })
  })
})
