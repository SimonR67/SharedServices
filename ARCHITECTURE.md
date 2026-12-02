# SP V2: Papaya Shared Services research and email engine

Standalone second generation of the SoftPapaya Research Engine (V1). V1 stays untouched.

## Isolation rules
- Database: Postgres schema `spv2` (V1 uses `rmi`). No cross-schema reads or writes.
- n8n: every workflow is named `SP V2 - ...` and lives in its own `SP V2` folder. Nothing calls an `RMI` workflow.
- Dashboard: this repo (`docs/` (named docs so GitHub Pages can serve it)), its own GitHub Pages site, its own allowlist (`spv2.allowed_users`).
- Mailboxes: during development `simon.r@softpapaya.com` and `jason.h@softpapaya.com` (sending paused in `spv2.sender_settings`); at launch `simon.r@` and `jason.h@papaya-services.com`. V2 gets its own Gmail credentials, never V1's.
- Dashboard repo is public (free plan). It holds only the public Supabase URL and anon key; row-level security does the protecting.
- HubSpot: shared portal (one CRM), but every V2 record carries a campaign tag so V1 and V2 never mix.

## Pipeline
1. **Project** (front page): sector brief, batch size (default 250), small-practice quota (default 80%), exclusions, messaging brief.
2. **Mine (Tier 1, bulk and cheap)**: Companies House (SIC 69201, 69202, 69203), then enrich with Apollo (decision-maker and verified email). Excludes sole traders and partnerships. Checks `spv2.suppression` first.
3. **Messaging research**: the messaging brief becomes claims in `verified_facts`, each with a source. Drafts may only cite `verified` rows.
4. **Variants**: 2 to 3 message variants with merge fields, approved on the dashboard.
5. **Send**: approve a batch, then the throttled sender releases it per mailbox under `sender_settings`.
6. **Replies**: Simon's and Jason's inboxes checked at 11:00 and 16:00 UK. A classifier labels each reply. Bounces, rejections and unsubscribes call `spv2.purge_contact`.
7. **Positives (Tier 2, deep)**: weekly review. Focused research on the person and firm, AI draft, humanised in the owner's voice from `style_profiles`, edit, send.
8. **HubSpot**: companies and contacts get `Campaign Source`, project name and status properties, plus a HubSpot Campaign object per project.

## Throttle defaults (conservative, new domain)
- 20 sends per day and 6 per hour per mailbox, 2.5 to 7 minutes between sends.
- Tuesday to Thursday, 09:30 to 16:00 UK.
- Auto-pause a mailbox if the bounce rate over its last 100 sends exceeds 2%.
- Caps rise only when changed on the dashboard.

## Prerequisites (owner actions)
1. Create the Google Workspace for `papaya-services.com`, with Simon and Jason mailboxes.
2. DNS: SPF, DKIM, DMARC (start with `p=none`), and a one-click unsubscribe route.
3. Warm both mailboxes for 2 to 3 weeks before campaign sending.
4. Connect both mailboxes to n8n (Gmail OAuth credentials).
5. Expose the `spv2` schema in Supabase (API settings) and enable Google sign-in for the new domain.
6. Take your own legal advice on UK PECR and GDPR for the campaign.
