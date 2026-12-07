# Base — material links and cross-Space references

Base Spaces contain individual materials: notes, links, images, PDFs, components and procedures. Each saved material has its own address, independent of its position in the Space.

## Open or share a particular material

Use **LINK** on the material to copy its full URL, which has the form:

`https://parc-labs.github.io/Base/#space/{space-uuid}/material/{material-uuid}`

Opening the address loads the Space, scrolls to the material and subtly marks it. Editing the material or moving it within its Space does not change this address. Removing the material breaks that link; a release is a separate immutable snapshot.

The LINK action also works for private Spaces, but **possessing the URL does not grant access**. Base's existing Space and media permissions remain authoritative. Links never contain temporary signed file tokens.

## Reference someone else's public material

An active member can choose **REFERENCE** on a public material and select one of their own or shared editable Spaces.

Base adds an ordinary source-link material to the destination. The new material records the source title, a deep link to the original and a brief attribution to the source Space and author (when available). Members can add a short contextual note.

The reference is a *live pointer*, not a fork or copy. Original media, private storage paths and authorship are not duplicated. The source may subsequently change or disappear, so this does not prove a historical version or create a permanent scientific citation. Use a published release for a fixed, independently reviewable snapshot.

**Private materials cannot be referenced through this action.** A member could manually link a private address, but only authorised viewers will be able to open it. Moving a public source to private also makes previously saved pointers inaccessible to unauthorised readers.

## Architecture

- This functionality uses Base's existing Space/material models and RLS policies, without a database migration or a new API.
- The destination material is a standard Base `link` record, so it is included in JSON interchange and Space backup files.
- The browser checks visibility and destination editing permissions before the insert. Supabase applies its RLS checks again at the final write.
- A reference is not a signed attestation, a federated link protocol, a content-addressed object or a verified provenance chain.

## Validation

Automated tests cover stable links, no credential leakage, public-only references, private-source rejection, missing materials, invalid destinations and the live API request contract. Chromium tests cover deep-link navigation and the full reference-creation workflow.
