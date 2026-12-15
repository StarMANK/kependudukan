# DESIGN.md — Desa Masaran Kependudukan

## Direction

**Ledger-civic.** The product's real world is a village ledger: a bound
register book, an official letterhead, a rubber stamp. The interface reads
like a well-kept ledger page — paper-toned ground, ink-navy structure,
serif headings that echo the letterhead type, and the data pipeline drawn
as the one honest diagram the product has (form → SQLite → Excel → letter).

One distinctive anchor: the **Alur Data pipeline strip** on the home page —
four ledger cards joined by arrows, each showing a live SQLite count. It is
a miniature of the real data flow, not decoration.

Signature moment: the pipeline strip (desktop: four cards in a row; mobile:
horizontal scroll strip with snap + fade hint).

## Color source

Derived from the product's materials, not a tech palette:

| Token | Hex | Source |
|---|---|---|
| `--bg` | `#f3f4ef` | derived: aged ledger paper |
| `--fg` | `#1c2430` | derived: writing ink |
| `--surface` | `#ffffff` | derived: fresh sheet |
| `--primary` | `#16324f` | derived: official seal ink (navy) |
| `--on-primary` | `#f6f8fa` | contrast correction for primary |
| `--sidebar-bg` | `#142a40` | derived: ledger binding cloth |
| `--sidebar-fg` | `#e8edf2` | contrast correction for sidebar |
| `--success` | `#2f6b3a` | derived: stamp ink green |
| `--warning` | `#8a5a00` | derived: pending stamp amber |
| `--error` | `#a03024` | derived: correction red ink |
| `--muted` | `#5c6672` | contrast correction for muted text |
| `--border` | `#d8dcd2` | derived: paper rule line |
| `--focus` | `#16324f` | same as primary |

Secondary hues (hover/pending tints, sync dots) are tints of the tokens
above: `#1d4066` (primary hover), `#eef2f6` / `#eef3f7` / `#c4d2de`
(surface tints), `#6fbf7f` / `#7fc98d` (success tint), `#e0a83c` (warning
tint), `#9fb0bf` (sidebar muted), `#c8d3dc` (sidebar ghost-button text),
`#fdf6e8` (pending wash), `#e8edf2` (sidebar fg).

## Type

- Display/serif: `Georgia, "Iowan Old Style", "Times New Roman", serif`
  (system serif — echoes the letterhead).
- Body: `system-ui` stack, 15px/1.5.
- Scale: body 15px → h2 20px → page title 30px → **60px display** (the home
  masthead, `clamp(30px, 6vw, 60px)` — 4x body, continuous, no breakpoint
  jump) → pipe values 34px.
- The 60px display is the only oversized type on the site; every other
  surface stays in ledger range (11–34px) because the app is dense data,
  not a marketing page.
- Two 3-digit hexes appear in the print sheet (`#111` ink, `#fff` paper) —
  shorthand of `--fg`/`--surface` for the letterface reproduction.

## Composition

- Shell: fixed dark sidebar (nav + sync state) + paper content column.
- Home: title block → pipeline strip → stats row → daily-input cards →
  village-bio placeholder (labelled).
- Forms: single column, labelled fields, sticky-free; tables scroll
  horizontally on narrow screens.
- Print sheet: Times 12px letterface, reproducing the DOCX layout.

## Motion

None beyond state/hover feedback. The mobile pipeline strip scrolls with
`scroll-behavior: auto` under `prefers-reduced-motion`.

## Accessibility

- Visible focus ring (`--focus`), `::selection` styled, skip link.
- All text ≥ 4.5:1 against its surface (muted `#5c6672` on `#f3f4ef` = 5.4:1).
- Reduced motion: no animation to suppress; scroll snap degrades to auto.