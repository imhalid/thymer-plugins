# CaretFx-v2 (Slime-Man Edition)

Focused, lightweight physics caret for Thymer's editor combining **firm SDF Slime** and **Back-man**.

## Carets

Pick one from the settings page (`CaretFx-v2: open settings`) or cycle with `CaretFx-v2: next caret`.

| Caret | Tag | What it does |
| --- | --- | --- |
| **Slime-Man** *(default)* | Firm + Eater | Firm SDF Slime while typing and jumping lines; morphs into Back-man to chomp and swallow deleted letters on Backspace / Delete. |
| **Slime** | Firm SDF | Standalone firm SDF gel caret with tunable firmness (`0%` soft → `100%` rigid, default `68%`). |
| **Back-man** | Eater | Standalone letter-eating caret on erase, with optional Jelly stretch. |

## Modifiers & Tuning

- **Slime firmness** (default `68%` — Katı) – adjusts spring stiffness, damping, sway limits, and jump strand length live. Double-click the slider to reset to `68%`.
- **Letter bounce** (on by default) – each typed letter stamps in and sends a subtle ripple back along the line.
- **Sleepy caret** (on by default) – breathes and floats z's after `sleepAfterMs` (default 5s) of rest, idling at 0% CPU.
- **Jelly stretch (Back-man)** (on by default) – spring smear trail on standalone Back-man.
- **Confetti** – ticking off a task launches physical confetti tinted with the active caret's colour.
- **OKLCH Colour Tuner** – gear button on each tile adjusts Hue, Chroma, Lightness, and Opacity live.

## Commands

- `CaretFx-v2: open settings`
- `CaretFx-v2: next caret`
- `CaretFx-v2: toggle jelly (Back-man)`
- `CaretFx-v2: toggle letter bounce`
- `CaretFx-v2: toggle sleepy caret`

## Configuration (`custom`)

```json
{
  "caret": "SlimeMan",
  "firmness": 0.68,
  "jelly": true,
  "bounce": true,
  "sleep": true,
  "sleepAfterMs": 5000
}
```
