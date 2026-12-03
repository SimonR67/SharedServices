# Launch checklist

## Content that must be real before going live
- [ ] Legal entity name, jurisdiction, company number, registered office, VAT number (footer, about, privacy)
- [ ] Real email address and phone number; booking link (HubSpot meetings or Calendly)
- [ ] Rates, minimum terms and notice periods on `engagement-models.html`, or a deliberate decision not to publish them
- [ ] Pilot or trial terms
- [ ] Supported software list, and UK vs Irish VAT/MTD/ROS coverage, confirmed with the delivery teams
- [ ] Team bios, photos and qualifications on `about.html`
- [ ] Whether Papaya Services is described as part of the SoftPapaya group
- [ ] Which services are delivered from Poland vs Bulgaria, and city names if you want to name them

## Claims and assurance
- [ ] Every item on `security.html` is true and evidenced; delete anything that is not
- [ ] Certification table filled with real status (ICO, Cyber Essentials, ISO 27001, insurance, AML)
- [ ] Re-check every statistic against its source (they are provider or secondary-source figures) and refresh dates
- [ ] A data-protection adviser has reviewed the cross-border transfer wording and the Data Processing Agreement template
- [ ] Privacy notice written; cookie banner added if analytics are installed

## Regulatory and commercial
- [ ] Confirm whether the services you will offer require AML supervision (for example HMRC) and professional indemnity cover in the UK and Ireland
- [ ] Standard contract, DPA, NDA and white-label terms ready
- [ ] Engagement-letter wording supplied for practices

## Technical
- [ ] Remove the mockup ribbon (`partials/header.html`) and the `.tbc` rule (`assets/css/style.css`), then run `python3 tools/build.py`
- [ ] Contact form endpoint connected and tested
- [ ] DNS set and HTTPS enforced
- [ ] Submit `sitemap.xml` to Google Search Console
