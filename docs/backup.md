# Base — complete working-content backups

Base has two distinct portability mechanisms.

**Space Interchange v1 (JSON)** is deliberately text-only. It is suitable for
portable research notes, structured components, external source links and
interoperability with independent software. It explicitly rejects native file
attachments.

**Working-content backup v1 (ZIP)** is a full snapshot of the current Space
title, description, cover URL, ordered materials, and the **original bytes**
of every uploaded WebP image and PDF. It is self-contained and can be restored
to a new private Space, without retaining old owner IDs or signed media URLs.

## Download

1. Sign in as an active member with edit access to a Space.
2. Open the Space, choose **BACKUP ZIP ↓**.
3. Keep the resulting `.backup.zip` somewhere outside the Base service.
4. A backup is only reported as ready after **all** media downloads succeed
   and the archive has been assembled.

A ZIP includes `manifest.json` and numbered files under `media/`. Each media
descriptor contains a byte count, media type and SHA-256 checksum; the ZIP also
contains a standard CRC-32 for each entry. The archive uses stored
(uncompressed) ZIP entries. No upload API keys, session tokens, original private
Storage paths or signed read links are written into it.

## Restore

1. Choose **MY SPACES → RESTORE BACKUP ↑**.
2. Select a Base `.backup.zip` archive.
3. Base checks its structure, material types, file sizes, checksums and media
   signatures **before** creating a new Space.
4. Base creates a new **private** Space, uploads the original files under new
   random Storage paths, and recreates materials in order.
5. If restoration fails after creation, Base attempts to remove the uploaded
   files and the partial Space. If cleanup itself fails, it reports the partial
   Space rather than silently claiming an atomic restore.

No existing Space is overwritten. Native media restoration requires a live
Supabase connection; preview mode can restore text-only backup ZIPs.

## Scope and constraints

This is a **working-content snapshot**, not a full historical database backup.
Released snapshots, activity logs, Space-to-Space connections, original member
accounts, collaborator permissions and original file ownership are **not**
restored. If those historical records are essential, preserve separate
database backups and records. An external image URL is stored as a reference
rather than downloaded as if it were a native upload.

Archives have strict browser-oriented limits: maximum 128 MB total, 200
materials, 5 MB per uploaded file and a 1.5 MB manifest. Spaces beyond those
limits fail explicitly rather than yielding incomplete backups. Keep independent
copies outside Supabase, and periodically perform a restore test before relying
on the backup for disaster recovery.

These ZIP files contain potentially private work; secure them appropriately.
