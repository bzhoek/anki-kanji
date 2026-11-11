const {parse_kanken, kanken_rank} = require('./lib')

const HEADER = '漢検漢字辞典掲載ページ,字種ID,字項ID,漢字テキスト,漢字画像,字体,漢検級,漢字ペディア,新字体統合における例外,漢字ペディアでの表示の例外,編集に関する注記'

describe('kanken rank', () => {
  test('plain levels', () => {
    expect(kanken_rank('10級')).toBe(10)
    expect(kanken_rank('8級')).toBe(8)
    expect(kanken_rank('1級')).toBe(1)
  })
  test('pre levels', () => {
    expect(kanken_rank('準2級')).toBe(2.5)
    expect(kanken_rank('準1級')).toBe(1.5)
  })
  test('combined level takes the easier one', () => {
    expect(kanken_rank('1/準1級')).toBe(1.5)
  })
  test('outside all levels', () => {
    expect(kanken_rank('配当外')).toBeNull()
  })
})

describe('parse kanken', () => {
  test('main entry', () => {
    const [row] = parse_kanken(`${HEADER}\n1,CT-000002,CE-000002,亜,,親字,準2級,https://www.kanjipedia.jp/kanji/0000000500,,,`)
    expect(row).toEqual({
      page: 1, char_id: 'CT-000002', entry_id: 'CE-000002', kanji: '亜', image: null, form: '親字',
      level: '準2級', rank: 2.5, kanjipedia: 'https://www.kanjipedia.jp/kanji/0000000500',
      exceptions: null, notes: null,
    })
  })
  test('old form with combined level', () => {
    const [row] = parse_kanken(`${HEADER}\n1,CT-000002,CE-000003,亞,,旧字,1/準1級,https://www.kanjipedia.jp/kanji/0000000500,,,`)
    expect(row.form).toBe('旧字')
    expect(row.rank).toBe(1.5)
  })
  test('image-only entry', () => {
    const [row] = parse_kanken(`${HEADER}\n8,CT-000028,CE-000031,,https://www.kanjipedia.jp/common/images/kanji/180/std_E598.png,親字,1級,https://www.kanjipedia.jp/kanji/0000032400,,,`)
    expect(row.kanji).toBeNull()
    expect(row.image).toBe('https://www.kanjipedia.jp/common/images/kanji/180/std_E598.png')
  })
  test('remarks', () => {
    const [row] = parse_kanken(`${HEADER}\n100,CT-000100,CE-000100,芸,,元字,1級,,元の芸,,漢字ペディア非掲載`)
    expect(row.exceptions).toBe('元の芸')
    expect(row.notes).toBe('漢字ペディア非掲載')
  })
  test('byte order mark, CRLF and trailing newline', () => {
    const rows = parse_kanken(`﻿${HEADER}\r\n1,CT-000001,CE-000001,丫,,親字,1級,,,,\r\n`)
    expect(rows).toHaveLength(1)
    expect(rows[0].kanji).toBe('丫')
  })
  test('wrong number of fields', () => {
    expect(() => parse_kanken(`${HEADER}\n1,CT-000001,亜`)).toThrow('Expected 11 fields')
  })
})
