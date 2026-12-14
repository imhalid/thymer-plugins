# thymer-plugins

Personal plugins and a theme for [Thymer](https://thymer.com). Each one has its own README with screenshots: click a name.

## Writing and the caret

| | Plugin | What it does |
| --- | --- | --- |
| <img src="plugins/caretfx-v2/images/overview.png" width="200"> | [CaretFx-v2](plugins/caretfx-v2) | 24 carets ported from Ryudit (Slime, Mizan, CRT, Mario, Ink, Lock-on, ...), with live tiles, a colour tuner on each and modifiers |
| <img src="plugins/cursor-fx/images/overview.png" width="200"> | [Cursor FX](plugins/cursor-fx) | Click effects and pointer trails in five presets (Frost, Arcane, Festival, Sweetheart, Quiet), drawn as WebGL particles |
| <img src="plugins/dontspy/images/overview.png" width="200"> | [DontSpy](plugins/dontspy) | A lock in each panel's title bar that masks its text from onlookers, in nine looks, except around the caret |
| <img src="plugins/smart-dates/images/overview.png" width="200"> | [Smart Dates](plugins/smart-dates) | Turkish and English date words in a line become Thymer date tags once the caret leaves the line |
| <img src="plugins/markdown-fix/images/overview.png" width="200"> | [Markdown Fix](plugins/markdown-fix) | Draws the pipe tables and mermaid blocks that Thymer's Markdown import leaves as plain text, without editing the notes |
| <img src="plugins/font-loader/images/overview.png" width="200"> | [Font Loader](plugins/font-loader) | Upload font files or pick system or web fonts for Thymer's interface, editor, headings and code |

## Pages, dashboards and the sidebar

| | Plugin | What it does |
| --- | --- | --- |
| <img src="plugins/watercolor-banner/images/overview.png" width="200"> | [Watercolor Banner](plugins/watercolor-banner) | A pencil-and-watercolour landscape at the top of each page (ten scenes, time-of-day light, live weather, custom palettes & paper textures), a sketchbook page at the bottom and geometry studies on the start screen |
| <img src="plugins/calendar-plus/images/overview.png" width="200"> | [Calendar Plus](plugins/calendar-plus) | Thymer's date picker with its days as tiles, tinted by how much changed that day, and a Today button |
| <img src="plugins/bookmarks/images/overview.png" width="200"> | [Bookmarks](plugins/bookmarks) | A collection for saved sites: cards by category with covers and favicons, category chips and an Add bookmark dialog |
| <img src="plugins/achievements/images/overview.png" width="120"> | [Mascot](plugins/achievements) | A small 3D knight at the top of the sidebar that watches the pointer, nods while you type and salutes |
| | [HUD Sounds](plugins/hud-sounds) | Short synthesized sounds for tasks, lines, menus and page changes, panned to where they happen; nothing loaded |
| | [BetterSidebar](plugins/better-sidebar) | The sidebar opens and closes on a curve, and its rows stay in place while it moves instead of vanishing |

## Better UI

Restyles of Thymer's own interface as dark tinted cards, made to go together.

| | Plugin | What it does |
| --- | --- | --- |
| <img src="plugins/better-code/images/overview.png" width="200"> | [BetterCode](plugins/better-code) | Code blocks with line numbers, a language pill and a Copy button; a quieter start screen with a greeting and the date |
| <img src="plugins/better-dialogs/images/overview.png" width="200"> | [BetterDialogs](plugins/better-dialogs) | Dialogs, confirmations and settings as dark tinted cards with a soft entrance and glowing buttons |
| <img src="plugins/better-menus/images/overview.png" width="200"> | [BetterMenus](plugins/better-menus) | The / and @ menus, dropdowns and context menus with coloured icon chips; recently used blocks first |
| <img src="plugins/better-palette/images/overview.png" width="200"> | [BetterPalette](plugins/better-palette) | The command palette restyled, with your recently used commands listed first |
| <img src="plugins/better-refs/images/overview.png" width="200"> | [BetterRefs](plugins/better-refs) | Line references, backlink counts, the References section and the backlinks popup as tinted cards and chips |
| <img src="plugins/better-search/images/overview.png" width="200"> | [BetterSearch](plugins/better-search) | The search panel as tinted cards, with the query's words highlighted in the results |
| <img src="plugins/better-task/images/overview.png" width="200"> | [BetterTask](plugins/better-task) | Vector task status icons with colours, animations and bursts, subtask progress rings, Alt+click custom statuses and smart task paste |
| <img src="plugins/better-toast/images/overview.png" width="200"> | [BetterToast](plugins/better-toast) | Toasts as dark tinted cards coloured by kind, stacked by their real height, sliding away when dismissed |
| <img src="plugins/better-tooltip/images/overview.png" width="200"> | [BetterTooltip](plugins/better-tooltip) | Tooltips as small rounded pills with keyboard chips and a soft spring-in |
| <img src="plugins/better-views/images/overview.png" width="200"> | [BetterViews](plugins/better-views) | Collection boards, tables, gallery and list cards as tinted cards with chip-style property pills |

## Themes

| | Theme | What it is |
| --- | --- | --- |
| <img src="themes/better-dark-paper/images/overview.png" width="200"> | [Better Dark Paper](themes/better-dark-paper) | Thymer's Dark Paper in charcoal night tones, without its green cast, built from Thymer's own CSS |

## Install a plugin

Most of these are global plugins:

1. In Thymer, create a new **global plugin** (Plugins → New → Global plugin).
2. Open **Edit Code** and paste the contents of the plugin's `plugin.js` into the code tab.
3. Paste the plugin's `plugin.css` into the **CSS** tab.
4. Paste the plugin's `plugin.json` into the **Configuration** tab and save.

Some differ: Bookmarks is a collection plugin, and Mascot and Cursor FX are pasted from a built file. Each plugin's README says how it is installed.

The screenshots were taken outside Thymer, with each plugin's own code and CSS running on a copy of Thymer's page and stylesheet with made-up content.
