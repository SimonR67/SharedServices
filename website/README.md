# Papaya Services website (papaya-services.com)

A simple static website: plain HTML, one stylesheet, a tiny bit of JavaScript. No framework, no build tooling, no backend. Hosts free on GitHub Pages.

## Structure

```
index.html                       Home
services.html                    Service overview + catalogue
bookkeeping.html                 Service page (flagship)
admin-support.html               Service page
accounting-reporting.html        Service page
for-accountancy-practices.html   Audience page (white-label)
for-businesses.html              Audience page
engagement-models.html           Six engagement models table
how-it-works.html                Onboarding process, rhythm, risks
locations.html                   Why Poland & Bulgaria
security.html                    Data protection & assurance
about.html  faq.html  contact.html  privacy.html  404.html
assets/css/style.css             All styling (brand colours are CSS variables at the top)
assets/js/site.js                Mobile menu, dropdown keyboard support
assets/img/                      Logo (SVG + PNG), favicons, social share image
partials/                        Shared header, CTA band and footer (source of truth)
tools/build.py                   Copies partials into every page, updates sitemap.xml
docs/                            Messaging and research brief, launch checklist
```

## Editing

- **Page content:** edit the page's `.html` file directly.
- **Navigation, footer, mockup ribbon, closing call-to-action:** edit the file in `partials/`, then run `python3 tools/build.py` and commit. Do not hand-edit text between the `<!-- HEADER:START -->` / `<!-- FOOTER:START -->` / `<!-- CTA:START -->` markers in the pages; the script overwrites it.
- **Add a page:** copy an existing page, change the `<title>`, description, canonical URL and content, keep the three marker pairs, add a link in `partials/header.html` or `partials/footer.html`, run the build script.
- **Colours and fonts:** change the variables at the top of `assets/css/style.css`.
- **Placeholders:** anything wrapped in `<span class="tbc">` is unconfirmed content. Search the repo for `class="tbc"` to find every one. Remove the ribbon in `partials/header.html` and the `.tbc` rule in the CSS at launch.

## Preview locally

```
python3 -m http.server 8000
```
then open http://localhost:8000

## Deploy to GitHub Pages

1. Create a GitHub repository and push this folder to the `main` branch.
2. Repository **Settings → Pages**: source "Deploy from a branch", branch `main`, folder `/ (root)`.
3. The `CNAME` file already contains `www.papaya-services.com`. At your DNS provider:
   - `CNAME` record: host `www` → `<your-github-username>.github.io`
   - Optional apex redirect: four `A` records for `papaya-services.com` to GitHub Pages' IPs (see GitHub's custom-domain docs), so the bare domain redirects to `www`.
4. Back in Pages settings, tick **Enforce HTTPS** once the certificate is issued.

## Contact form

There is no backend. The form in `contact.html` posts to a placeholder Formspree URL. Either create a free Formspree form and replace `YOUR_FORM_ID`, use Netlify Forms, or replace the form with a HubSpot form embed and meeting link.

## Before launch

See `docs/launch-checklist.md`.
