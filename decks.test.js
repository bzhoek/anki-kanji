const {kanji_in, clean_kanji_field, normalize_level, missing_kanji_of} = require('./decks')

describe('kanji_in', () => {
  test('unique kanji, without kana', () => {
    expect(kanji_in('連れて行く')).toEqual(['連', '行'])
    expect(kanji_in('人々')).toEqual(['人', '々'])
  })
  test('supplementary plane kanji', () => {
    expect(kanji_in('𠀋')).toEqual(['𠀋'])
  })
  test('no kanji', () => {
    expect(kanji_in('たくさん')).toEqual([])
  })
})

describe('clean_kanji_field', () => {
  test('strips markup and whitespace', () => {
    expect(clean_kanji_field('<b>厳しい</b> ')).toBe('厳しい')
    expect(clean_kanji_field('お巡り&nbsp;さん')).toBe('お巡りさん')
    expect(clean_kanji_field(undefined)).toBe('')
  })
})

describe('normalize_level', () => {
  test('adds the level suffix', () => {
    expect(normalize_level('7')).toBe('7級')
    expect(normalize_level('準2')).toBe('準2級')
    expect(normalize_level('6級')).toBe('6級')
  })
})

describe('missing_kanji_of', () => {
  test('lists kanji that are not writable yet', () => {
    let writable = new Set(['必', '々'])
    expect(missing_kanji_of('必要な', writable)).toEqual(['要'])
    expect(missing_kanji_of('必々', writable)).toEqual([])
  })
})
