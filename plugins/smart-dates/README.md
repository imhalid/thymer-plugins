# Smart Dates

Date words typed in a line, in Turkish or English ("yarın sabah", "2 gün önce", "saat 5", "geçen sene aralık", "tomorrow at 3pm", "next monday", "three days after"), become Thymer date tags. While you type in a line, the phrases it found get a dotted violet underline; once the caret has left the line, each phrase is replaced by a date tag.

![A line being typed in: "tomorrow at 3pm" has a dotted underline, the other lines are not marked](images/overview.png)

## What it does

- The underline shows only on the line the caret is in, and nothing in the line changes while you are in it (changing it then would race your typing).
- Once the caret has left the line and Thymer has saved it, each phrase becomes a date tag. While you are in another app nothing is changed, since the caret may still be in the line. A week, a month or a year stays a range; a day with a time gets the time.
- Only lines typed in (or pasted) on this device are changed, never lines written by MCP, imports, other plugins or another device.
- A tag you remove by hand stays text: that phrase is not turned again in that line.
- Text inside code, links, tags, mentions, references and existing date tags is skipped, as are code blocks. Text, task, list, heading and quote lines are changed.

![A Turkish line: "Yarın sabah 9da" and "2 gün sonra" are underlined](images/turkish.png)

## What it understands

Numbers can be digits, half-hours (`1.5`, `1,5`, `bir buçuk`), or words (`iki`, `üç`, `on beş`, `yirmi beş`, `yüz on`, `two`, `fifteen`, `twenty-five`, `a`, `an`). All Turkish letters (`ç`, `ğ`, `ı`, `ö`, `ş`, `ü`) also match their ASCII equivalents (`yarin`, `dun`, `carsamba`, `gecen hafta`, `15 subat`, `5 bucukta`). Turkish phrases may carry case endings (`yarına`, `pazartesinden`, `gelecek cumadan`, `sabah 9da`, `saat 5te`).

| | Turkish | English |
| --- | --- | --- |
| Days | `bugün`, `yarın`, `dün`, `öbür gün`, `yarından sonra`, `evvelsi gün`, `ertesi gün`, `ay sonu`, `ay başı`, `yıl sonu`, `yılbaşı` | `today`, `tomorrow`, `yesterday`, `day after tomorrow`, `day before yesterday`, `next day`, `end of month` (`eom`), `end of week` (`eow`), `end of year` (`eoy`) |
| Weekdays | `pazartesi`, `haftaya salı`, `geçen hafta çarşamba`, `gelecek cuma`, `pzt 14:00`, `cmt`, `gelecek pzt` | `monday`, `next friday`, `last week monday`, `this thursday`, `mon 3pm`, `next fri` |
| Ranges, weekends & quarters | `pazartesiden cumaya`, `15-20 aralık`, `15 ile 20 aralık arası`, `28 aralık - 5 ocak`, `pzt - cum`, `bu hafta sonu`, `gelecek hafta sonu`, `2. çeyrek`, `gelecek çeyrek` | `monday to friday`, `mon-fri`, `dec 15-20`, `this weekend`, `next weekend`, `last weekend`, `2026 Q2`, `this/next/last quarter` |
| Weeks, months, years | `geçen hafta`, `gelecek ay`, `bu yıl`, `önümüzdeki sene`, `haftaya`, `seneye` | `last week`, `next month`, `this year` |
| Counted | `2 gün önce`, `üç gün sonra`, `15 dk sonra`, `2 sa önce`, `1.5 saat sonra`, `bir buçuk saat sonra`, `yarım saat önce` | `3 days ago`, `three days after`, `15 mins later`, `2 hrs ago`, `in 1.5 hours`, `half an hour ago`, `in a fortnight` |
| Dates | `15 aralık`, `15 ara`, `15 aralık 2025`, `aralık 2025`, `geçen aralık`, `geçen sene aralık`, `15.12.2025`, `2025-12-15` | `december 15`, `15th of december`, `dec 15, 2025`, `december 2025`, `last december`, `last year december` |
| Times & time ranges | `saat 5`, `saat 5'i çeyrek geçe`, `saat 5'e 10 kala`, `5 buçukta`, `sabah 9'da`, `14:00-16:00`, `saat 2-4`, `10'dan 12'ye`, `yarın 14:00-16:00` | `3pm`, `quarter past 5`, `quarter to 5`, `half past 8am`, `14:00-16:00`, `2-4pm`, `tomorrow 3pm - 5pm`, `noon`, `midnight` |
| Parts of a day | `bu sabah`, `bu öğleden sonra`, `bu akşam`, `bu gece`, `bu akşam 8'de`, `bu akşam 8 buçukta` | `this morning`, `this afternoon`, `this evening`, `tonight`, `tonight at 8` |

A day and a time next to each other are one tag: `yarın sabah`, `yarın saat 5`, `pazartesi akşam`, `tomorrow at 3pm`, `monday evening`, `5pm tomorrow`. A time alone becomes a time tag. A part of the day alone (`akşam`, `evening`) is not a date. A bare hour from 1 to 6 means the afternoon (`saat 5` is 17:00). An hour next to `bu akşam`, `tonight` and the like is an hour of that part of the day (`tonight at 8` is 20:00, `bu gece 2'de` is 02:00 the next morning). Some words are only dates with a qualifier, since they are often plain words: a month name alone (`may`, `ekim`), and `pazar` and `cuma` without `günü` or a word like `gelecek`. Days counted from something other than now (`sınavdan 2 gün önce`, `2 days before the exam`) are left as text, since the day they count from is not known; so are ordinary words that only look like dates (`this may be wrong`, `15 ara verdim`, `Dune`) and durations like `10:20:33`. Dates with dots or slashes are read day first. Counted days are a single day; counted weeks and months are ranges; counted hours and minutes are a time from now.

## Commands

- `Smart Dates: turn on/off` turns the plugin on or off and saves that as `enabled` under `custom` in the plugin's configuration.
- `Smart Dates: turn dates in the current line into tags now` converts the caret's line straight away, including phrases whose tags were removed by hand.

## How it works

The underline is the CSS Custom Highlight API (`::highlight(sd-date)` in `plugin.css`, with a darker variant on light themes); nothing is inserted into the line. The plugin listens to Thymer's line events for lines changed on this device and polls while some are waiting for the caret to leave. Each phrase is turned into the English that Thymer's own date parser reads (`DateTime.parseDateTimeString`), so ranges stay ranges there, and a time is put on the day with `setTime`; the line's text segments are then replaced with date segments.

## Install

A global plugin: create one (Plugins → New → Global plugin), open **Edit Code**, paste `plugin.js` into the code tab, `plugin.css` into the **CSS** tab and `plugin.json` into the **Configuration** tab, and save.
