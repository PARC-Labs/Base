# Base — media integrity and access policy

Native images and PDFs are uploaded to the private `base-media` Supabase
Storage bucket. Their paths are associated with a single Space. The public
application uses a publishable key and normal authenticated sessions; no
service-role credentials are shipped to browsers.

## Media integrity invariant

An uploaded Storage object can be read only when:

1. The caller may read the enclosing Space under the existing RLS rules; **and**
2. Its object path appears in a current material or a historical release
   snapshot of that Space.

An object is deletable through the regular authenticated Storage API only
when its Space is editable by the caller **and no current material or
historical release references it**. This prevents a direct Storage API call
from silently invalidating an existing release by removing its uploaded file.

Unreferenced uploads are invisible to normal download, sign and list
operations. To preserve cleanup of abandoned uploads, a separate SELECT
policy permits an authorised editor to see those objects only during the
specific Supabase Storage `object.delete` and `object.delete_many` API
operations. The DELETE policy also checks ownership and lack of references.

The controls are enforced in Postgres RLS and security-definer helpers in
the private schema. Public, anonymous and authenticated roles cannot
directly execute the privileged reference-query helper.

## Private restore failure recovery

If ZIP restoration fails after starting a new private Space, the browser:

1. Deletes the working material rows it successfully imported.
2. Confirms no material rows remain in the new Space.
3. Deletes the uploaded Storage objects as unreferenced orphan files.
4. Deletes the new private Space.

If any step fails, Base reports the ID of the partial private Space instead
of claiming a complete rollback. This is **best-effort cleanup, not a
distributed database/Storage transaction**.

## Limitations

- Signed URLs already issued before a visibility change remain usable until
  they expire. Revoke or rotate links only through a trusted operator process.
- Admin/service-role credentials bypass RLS. Protect these credentials and
  restrict operator access.
- Deleting an entire Space can also remove its database releases through
  foreign-key cascading; a media DELETE restriction is not a permanent
  preservation guarantee. Independent exported archives and database
  backups are still necessary.
- Public referenced media may still be enumerated by clients authorised to
  list public Storage objects. This policy prevents listing **unreferenced**
  uploads, not all public object metadata.
- The read/deletion checks are evaluated at request time. The platform is
  not a cryptographically immutable, append-only archive.
- Per-member total storage quotas, malware scanning and account recovery
  remain separate operational priorities.

## Verification

CI checks the policy contract and the order of restore cleanup.
A repeatable SQL regression at `tests/media-release-integrity.sql` runs
inside an explicit **BEGIN / ROLLBACK** transaction using two existing
active member identities. It verifies live and released files, orphan
cleanup, public/private read access, non-editor denial, and operation
scoping for orphan cleanup.

Run the SQL regression after installing
`supabase/migrations/20261207_base_media_delete_integrity.sql`.
Never commit actual emails, authentication tokens or private records.
