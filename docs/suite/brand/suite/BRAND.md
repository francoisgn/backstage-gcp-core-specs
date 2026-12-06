# GCP plugin suite for Backstage: visual identity

One family, one accent per plug-in (SUITE.md §8). This file documents the banner (1280×320) and social preview
(1280×640) of every plug-in and the suite banner, and how to regenerate them.

## Files

| Path | Size | Use |
|---|---|---|
| `<plugin-id>/banner.{html,png}` | 1280×320 | README header (`docs/assets/banner.png` in the plug-in repository) |
| `<plugin-id>/social-preview.{html,png}` | 1280×640 | GitHub social preview (repository settings, set by the operator) |
| `suite/banner.{html,png}` | 1280×320 | "Part of the suite" section, `backstage-gcp-core` README |
| `_build/build.js` | | Single source: tokens, layout, copy, mock-ups; writes every HTML and renders every PNG |
| `_build/fonts/` | | Roboto 400/500/700/900 and Roboto Mono 500/700, latin subset, woff2 (SIL OFL 1.1, `OFL-Roboto.txt`) |

`apigee-explorer` keeps its existing images (`backstage-apigeeX-explorer/docs/assets/`); it appears in the suite
banner and in the suite mark with its teal accent.

## Palette

| Token | Value | Use |
|---|---|---|
| Background | `#121417` | Every image |
| Text | `#E6E6E6`; titles `#FFFFFF`; promise `#D4D7DB` | Text column |
| Suite accent | `#9BF0E1` (Backstage teal) | Suite banner, `apigee-explorer` |
| Chip fill / border | `rgba(36,39,43,.92)` / `#4A4F55` | Feature chips |
| Mark text | `#9AA0A6`, "GCP Backstage Plugins" in `#E6E6E6` | Suite mark |

| Plug-in | Accent (SUITE §8) | Text tint (title, eyebrow; legible on the dark base) | Mock-up header gradient |
|---|---|---|---|
| gcp-core | `#9AA0A6` graphite | `#C4C8CD` | `#3C4043` → `#5F6368` |
| gca-license-manager | `#A142F4` violet | `#C58AF9` | `#4A1580` → `#7B2BC4` |
| looker-core-admin | `#4285F4` blue | `#8AB4F8` | `#123F8C` → `#2A64C8` |
| gcp-spend-protection | `#F29900` amber | `#FBBC5A` | `#7A4100` → `#AD6200` |
| gcp-api-allowlist | `#1E8E3E` green | `#6CCB8A` | `#0B4F20` → `#167232` |
| apigee-explorer | `#9BF0E1` teal | `#9BF0E1` | `#005B4B` → `#187656` |

The accent drives three radial glows behind the mock-up (alpha .16 to .36), the mock-up's outline and halo, the
selected sidebar item, the first chip's marker and the plug-in's dot in the suite mark. The tint (a lighter step of
the accent) is used for text, because the raw violet, blue and green are too dark to read on `#121417` at thumbnail
size. Status colours inside the mock-ups are the Backstage light-theme ones (green `#1DB954`, red `#E22134`, amber
`#F29900`, blue `#1A73E8`).

## Typography

- Roboto (900 titles, 700 bold and chips, 500 eyebrow and mark, 400 body), Roboto Mono (500/700) for identifiers
  and amounts in the mock-ups. Embedded in each HTML as base64 woff2, so rendering needs no network; fallback stack
  `"Helvetica Neue", Helvetica, Arial, sans-serif` and `ui-monospace, "DejaVu Sans Mono", monospace`.
- Diagrams (not covered here) use Excalifont (SUITE §8).

| Element | Social 1280×640 | Banner 1280×320 |
|---|---|---|
| Eyebrow (accent tint) | 23 px / 500 | 19 px / 500 |
| Title (white + accent word) | 100 px / 900, -2.5 px tracking, two lines | 72 px / 900, -1.8 px, one line |
| Promise (one sentence, two bold phrases) | 33 px / 400, max 610 px wide | 24 px / 400, one line (shorter wording) |
| Chips | 25 px / 700 | 19 px / 700 |
| Suite mark | 18 px / 500 | 14 px / 500 |

Single-line elements carry `data-fit="<px>"`: a small script shrinks the font size until the line fits, so a longer
name never overflows; the render waits for it (`body[data-ready]`).

## Layout grid

- 40 px background grid (`rgba(255,255,255,.045)`), masked in from 35 % to 75 % of the width, so the text column
  sits on a plain background and the grid shows behind the mock-up.
- Left margin 56 px for every text element.
- Social: text column x 56, y 48 to 592, width 640; eyebrow, title, promise from the top, chips pinned to the
  bottom. Mock-up window 580 px wide at x 672, y 110, perspective 1500 px, `rotateY(-13deg) rotateX(5deg)
  rotateZ(1deg) scale(.9)`. Suite mark top right (right 44, top 34).
- Banner: text column x 56, width 760, vertically centred: eyebrow, title, promise, chips. The same window at
  x 772, y -14, `scale(.62)`; rows marked `.xs` (fourth table row, footers) are hidden so it fits. Suite mark top
  right (right 30, top 16).
- Mock-up: a Backstage-like light page (dark 46 px sidebar with the accent bar on the selected item, gradient page
  header with an uppercase overline and a title, white card with 8 px radius) so it reads as "a page in your
  Backstage" without copying any logo.

## Chip style

Pill (`border-radius: 9999px`), dark fill, 2 px `#4A4F55` border, white bold label, a square marker on the left in
three variants, always in this order: solid accent, accent outline (3 px), dashed accent tint. Three chips per
image, each a feature the spec ships in the open-source core.

## Suite mark

Six 7 px squares (3×2) in the six accents, the current plug-in's square at full opacity with a white ring, the
others at 55 %, followed by "**GCP Backstage Plugins** · open-source suite". Same place on every image (top right).

## Per plug-in content

| Plug-in | Promise | Chips | Mock-up (fictional data) |
|---|---|---|---|
| gcp-core | Who may read or configure which project, answered once for every plug-in. | Project access · ADC / WIF auth · GitOps + ITSM hooks | "My projects" for alex@example.com: project × read / configure matrix with the resolver source (group, IAM, catalog) |
| gca-license-manager | Request, approve and reclaim seats, with no ticket to file. | 9-step request · Waiting list · Idle seat reclaim | Pool counter 412 / 500 with free / reserved / idle pills, and the 9-step request tracker at step 8 (step 6 skipped) |
| looker-core-admin | Who holds which seat, what it costs, and who went idle. | Seats vs cap · Group-based access · Idle reclaim | Seats by tier (Developer, Standard, Viewer, Conversational) against their caps, idle and direct-binding counts |
| gcp-spend-protection | Catch a runaway project in hours, not at the end of the month. | Pacing alerts · Growth detector · Reversible caps | Gauge 78 % of budget with the month-elapsed marker (41 %), a pacing warning, "Hard cap +10 %, reversible, shadow mode" |
| gcp-api-allowlist | Switch on the APIs you need, through a reviewed merge request. | Tiered catalog · GitOps changes · Drift monitor | API switchboard for payments-dev: Allowed (on, staged), Restricted (ask), Forbidden (locked off), "Apply via GitOps" |
| suite | Six plug-ins, one foundation, one look. | Install one or all · Shadow mode first | Five plug-in tiles (accent top border and glyph) on a full-width gcp-core foundation tile |

Vocabulary: "API allowlist", never "whitelist". Mock data is fictional and generic: `example.com` addresses,
neutral project names (`shop-web-dev`, `ml-sandbox-dev`, `payments-dev`), round made-up numbers, no company or
person.

## Trademark rule

No logo, icon or brand mark of Backstage, Google, Google Cloud, Gemini, Looker, Apigee or any other product appears
in these images: no product glyph, no product colours arranged as a logo. Product names appear only in text and
only nominatively, to say what the plug-in works with: "plug-in for Backstage", "Gemini Code Assist seats",
"Looker (Google Cloud core)", "GCP". The glyphs (foundation blocks, key, tier bars, gauge, switches, matrix) are
generic shapes drawn in CSS. The suite's own name, GCP Backstage Plugins (organization `gcp-backstage-plugins`), is the only name shown as a mark.

## Regenerate

Requirements: Node 20+ and Playwright with Chromium (`npm i playwright && npx playwright install chromium`, or an
environment that already has them). From any directory:

```sh
node <brand>/_build/build.js          # writes every .html and renders every .png
node <brand>/_build/build.js --html   # HTML only
```

Here `<brand>` is the directory that holds this `suite/` folder (in this delivery:
`/tmp/claude-0/s/899126919976/scratchpad/brand`). Edit `_build/build.js` (tokens, `PLUGINS` copy, `MOCKS`), never
the generated HTML. Each PNG is a Playwright screenshot of its HTML at `deviceScaleFactor: 1` and viewport
1280×320 or 1280×640, after `document.fonts.ready` and the fit script. Check every PNG by eye after a change: no
text past its column, no chip under the mock-up, window not clipped beyond the tilt.

To place the images in a plug-in repository, copy `<plugin-id>/banner.{html,png}` and
`<plugin-id>/social-preview.{html,png}` to its `docs/assets/`; the social preview is uploaded by the operator in the
repository settings.
