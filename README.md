# Base v1

**A selective network for experimental practice.** A standalone working prototype and Supabase-backed app, developed independently from Applied State.

## What's included

- Public Explore directory for published research Spaces.
- Public opt-in early-access registration, tracked in a separate write-only Supabase table without creating accounts; privacy request route for withdrawal/access/correction.
- Responsive, editorial-style interfaces for visual Grid, reading Document, structural Build and activity Operate views.
- Private/public Spaces, native image and PDF uploads, image URLs, links, notes, editable metadata and optional components and procedures.
- Accessible manual material ordering in Grid and Document using **Up / Down** controls. The server swaps neighboring positions atomically under member and collaborator authorization; released versions remain immutable.
- Connected Spaces: one-way links with automatically visible backlinks, original ownership preserved and privacy checked at both ends; in-Space material search in Grid and Document.
- Material-level links and cross-Space references: copy a stable address for any saved material; reference a public source into an editable Space without duplicating the original. See [material reference guide](docs/material-references.md).
- Free-tier private Supabase Storage bucket with Space-scoped file permissions, signed temporary viewing links and browser-local WebP compression.
- Media integrity checks: unpublished orphan objects cannot be read or listed, released images/PDFs cannot be deleted via ordinary authenticated Storage calls, and failed backup restoration cleans material references before files. See [media security](docs/media-security.md).
- Email-link sign-in: visitors can create a verified identity, but **only addresses preapproved by the institution receive active membership**. Others cannot access private Spaces.
- Owner-authorised collaboration with existing active members (currently direct access grants, without acceptance or notifications).
- Immutable releases and private forks of publicly released Spaces, with server-enforced lineage; append-only activity records referencing a released version.
- RLS-backed access, owner checks and server-validated release/fork operations.
- Fully interactive **single-browser preview mode** without a backend.
- Full Space working-content **ZIP backup and private restore** including original uploaded images and PDFs, with SHA-256 integrity checking and safety limits. See [backup guide](docs/backup.md). Historical releases, accounts and permissions are excluded.
- Experimental Space Interchange v1: versioned JSON export, validation, and **atomic private import** of text and external references. See [protocol/README.md](protocol/README.md) and [the JSON schema](protocol/space-v1.schema.json). Native uploaded files are explicitly not exported by this format; complete data migration/federation is not yet supported.
- Public, read-only [Space Interchange discovery manifest](protocol/manifest.json) and anonymous RLS-protected JSON endpoint for independently reading public Spaces; these do not expose private work or establish decentralized federation.

**Not in v1:** archive of released history, payments, automated invitation emails, paid image transformation services, full-text indexing, payment collection, automated admissions, notification delivery, member directory, automatic merge, executable protocols, agent orchestration or robotic operations. The Operate view records human activities; it does not execute procedures. These are deliberately not claimed as operational.

## Run without accounts (preview mode)

The site is plain HTML/CSS/JavaScript with no build step or runtime dependencies.

```bash
python3 -m http.server 8080
# open http://localhost:8080
```

For local-only preview mode, temporarily leave the public Supabase URL and publishable key blank in `src/config.js`; the production checkout uses live Supabase. New Spaces, materials, releases and forks persist in your browser's localStorage. Reset from the preview banner. This is **not multi-user**.

Visitors can try the same local-only sample workspace at [`?preview=1#explore`](https://parc-labs.github.io/Base/?preview=1#explore) without signing in. The preview uses synthetic demo materials, saves changes only in that browser's local storage, and never writes to Supabase. The preview banner provides a route back to the live early-access form. Do not treat preview activity as real registrations or production work.

The sample materials are synthetic original SVG drawings committed under `assets/`. Native uploads are unavailable in local-only preview mode; they require authentication to the existing Base Supabase project.

## Connect a NEW Supabase project

Do not reuse Applied State's production database.

1. Create a separate Supabase project for Base.
2. Apply `supabase/schema.sql` in Supabase SQL Editor to a new database. Inspect and test RLS before enabling actual membership.
3. In Authentication → URL Configuration, set your deployment origin as Site URL and permitted redirect destination.
4. Configure email authentication (magic links). In **Authentication → URL Configuration**, set Site URL to `https://parc-labs.github.io/Base/` and add that exact URL as an allowed Redirect URL. Use production SMTP before onboarding real members. Test same-browser callback.
5. In `src/config.js`, enter only your **public** Supabase URL and **public anon/publishable key**. Never put a service role key or credentials in browser source.
6. Preapprove member addresses privately using a trusted administrator's SQL Editor session:
   ```sql
   insert into private.approved_member_emails(email)
   values (lower('invited.member@example.com')) on conflict do nothing;
   ```
   Never commit real email addresses to the public repository. The email-link form can create an Auth identity. The database trigger grants active membership only to preapproved addresses; all other users remain `pending`.
7. For approved invitations, a single administrator-only SQL command can now preapprove new emails and activate existing verified pending accounts. See [early-access invitation workflow](docs/early-access.md) and apply `supabase/migrations/20261206_base_approval.sql`. Suspended users are never automatically reactivated.
8. Update `applicationsEmail` in `src/config.js`, or leave the expression-of-interest route explicitly closed.
9. Deploy to any HTTPS static host (GitHub Pages requires base-path configuration, unless custom domain/subdomain is used; Vercel/Netlify root deployment works without modifications).

### Early-access interest

The public form is at **https://parc-labs.github.io/Base/#early-access**, with a referral source parameter such as `?ref=arena#early-access`. The minimal form records an email, optional practice/intended-use notes, source and explicit contact consent. It is separate from Auth registration and does not confer membership or send confirmation email. Public visitors cannot read the list, and duplicate addresses are ignored.

The privacy route (`#privacy`) lets visitors request access, correction or withdrawal without a login; operators must verify email ownership before acting. Apply `supabase/migrations/20261105_early_access_signups.sql` and `supabase/migrations/20261105_early_access_privacy_requests.sql` on a new Base database. Both are already installed on the existing dedicated Base Supabase project.

**Operator guide:** [docs/early-access.md](docs/early-access.md) includes SQL review/export, invitation, referral attribution and privacy request procedures. There is currently no automated mailing list or double opt-in. Anonymous forms now use a dedicated Edge Function and server-side database quotas; direct browser INSERT privileges were removed on 27 November 2026. The IP-derived rate limits still need operational monitoring and are not a substitute for bot challenges at large scale. Configure a real public privacy/contact address and review the data-rights wording before larger outreach.

### Connected Spaces

Open any editable Space and use **+ CONNECT SPACE** under *Connected Spaces*. Select another public or accessible private Space and optionally write a reason for the connection. The target stays independent: later edits appear automatically in the linked card, rather than being duplicated. Each target Space shows the backlink under *Referenced by* when the viewer has permission to read both Spaces. Source editors can remove their own connections; the target itself is unaffected. Private identities, Space titles and notes are never intentionally revealed through a public reference: the table's Row Level Security checks readability of both ends on every request. Connection records are not yet included in immutable release snapshots.

Search within a Space's Grid or Document by typing in **Find in Space**. The filter matches material titles, types, written content and source links without extra network requests.

For repeatable deployment, apply `supabase/migrations/20261030_base_space_connections.sql` on top of the existing Base schema. It has already been applied to the connected Base project.

### Native media / free limits

In an editable Space select **+ UPLOAD**, choose an image or PDF, optionally add a title and caption, and submit. Dragging a file onto the material grid also works on supported browsers. JPEG/PNG/WebP images are resized in the user's browser to at most 1600 px per side and encoded as WebP, normally no more than 2 MB. Source images are limited to 12 MB and 45 million decoded pixels; PDFs are limited to 5 MB and their PDF header is checked. The Storage bucket itself rejects objects over 5 MB. No paid transformation API is used.

The `base-media` bucket is private. Storage object names include the owning Space UUID, and RLS permits reads of public Spaces or by active owners/collaborators of private Spaces. Each page view requests a 1-hour signed viewing URL (revocation of a public Space may leave already-issued links temporarily usable until expiry). No service-role credentials appear in the browser.

Files remain in Storage when their corresponding material is removed, because released snapshots may still reference them. **There is not yet automated garbage collection or per-member quota enforcement**. Monitor the organisation's free Storage allowance (currently 1 GB shared with other projects in the organisation); impose manual intake limits during the founding trial. A fork of native media produces a link back to the original Space rather than copying potentially copyrighted files. Production use requires stronger upload scanning, quota controls and media lifecycle tooling.

### Authentication

The browser calls Supabase GoTrue OTP and handles the standard implicit magic-link callback (`#access_token=…`). OTP creates an **identity**, not a membership. The access gate is enforced by the database even if the UI is bypassed. This first-release client stores the session in localStorage and refreshes expired tokens. Use robust production hardening before accepting sensitive research: strong CSP, session management, token-storage threat assessment, verified redirect destinations, and rate limiting. For production with confidential material, migrating to a well-maintained Supabase Auth client with a pinned lockfile is recommended.

### Security

RLS and explicit table grants protect every table. A logged-in identity without an `active` membership cannot create Spaces. Public read access covers published Spaces and their material. Private content is available only to the active owner and collaborators; privileged fork, release and invitation routines validate identity and authorization at the database layer. Browser clients never receive a service key. Published material is public by design; do not make sensitive research public.

The `private` schema must **not** be exposed through PostgREST. Keep only `public` in Data API exposed schemas. After applying the schema, run Supabase database advisors and test access with at least three accounts: owner, non-member, and collaborator. The separate Base production database is provisioned and contains the new private Storage bucket. A real authenticated upload/visibility test is still required.

### Data model

`profiles`, `memberships`, `spaces`, `space_collaborators`, `space_links`, `materials`, `releases`, `operation_logs`.

A **Space** is a working collection. A **Release** is an immutable JSON snapshot of its material. A **Fork** creates a new private Space from a public release and records `parent_release_id`. Published Spaces can still be edited after a release, without mutating that snapshot. Components and procedures are structured research material; operational activity references an immutable release. The database disallows clients from forging fork ancestry through normal Space inserts/updates.

## Design intent

The visual system is deliberately quiet: editorial typography, spacious grids, material-first presentation, small controls and restrained metadata. Curation applies to membership, not every individual Space. The eventual system-building and operational-protocol layers can evolve from versioned Space objects.

## Next development milestones

1. Reusable material references between Spaces, nested collections and a more fluid capture experience.
2. Member profile editing, invitation acceptance and notification delivery.
3. Better material capture and reordering, rich previews, PDF support and public search.
4. Side-by-side release comparison, explicit reuse licences and fork provenance UI.
5. Extend structured projects/modules into typed, validated and optionally executable protocols with controlled external integrations.
6. Formal admissions and payments; billing must remain independent of editorial selection.

## Hosting and current status

The application lives in `PARC-Labs/Base`, separate from Applied State. It can be served as a static site. The repository includes a GitHub Actions Pages deployment workflow and supports repository-subpath URLs, so Vercel is not required.

GitHub Pages is enabled at `https://parc-labs.github.io/Base/`. The repository is **public**, so never commit API secrets or real membership email addresses. Working data now persists in the separate Base Supabase project, subject to membership checks and RLS. When no Supabase configuration is provided, local single-browser preview remains available.

The Supabase schema and `supabase/migrations/20261030_base_native_media.sql` are installed in Base's dedicated free project (`niotfttsjntivmpizrnc`), and the public publishable key is in `src/config.js`. The preapproved-email trigger is installed in a private schema. Test row-level security and three-account access isolation before admitting any real users. No new paid infrastructure should be provisioned without account owner approval.

## Repository

[PARC-Labs/Base](https://github.com/PARC-Labs/Base) — standalone codebase, independent of the institutional website.
