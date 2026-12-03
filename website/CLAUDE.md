# Instructions for AI assistants working on this repo

This is a static HTML website for Papaya Services (admin, bookkeeping and accounts support delivered from Poland and Bulgaria, managed from the UK and Ireland). Keep it simple.

## Rules

- Plain HTML, CSS and vanilla JavaScript only. No frameworks, bundlers, npm packages, external fonts, CDNs, trackers or third-party scripts unless the owner asks.
- One stylesheet: `assets/css/style.css`. Reuse existing classes (`.card`, `.grid-3`, `.steps`, `.table-wrap`, `.callout`, `.faq`, `.section--cream`) before inventing new ones.
- Shared header, CTA band and footer live in `partials/`. Edit them there and run `python3 tools/build.py`. Never hand-edit text between the HEADER/CTA/FOOTER marker comments in a page.
- Every page needs: unique `<title>` and meta description, canonical URL, one `<h1>`, the three marker pairs, `assets/js/site.js` at the end, and an entry in the nav or footer. The build script regenerates `sitemap.xml`.
- British English. Plain, confident, benefit-led tone. No hype and no unqualified claims.
- Links are relative with `.html` extensions so the site also works when opened from disk.
- Accessibility: keep heading order, alt text, visible focus, 4.5:1 text contrast. Orange `#F28C28` is for fills and large text; use `#B84F08` for orange text on white.

## Content integrity (important)

- Never invent client names, testimonials, statistics, certifications, awards, prices or team members. Mark anything unconfirmed with `<span class="tbc">[TBC]</span>`.
- Any statistic must carry a visible source link and a note if the source is a provider's own survey.
- Do not claim regulatory status, insurance, ISO or Cyber Essentials certification, or accuracy/SLA figures until the owner confirms they are true.
- We prepare work; qualified accountants of record review and sign off. We do not offer audit or regulated tax advice. Keep that boundary clear.

## Brand

Navy `#10243A`, papaya orange `#F28C28`, white, cream `#FFF8EF`. The logo is the owner-supplied three-lobed emblem (people, calculator, database icons) in a navy tile. Files are in `assets/img/`: `logo.svg` on light backgrounds, `logo-reversed.svg` on dark, `logo-mark.png` / `logo-mark-1024.png` for the emblem alone. The SVGs embed a PNG of the emblem, so they are self-contained. Do not redraw, recolour or stretch the logo.

The emblem's inner icons are not legible below about 32px; favicons rely on its orange silhouette on navy. Do not "fix" this by editing the favicon files without asking the owner.

## Checks before committing

1. `python3 tools/build.py`
2. Open the changed pages locally (`python3 -m http.server`) at desktop and mobile widths.
3. Search for broken links and leftover placeholders you did not intend.
