# Plan: `node make.js kanken`

Import `kanji-data/漢検漢字辞典漢字.csv` (from the `kanji-data` submodule) into a `kanken` table.

## The CSV

- **Size:** 6,787 rows in 11 columns, one row per character form (字項):
  `漢検漢字辞典掲載ページ, 字種ID, 字項ID, 漢字テキスト, 漢字画像, 字体, 漢検級, 漢字ペディア, 新字体統合における例外, 漢字ペディアでの表示の例外, 編集に関する注記`
- **Forms (字体):** 5,637 main entries (親字), 644 old forms (旧字), 501 variants (旧字でない異体字) and 5 original forms (元字).
- **Format:** UTF-8 with a byte-order mark and CRLF line endings. There are no quotes and no commas inside fields, so splitting on `,` is safe.
- **Image-only rows:** 537 rows have an empty `漢字テキスト`; for those, `漢字画像` holds the image URL.
- **Duplicates:** 6 characters occur twice, a main entry plus an original form (芸, 缶, 欠, 弁, 予).
- **`漢検級`** is the level at which a kanji is first tested. 10級 + 9級 + 8級 = 80 + 160 + 200 = 440, which matches the 漢検8級 target. The levels follow the 2020 curriculum, so 城 is 7級, unlike KANJIDIC. Old forms carry `1/準1級`.

## Steps

1. **Command in `make.js`**, following the existing subcommands:
   ```js
   cli.command('kanken')
     .argument('[csv]', 'Kanken CSV', 'kanji-data/漢検漢字辞典漢字.csv')
     .argument('[sqlite]', 'SQLite file', 'japanese.sqlite')
     .description('Import Kanken kanji dictionary CSV to kanken table')
   ```
   - Run `DROP TABLE IF EXISTS kanken`, then `CREATE TABLE kanken (info JSON)`, so the command can be rerun.
   - Use the same `pragma synchronous = normal` and `journal_mode = wal` as the other commands.
   - Insert all rows in one transaction with `INSERT INTO kanken VALUES(json(?))`.

2. **Parser `parse_kanken(text)` in `lib.js`**, exported next to `parse_kanjidic`:
   - Remove the byte-order mark, split on `\r?\n`, and skip the header and empty lines.
   - Throw if a row does not have 11 fields.
   - Turn each row into one JSON object with English keys:
     ```json
     {"page": 1, "char_id": "CT-000002", "entry_id": "CE-000002", "kanji": "亜",
      "image": null, "form": "親字", "level": "準2級", "rank": 2.5,
      "kanjipedia": "https://…", "exceptions": null, "notes": null}
     ```
   - **`rank`** is a number that sorts the levels: 10級 = 10 … 3級 = 3, 準2級 = 2.5, 2級 = 2, 準1級 = 1.5, 1級 = 1. `1/準1級` gets 1.5, the easier of the two.
   - Image-only rows get `"kanji": null`, with the URL in `image`.
   - **`exceptions`** holds 新字体統合における例外 and 漢字ペディアでの表示の例外; **`notes`** holds 編集に関する注記. Empty fields become `null`.

3. **Index:** `CREATE INDEX kanken_kanji ON kanken(json_extract(info, '$.kanji'))`.

4. **Tests in `lib.test.js` (jest):**
   - a normal row;
   - an old-form row with `1/準1級`;
   - an image-only row;
   - BOM and CRLF input;
   - the `rank` values.

5. **Makefile target:**
   ```make
   kanken:
   		git submodule update --init kanji-data
   		node make.js kanken
   ```

6. **Checks after the import:**
   - `select count(*) from kanken` returns 6,787;
   - 5,637 rows have `form = '親字'`;
   - main entries with `rank >= 8` total 440;
   - 城 has `level = '7級'`.

## Open choice

- **Target database:** `japanese.sqlite` is the default, because `lib.js` already reads it. The KANJIDIC data used for the 漢検 gap analysis lives in `kanjson.sqlite`; pass that as the second argument to keep the two together.
- **Follow-up:** use `kanken.level` instead of KANJIDIC grades for the in-level / out-of-level split of decks 1/2 against 7/8.

## Workflow

New branch, one commit per step (parser + tests, command, Makefile), then a PR.

## Result

Implemented on `kanken-import`, and all checks pass:

| Check | Result |
|---|---|
| Rows | 6,787 |
| Main entries (親字) | 5,637 |
| Main entries in 10–8級 | 440 |
| 城 | 7級 |
| Lookup by kanji | uses the `kanken_kanji` index |
| Second run | still 6,787 rows |

Differences from the plan:

- **Tests** are in a new file, `kanken.test.js`. `lib.test.js` already crashes in `has_kanji`, and it calls `target_word` against the live Anki collection.
- **474 rows have level `配当外`** (outside every Kanken level), which the plan did not list. They get `rank: null`.
