const sqlite3 = require("sqlite3");
const {post, kanken_rank} = require("./lib");

const DECK = {
  write: "Japans::1-意味書く",
  hear_write: "Japans::2-聞く書く",
  write_out: "Japans::7-意味書く級外",
  hear_write_out: "Japans::8-聞く書く級外",
}
// 漢検8級 covers grades 1–3, so its kanji and every easier level are in scope by default
const IN_LEVEL_RANK = 8
const KANJI = /[㐀-䶿一-鿿々\u{20000}-\u{3134F}]/gu

const kanji_in = (text) => [...new Set(text.match(KANJI) || [])]

const clean_kanji_field = (value) => (value || "").replace(/<[^>]+>/g, "").replace(/\s|&nbsp;/g, "")

const normalize_level = (level) => {
  let text = String(level)
  return text.endsWith("級") ? text : `${text}級`
}

const missing_kanji_of = (word, writable) => kanji_in(word).filter(kanji => !writable.has(kanji))

const by_frequency = (frequency) => (a, b) =>
  (frequency.get(a.kanji) || Infinity) - (frequency.get(b.kanji) || Infinity)

const query_all = (sql) => new Promise((resolve, reject) => {
  let db = new sqlite3.Database("japanese.sqlite", sqlite3.OPEN_READONLY)
  db.all(sql, (err, rows) => {
    db.close()
    err ? reject(err) : resolve(rows)
  })
})

// A kanji can have several dictionary entries; prefer the main entry (親字) and, among those, the easiest level.
// Variants without a level of their own share the level of their main entry through char_id.
const load_kanken = async () => {
  let rows = await query_all(`SELECT json_extract(info, '$.kanji') AS kanji, json_extract(info, '$.level') AS level,
                                     json_extract(info, '$.form') AS form, json_extract(info, '$.char_id') AS char_id
                              FROM kanken`)
  let best = new Map()
  let main_by_char = new Map()
  let better = (a, b) => !b || (a.form === "親字") > (b.form === "親字") ||
    ((a.form === "親字") === (b.form === "親字") && a.rank > b.rank)
  for (let row of rows) {
    let rank = row.level ? kanken_rank(row.level) : null
    if (rank === null) continue
    let entry = {level: row.level, rank, form: row.form}
    if (better(entry, best.get(row.kanji))) best.set(row.kanji, entry)
    if (row.form === "親字" && better(entry, main_by_char.get(row.char_id))) main_by_char.set(row.char_id, entry)
  }
  for (let row of rows) {
    if (!best.has(row.kanji) && main_by_char.has(row.char_id)) {
      best.set(row.kanji, {...main_by_char.get(row.char_id), variant: true})
    }
  }
  return best
}

const load_frequency = async () => {
  let rows = await query_all(`SELECT json_extract(info, '$.kanji') AS kanji, json_extract(info, '$.frequency') AS frequency
                              FROM kanji WHERE json_extract(info, '$.frequency') > 0`)
  return new Map(rows.map(row => [row.kanji, row.frequency]))
}

const cards_with_kanji = async (query) => {
  let ids = (await post("findCards", {query})).result
  if (ids.length === 0) return []
  let cards = (await post("cardsInfo", {cards: ids})).result
  return cards.map(card => ({
    id: card.cardId,
    note: card.note,
    deck: card.deckName,
    model: card.modelName,
    ord: card.ord,
    suspended: card.queue === -1,
    kanji: clean_kanji_field(card.fields.kanji?.value),
  }))
}

const active_single_kanji = async (deck) =>
  (await cards_with_kanji(`"deck:${deck}" -is:suspended`)).filter(card => [...card.kanji].length === 1)

const change_deck = async (cards, deck) => {
  let result = await post("changeDeck", {cards: cards.map(card => card.id), deck})
  if (result.error) throw new Error(result.error)
}

const promote_kanji = async (count, {level, dryRun} = {}) => {
  let [kanken, frequency] = await Promise.all([load_kanken(), load_frequency()])
  let wanted = level && normalize_level(level)
  let candidates = (await active_single_kanji(DECK.write_out))
    .filter(card => !wanted || kanken.get(card.kanji)?.level === wanted)
    .sort(by_frequency(frequency))
  let selected = candidates.slice(0, parseInt(count))

  for (let card of selected) {
    console.log(card.kanji, frequency.get(card.kanji) || "-", kanken.get(card.kanji)?.level || "-", card.model)
  }
  console.log(`${selected.length} of ${candidates.length} ${wanted || ""} kanji from ${DECK.write_out} to ${DECK.write}`)
  if (!dryRun && selected.length) await change_deck(selected, DECK.write)
}

const writable_kanji = async (kanken) => {
  let writable = new Set([...kanken].filter(([, entry]) => entry.rank >= IN_LEVEL_RANK).map(([kanji]) => kanji))
  for (let card of await active_single_kanji(DECK.write)) writable.add(card.kanji)
  writable.add("々")
  return writable
}

const promote_words = async ({dryRun} = {}) => {
  let writable = await writable_kanji(await load_kanken())
  let cards = await cards_with_kanji(`"deck:${DECK.hear_write_out}"`)
  let move = cards.filter(card => missing_kanji_of(card.kanji, writable).length === 0)
  let blocked = cards.filter(card => missing_kanji_of(card.kanji, writable).length === 1)

  console.log(`move ${move.length}:`, move.map(card => card.kanji).join(" "))
  console.log(`one kanji short ${blocked.length}, e.g.:`,
    blocked.slice(0, 30).map(card => `${card.kanji}[${missing_kanji_of(card.kanji, writable).join("")}]`).join(" "))
  if (!dryRun && move.length) await change_deck(move, DECK.hear_write)
}

const uncovered_kanji = async (level) => {
  let wanted = normalize_level(level)
  let [kanken, frequency] = await Promise.all([load_kanken(), load_frequency()])
  let covered = new Set((await active_single_kanji(DECK.write)).map(card => card.kanji))
  let in_level = (entry) => entry.level === wanted && entry.form === "親字" && !entry.variant
  let missing = [...kanken].filter(([kanji, entry]) => in_level(entry) && !covered.has(kanji))
    .map(([kanji]) => ({kanji}))
    .sort(by_frequency(frequency))

  let all = missing.length && await cards_with_kanji(
    `(note:OnKanji OR note:KunYomi) (${missing.map(m => `kanji:${m.kanji}`).join(" OR ")})`)
  for (let {kanji} of missing) {
    let cards = (all || []).filter(card => card.kanji === kanji && card.ord === 0)
    let status = cards.length === 0 ? "no note"
      : cards.map(card => `${card.model} in ${card.deck}${card.suspended ? " (suspended)" : ""}`).join(", ")
    console.log(kanji, frequency.get(kanji) || "-", status)
  }
  let total = [...kanken.values()].filter(in_level).length
  console.log(`${total - missing.length} of ${total} ${wanted} kanji have an active card in ${DECK.write}`)
}

module.exports = {
  kanji_in,
  clean_kanji_field,
  normalize_level,
  missing_kanji_of,
  promote_kanji,
  promote_words,
  uncovered_kanji,
}
