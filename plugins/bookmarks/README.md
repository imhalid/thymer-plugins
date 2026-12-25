# Bookmarks

The code of a **collection** (not a global plugin) for saved sites. Its Bookmarks view lays them out as cards under their category, each with the site's preview image as its cover, its favicon, domain and description; a chip per category filters them, and an Add bookmark button opens a dialog that takes the link and what it is.

![The Bookmarks view: category chips with counts and the Add bookmark button above sections for Fonts, Inspiration and Tools, each with cards showing a cover, favicon, title, domain and description; the pointer is on a card, showing its delete and open-page buttons](images/overview.png)

## The collection

The collection has the fields **URL** (url), **Description** (text) and **Category** (choice, one per bookmark). `plugin.json` holds them, the Category choices (Components, Effects, Generators, Assets, Fonts, Inspiration, Tools, Dev, AI, Books, Fun), the custom Bookmarks view, and Gallery, Table and List views. The code finds the fields by their labels, and the view must be in the configuration with `"type": "custom"` and the label `Bookmarks`.

## The Bookmarks view

The cards are laid out in one section per category, in the order the Category field lists them, then Other for bookmarks without one; within a section they are sorted by title.

- **Cover.** The record's banner is the card's cover, fading into the card. Without one, a cover is drawn for the site: soft shapes placed by its domain (so each site keeps its own), ordered-dithered in the category's colour.
- **Text.** The favicon and the title on one line (tries `/favicon.ico`, then Google S2 and DuckDuckGo icon fallbacks before falling back to the title's initial), the domain when the title does not already say it, and two lines of description.
- **Colour.** Each card takes the most vivid colour of its cover (or the category's, for a cover with little colour): it is tinted with it, and its edge takes it under the pointer.
- **Clicks & Quick Actions.** A click opens the site. Hovering reveals four corner buttons: **Copy link**, **Edit** (change title, URL, description, category or refresh metadata/cover), **Delete** (with confirmation), and **Open page** (also Cmd/Ctrl-click).
- **Drag-and-drop.** Drag any bookmark card onto a category chip (all categories appear while dragging) or onto another category section to move it immediately.
- **Filtering.** A chip per category, with its count, shows only that category (a second click shows all again); the chosen chip is kept while you switch to another view and back. Thymer's own search bar above the view filters the cards.

## Adding & editing a bookmark

The **Add bookmark** button beside the chips, `Bookmarks: add bookmark` from the command palette, or the **Edit** pencil button on a card opens the unified dialog:

- **Link & live preview.** Once a link is typed or pasted, its favicon appears beside the field and metadata (title, description and cover thumbnail) is fetched live via direct fetch with a CORS-resilient Microlink API fallback. A link on the clipboard is filled in automatically, but no server is asked about it until you go on with it: choose a category, write a title or description, or press refresh. A refresh button lets you re-fetch metadata and cover at any time.
- **Editable fields.** Title and description can be adjusted before saving.
- **Category & TypeSafe Jev auto-classification.** One tile per category, Other among them. Because `api.typesafe.ai` blocks direct browser CORS requests, run `python3 plugins/bookmarks/jev_proxy.py` locally (`http://127.0.0.1:13109/v1/systemone`; it only answers pages of `thymer.com`, plus any given with `--origin`), then set your TypeSafe API key via `Bookmarks: set Jev API key` (or the key button in the dialog; stored locally in `localStorage`), or start the relay with `TYPESAFE_API_KEY` in its environment and press **Ask Jev** once: the plugin then uses the relay's key and keeps none. Pasted links are classified automatically with Jev (`jev-latest`) using a bundled Choice + companion Noul request (calibrated probabilities, mapping low-fit links cleanly to **Other**). Without a key, local domain/keyword heuristics run instead. You can also batch-classify existing uncategorized bookmarks via `Bookmarks: auto-categorize uncategorized (Jev)`.

![The Add bookmark dialog: a link typed in with its favicon beside it, the Dev tile chosen and the button reading Add to Dev](images/add-dialog.png)

Nothing is saved until a valid link and category are chosen, so a bookmark never lands in Other by accident. Esc or a click outside closes the dialog, Cmd/Ctrl+Enter saves, and the arrow keys move between the tiles. Covers are uploaded to Thymer as blobs (falling back to external URL banners if the image host blocks CORS). A link already saved is not added twice.

## Install

Create a collection, open **Edit as Code**, paste `plugin.json` into the **Configuration** tab (it holds the fields, the custom view and the Gallery, Table and List views), `plugin.js` into the code tab and `plugin.css` into the **CSS** tab, and save.
