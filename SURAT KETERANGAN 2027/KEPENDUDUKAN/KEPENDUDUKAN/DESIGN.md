# DESIGN.md

## Direction
A village-office record book, digitized: the app reads like the ledger it
replaces — navy letterhead, paper-white forms, one stamp-green for "synced" —
because the staff's whole job is keeping paper and Excel honest.

Reading this as: internal civic data-entry tool for village office staff,
authoritative-ledger language, signature moment: the live Alur Data pipeline
miniature (SQLite -> Excel -> Surat) on Beranda.

## Candidates considered
1. **Safe** — generic admin dashboard (slate sidebar + card grid). Rejected:
   interchangeable; could be any product.
2. **Bold** — navy letterhead ledger: strong dark-navy sidebar like the
   printed kop surat, paper-white content, serif display for page titles only,
   stamp-green sync state. Chosen: mirrors the physical artifacts (kop surat,
   logbook rows, rubber-stamp states) the staff actually handle.
3. **Unexpected** — terracotta "surat stempel" warm theme. Rejected: warm
   clay fights the navy identity of the letterhead and the green/amber status
   language; too decorative for dense data entry.

## Color
Source: custom rationale (product world: printed kop surat + rubber stamps).
- background `#f3f4ef` (paper) / foreground `#1c2430`
- surface `#ffffff` / surface-fg same
- primary `#16324f` (navy letterhead) / on-primary `#f6f8fa`
- accent `#16324f`; success `#2f6b3a` (synced stamp); warning `#8a5a00`
  (pending); error `#a03024`
- muted `#5c6672`; border `#d8dcd2`; focus `#16324f`
- Sidebar: `#142a40` on light text `#e8edf2`.

## Type
Source: custom rationale — performance constraint (no web fonts) + ledger voice.
- UI/body: system-ui stack, 15px, 1.5 line-height, measure ~68ch.
- Display (page titles only): Georgia/"Iowan Old Style" serif stack, 26-30px,
  700, tight leading. One serif voice = the letterhead voice.
- Labels: 12px, letter-spacing .04em, uppercase, muted.
- Numbers: `font-variant-numeric: tabular-nums` in tables and counters.

## Geometry
- Sidebar 232px fixed; content max-width 1080px; single column at <900px
  (sidebar becomes top bar).
- Spacing scale: 4/8/12/16/24/32.
- Radius 6px on cards/inputs, 999px on status badges. Hairline 1px borders.
- Elevation: none by default; hover lift 2px + soft shadow only on interactive
  cards (180ms).

## Components
- Sidebar nav with active state (navy fill + left 3px stamp-green bar).
- Resident fetch bar: search input + dropdown (max 20) + "Isi manual" toggle.
- Forms: label-above-input, 40px min height, visible focus ring.
- Status badges: `.badge-ok` (tersinkron), `.badge-pending` (menunggu Excel).
- Tables: hairline rules, dense rows, pagination links.
- Pending-sync banner + Retry Sync button.

## Composition
- Beranda: welcome header -> Alur Data pipeline miniature (signature) ->
  stat strip -> form quick-launch (asymmetric: 2 wide + 2 narrow).
- Category pages: fetch bar -> form -> Riwayat.
- Data Penduduk: toolbar + table + edit drawer.
- Repeated equal-card grids avoided; the stat strip is one connected band.

## Motion
- CSS transitions only: hover/focus 150-180ms; button press scale(.98).
- Reduced motion: all transitions off (`prefers-reduced-motion`).
- No scroll narrative (internal tool; density over drama).

## Responsive behavior
- <900px: sidebar -> top bar with nav row; tables scroll horizontally;
  forms single column; fetch dropdown full width.

## Accessibility baseline
- AA contrast on every text pair (navy-on-paper, paper-on-navy, muted checked).
- Visible focus rings on all controls; 40px touch targets.
- Semantic landmarks, labeled inputs, error messages adjacent to fields.