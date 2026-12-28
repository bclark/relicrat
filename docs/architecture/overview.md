# RelicRat architecture overview

**Status:** Design baseline, not an implemented feature inventory.

## Mission

A self-hosted system for managing physical collectibles, including comics, trading cards, records, books, games, toys, LEGO, pins, and user-defined categories.

## Domain invariants

1. A **catalog item** represents a logical collectible; a **release** represents a physical variant; an **owned copy** represents one physical object.
2. An owned copy can be provisional without a canonical match. Reconciliation must preserve its UUID and history.
3. Identification state, ownership/disposition state, listing state, and deletion state are independent.
4. Collection Packs define catalogs, metadata, and completion rules, **not** ownership.
5. Multiple Collection Packs may reference one canonical catalog identity.
6. Manual collections may overlap; a copy has only one effective current physical storage location.
7. External providers and AI produce evidence and suggestions, never silent authoritative inventory changes.
8. Unknown valuations must remain unknown rather than zero; manual overrides take precedence.
9. Audit history, soft deletion, conflict-aware undo, and reliable backup/restore protect user data.

## Modules and evolution

- **Foundation:** catalog, inventory, media, storage, search, audit, backup.
- **Collection intelligence:** packs, completion goals, ingestion, AI identification.
- **Commerce:** acquisitions, valuations, listings, sales, wishlists, notifications.
- **Operations:** jobs, integration adapters, authentication, configuration.

## First vertical slice

Create a provisional owned copy → link it to a canonical catalog item and optional release → assign a storage location → find it through search → back up its database record and media.

The current implementation includes foundational inventory tables, provisional-copy
creation/list/retrieval, manual revision-checked reconciliation with retained
history, photo upload/list/download endpoints, nested storage locations,
revision-checked copy movement with retained history, and inventory text search.
The web app supports provisional intake, photos, explicit storage and search.
The copy record includes manual catalog lookup/creation, optional release selection
and explicit revision-checked identification with history. Catalog edits/merges and
automated identification remain outside this slice. Single-owner password access now protects the web and API; see
[owner setup and session boundaries](../owner-access.md). Production backup/restore
is not implemented. The synthetic recovery rehearsal is development
verification only. An [offline operator workflow](../backup-restore.md) can retain
synthetic database/media bundles and verify a separate fresh restore on the worker;
it does not provide production recovery or automatic cutover. See the [inventory API contract](../../apps/api/INVENTORY.md). See [the harness guide](../harness.md) for
executable API verification and its known limitations.

## Planned key entities

`categories`, `catalog_items`, `releases`, `owned_copies`, `media_assets`, `storage_locations`; later `collection_packs`, `pack_versions`, `collections`, `completion_goals`, `acquisitions`, `valuation_estimates`, `sale_offers`, `wishlist_entries`, `operations`, `audit_events`, `backup_executions`.

## Implementation principles

Use UUID primary keys, explicit foreign keys, timestamps, migration reviews, and transactional domain operations. Define uniqueness and reconciliation rules per category before implementing automated matching. Start with PostgreSQL full-text and relational search; do not introduce a separate search cluster prematurely.

See [ADR 0001](../decisions/0001-modular-monolith.md) for stack decisions and the root [README](../../README.md) for setup and roadmap.

## Core repository and client boundary (approved November 4, 2026)

This repository owns the RelicRat core, API, declarative collection definitions,
and web interface. Native iOS, native Android and immersive clients, including a
possible virtual collection shop, can live in separate repositories and use the
same authenticated API. These clients are planned, not implemented here.

Keep domain validation, ownership, reconciliation, storage and provenance rules
in the core services and database. A client may present information differently;
it must not reimplement authoritative write rules or access the database/media
filesystem directly. API responses carry stable copy identities and revision
requirements; keep those contracts independent of React components, browser
routes or a virtual room's layout. Collection JSON describes domain fields and
bounded capabilities; current input hints are presentation hints, not permission
to install arbitrary UI or executable code.

A virtual display position is not a physical storage location. Future experience
configuration must not silently move inventory or manufacture ownership. Native
authentication, offline synchronization, versioned public client contracts and
experience manifests require separate reviewed designs. Do not introduce a
plugin framework, native project or speculative transport in this web redesign.

The first Android app is an exception to separate repositories. It is a thin
WebView shell around this web interface, with no domain rules, so it lives in
[`apps/android`](../../apps/android/README.md). It is built and tested here but not
released. See [ADR 0014](../decisions/0014-android-shell.md).

The optional [read-only MCP adapter](../../apps/mcp/README.md) is an agent
client of the private API. It runs over local stdio and uses an owner-issued,
revocable credential. The core server remains the authority for inventory,
locations, and audit findings. Installing the adapter is separate from
running the single-owner web app.
