# SharedServices

Papaya Shared Services research and email engine (SP V2). See `ARCHITECTURE.md`.

- `docs/` is the dashboard (static site, served by GitHub Pages from `main` and `/docs`).
- `db/` holds the Postgres migrations for the `spv2` schema.
- The repo is public: it holds only the public Supabase URL and anon key. Never commit the service_role key.

- `website/` is the draft public marketing site for papaya-services.com (plain static HTML, see `website/README.md`). It is not served yet; the live dashboard in `docs/` is unaffected.
