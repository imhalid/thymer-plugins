# Keys

The code of a **collection** (not a global plugin) for API keys, tokens, passwords, logins, recovery codes and keystores. Its Keys view lays them out as cards under their kind, every value hidden as dots until you ask for it, with a copy button on each. It takes the place of BetterViews, which is retired.

## The collection

The collection has the fields **Value** (text), **Username** (text), **Note** (text) and **Kind** (choice: API key, Token, Password, Login, Recovery code, Keystore, Secret). `plugin.json` holds them, the custom Keys view, and Table and List views. The code finds the fields by their labels, and the view must be in the configuration with `"type": "custom"` and the label `Keys`. The Table and List views leave Value out, so they never show a key.

## The Keys view

- **Cards.** One section per kind, in the order the Kind field lists them, then Other. Each card shows the kind's icon, the name (a click opens the record in the other panel) and a row per value.
- **Hidden values.** A value is drawn as dots, and the value itself is not put on the page. The eye button shows it for 30 seconds; leaving the view hides it again.
- **Copy.** The copy button (or a click on the dots) puts the value on the clipboard. 45 seconds later it is taken off again, if nothing else has been copied since. The clipboard can only be read while Thymer has the focus, so if you are in another app by then it is taken off as soon as you come back; if that fails, a message says so.
- **Several rows.** A value of several `Label: value` lines, such as a keystore report, is shown as a row per line, each with its own eye and copy. The type, alias, fingerprints, path and date are shown as they are; passwords stay hidden. A login's username is a row of its own, shown.
- **Filtering.** A chip per kind, with its count, shows only that kind. Thymer's own search bar above the view filters the cards.
- **Delete.** The trash button on a card asks first, then moves the key to Thymer's trash.

## Adding a key

**Add key** (or `Keys: add key` from the command palette) asks for a name, the value (typed as dots, the eye shows it), an optional username and the kind. The kind is guessed from what you type until you choose one: `re_…` and `apikey_…` are API keys, `github_pat_…` is a token, a label with "password" or "şifre" is a password. Pasting a single `KEY=VALUE` line fills both Name and Value automatically; pasting several `.env` lines offers to open the `.env` dialog (or saves them together as a multi-row card). A value already saved is not added twice. Cmd/Ctrl+Enter adds.

## Adding from `.env`

**.env** (or `Keys: add from .env` from the command palette) accepts pasted `KEY=VALUE` lines (with optional `export `, quoted values and `#` comments). A quoted value may run over several lines, and a PEM block (`-----BEGIN …-----` to `-----END …-----`) is kept whole, as one key and one row. Each parsed pair is listed with its auto-guessed kind, editable key name and masked value, ready to save either as **Separate keys** (one card per pair) or **One card** (all pairs as labeled rows on a single card, with a copy-all button in its header). Cmd/Ctrl+Enter adds.

## Importing from a page

**Import** (or `Keys: import from a page`) reads a page of notes where keys were written down:

- `resend: re_…`, `admin giriş; …`, `Key password:  …`: one key each, named by what is before the colon.
- A code block of bare tokens under a line like `npm:`: one key per token, named `npm 1`, `npm 2`, …
- An e-mail with its password on the next line: a login.
- A code block holding a report of `Label  value` lines (a keystore's type, alias, fingerprints, passwords): one key of several rows, named by the line above the block.
- Links and plain text are left out; the dialog says how many.

Every key found is listed with its kind, its name (editable) and dots for its value, ticked unless the same value is already saved. Nothing is saved until **Import** is pressed, and the page itself is left as it is.

## Install

Create a collection, open **Edit as Code**, paste `plugin.json` into the **Configuration** tab, `plugin.js` into the code tab and `plugin.css` into the **CSS** tab, and save. Or, with the collection named Keys and Thymer's MCP access set to readwrite, `python3 plugins/push.py keys` sends the code and CSS.
