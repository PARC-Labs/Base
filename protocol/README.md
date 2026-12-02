# Base Space Interchange — v1

**Status:** experimental interoperability format; not yet a distributed network protocol.

Base Spaces can be exported to a versioned JSON document and imported by other v1-compatible implementations. The canonical machine-readable contract is [space-v1.schema.json](./space-v1.schema.json). This specification is publicly readable and technically independent of Supabase-specific IDs, bearer credentials and proprietary SDK requirements. **Licensing is not yet open:** the repository currently reserves all rights. A separate protocol/specification licence would be required before promising third parties permission to redistribute the schema or reuse protected specification text. No licence to the Base name or trademarks is implied.

## Identity and provenance

The top-level `format` is `org.base.space`; `version` is the integer `1`. The optional `origin` object contains a source instance HTTPS URL and source-local Space ID. `exported_at` records the exporting clock. **Neither field authenticates an author or proves provenance.** Cross-instance signatures and DID-style identity are not part of v1.

The `space` object carries `title`, `summary` and an HTTPS `cover_url` (or null). `materials` is an ordered list of up to 200 typed objects: text notes, web links, external images, components and procedures. A material uses `type`, `title`, `url` (HTTPS or null), and `body` (text or null). See the JSON Schema for shape constraints.

The file is UTF-8 JSON and must not exceed 1,500,000 bytes after normalization. JSON object keys and array order are significant only where stated; the order of materials is significant.

## Import safety and semantics

The official Base application imports a document as **a new private Space** belonging to the currently authenticated, active member. The original creator, visibility, membership, collaborators, database IDs and authorization cannot be imported from this file. Import is an all-or-nothing database transaction enforced by server-side row-level security. It does not overwrite an existing Space.

Uploaded images and PDFs **are not portable in the v1 JSON format**. If a Space contains native files, export fails with an explicit error rather than silently omitting files, emitting expired signed URLs, or leaking private storage paths. A later bundle format may include checksummed, independently stored binary assets with re-upload and ownership checks.

Connections between Spaces, release history, operation logs and encrypted private collaboration are likewise not transported by this v1 Space document. External hyperlinks are references, not copied resources. Relative links are normalized to HTTPS when exporting from the official application.

## Example

```json
{
  "format": "org.base.space",
  "version": 1,
  "exported_at": "2026-12-02T00:00:00.000Z",
  "origin": null,
  "space": {
    "title": "Field Observations",
    "summary": "An illustrative research Space.",
    "cover_url": null
  },
  "materials": [
    {"type":"note","title":"Observation","url":null,"body":"A repeatable procedure."},
    {"type":"link","title":"Reference","url":"https://example.org/","body":null}
  ]
}
```

## Relation to Base's commercial application

The format is intended for interoperability and data portability. It does not require a payment service, a blockchain, a DAO, or a common central authority. The official hosted Base service retains its own membership, curation, storage, permission and pricing policies.

Publishing this format **does not make Base a decentralized protocol yet**. Independent identity, authenticated event exchange, synchronization, migration of private media, discovery and federation require separate specifications and interoperable implementations. The format is a first concrete step, not a claim those systems already exist.


## Independent read-only discovery (official Base instance)

The hosted Base instance publishes a [machine-readable capability manifest](./manifest.json). A public Space can be read using:

```text
GET https://niotfttsjntivmpizrnc.supabase.co/functions/v1/base-public-space?id={space_id}
```

The HTTP response is a Space Interchange v1 JSON document with permissive read-only CORS. No account, bearer token or Base UI is required. The endpoint queries the Base database under the **anonymous** PostgREST role and explicitly filters for `visibility=public`; unknown and private Spaces both return 404. Public Spaces containing native uploaded files return a descriptive HTTP 409 until a portable asset format exists. The endpoint does not publish private metadata or object-storage URLs.

The endpoint is Base's *current hosted adapter*, not a universal network address. Third-party implementations may host the same format at other URLs. Public read access alone does not constitute decentralized identity, federation, independent replication or a universal network protocol.
