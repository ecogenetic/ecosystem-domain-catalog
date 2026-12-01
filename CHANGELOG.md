# Changelog

All notable catalog-wide changes are recorded here. Per-domain SemVer lives in `index.json`.

Release numbers below are the `catalogVersion` field in `index.json`. Dates are the commit
dates of the change that set that value. Git tags in this repository (`0.1.0`, `1.1.0`,
`1.1.1`, `1.1.2`, `1.1.3`, `1.2.0`) do not follow `catalogVersion`; where a tag falls inside a
release it is listed under that release. There are no `2.0.0` or `2.1.0` git tags.

## [Unreleased]

Changes on `main` after `catalogVersion` 2.1.0 (commit `2706f3c`). `catalogVersion` is
unchanged; per-domain versions in `index.json` record the domain content changes below.

### Added

- Banking and telco mappings: class, property and relationship mappings replace the stub
  generic mappings for FIN, SUB, NUM, BIL and CHG; industry mappings for the banking (FIN,
  CMS, CRM, CARD, LNS, TRE, CVM) and telco (SUB, NUM, BIL, CHG, CVM) overlays; value-type
  (`sh:datatype` / `sh:class`) shapes for overlay classes that had none. No new
  `sh:minCount`, so these are MINOR domain bumps
- Workbench Overview page: a "Start here" panel with a guided example
- Workbench icon: ecosystem.Ai Ontology icon replaces the ecosystemcode.com favicon
- Optional public-site mode for the agents (`AGENTS_PUBLIC_MODE`), with a source connection
  host policy (`AGENTS_SOURCE_EGRESS`, `AGENTS_SOURCE_ALLOWED_HOSTS`); both off by default
- Google Gemini and Vertex AI OpenAI-compatible endpoints for the LLM client — `fc5ad99`, 2026-11-13
- Deploy, health check and rollback runbook (`docs/deploy.md`) and product FAQ (`docs/FAQ.md`)

- CRUD agent package generation: downloadable Python 3.14 FastAPI + MCP agent for
  PostgreSQL or MongoDB (`agents/data_agent/emit_crud.py`, CRUD agent page, tests) — `2f14069`, 2026-10-29
- Session ontology support in the workbench (add and update your own Turtle in the browser tab) — `63adb7a`, 2026-10-31
- Ontology validation modal and catalog validation tools, with an optional
  `ONTOLOGY_VALIDATION_SERVER` — `41ba369`, 2026-10-31
- Deep ontology and SHACL check (`tools/validate-ontology.py`) run by `tools/validate-catalog.sh`,
  and the validation service documented in `meta-data/validation-service.md` — `1ecff09`, 2026-11-14
- Workbench ontology intelligence client (`agents/shared/workbench_client.py`) with
  `WORKBENCH_ONTOLOGY_SERVER` / `WORKBENCH_API_KEY` settings and tests — `eb72657`, 2026-10-31

### Changed

- Graph canvas and hierarchy view reworked — `9ce233a`, 2026-10-30
- Multi-arch build scripts simplified (`agents/01-build.sh`, `agents/02-push.sh`) — `16f0480`, 2026-10-31

### Fixed

- Catalog index now includes SHACL shapes declared in industry `overlay.ttl` files

### Security

- Agents: server-side API keys and connection credentials are masked in tool responses and logs
- Agents Docker image: runtime OS packages upgraded and minimum versions raised for pip,
  setuptools, wheel, pymongo, certifi and dnspython (CVE remediation) — `4aa62be`, 2026-11-11

## [2.1.0] — 2026-10-23

`catalogVersion` set to `2.1.0` in `2706f3c`. Includes git tags `1.1.3` (2026-08-13) and
`1.2.0` (2026-08-28). The catalog grows from 39 to 51 domains and from 5 to 6 industries.

### Added

- **Software industry** (`industries/software/`) and nine software operating domains:
  ARC (Architecture Management), BKS (Backend Services), CLD (Cloud Architecture), DBS
  (Database and Data Store Management), LIC (Licensing and Entitlements), MOB (Mobile
  Applications), REL (Release and Deployment), SRV (Server and Compute Management), UIA (User
  Interface Applications), with software overlays and mappings on shared enterprise domains
  and new core alignments — `2706f3c`, 2026-10-23
- **Retail-banking domains** CARD (Cards and Payment Instrument Management), LNS (Loan
  Servicing) and TRE (Treasury and Asset/Liability Management), each with a banking overlay,
  generic mappings and curated core alignments (PR #7, tag `1.1.3`) — `9e6ebf9`, 2026-08-13
- RDF/XML OWL companions for CARD, LNS and TRE — `bf3fc7f`, 2026-08-13
- Catalog and Data agents with the React workbench, tests, and multi-arch Docker build/push
  scripts for `ecosystemai/ecosystem-domain-catalog` (`agents/`) — `45e73af`, 2026-08-16
- Bidirectional ontology-to-data mapping and PostgreSQL / MongoDB schema generation from
  OWL + SHACL — `6fd5bbc`, 2026-08-28

### Changed

- CRM and CVM data mapping made fail-closed: CRM ontology, shapes and mappings and the CVM
  mapping updated so ambiguous or unmapped fields require review (PR #8, tag `1.2.0`) — `05cc8a2`, 2026-08-28
- Salesforce mappings kept on CRM only — `ccdd622`, 2026-08-13

## [2.0.0] — 2026-08-01

`catalogVersion` changed from `1.0.0` to `2.0.0` in `164afe0` ("publish crm 2.0 metadata").
Includes git tag `1.1.1` (2026-07-16). Tag `1.1.2` (2026-08-02) is the first tag containing
this change. The catalog grows from 28 to 39 domains.

### Added

- **MVNO operational telco domains** (11): BIL (Telecom Billing Management), CHG (Charging
  and Balance Management), MED (Usage Mediation Management), NUM (Number, SIM and Portability
  Management), PRM (Partner and Dealer Management), PRV (Provisioning and Activation
  Management), RAF (Revenue Assurance and Fraud Management), SAM (Service Assurance
  Management), SIV (Service Catalog and Inventory Management), SUB (Subscriber and
  Subscription Management), WSP (Wholesale Partner and Settlement Management) — `b4a0bad`, 2026-07-16 (PR #4, tag `1.1.1`)
- **Core shared-entity vocabulary** `core/ontology.ttl` (34 canonical common entities) and
  curated `core/alignments.ttl` (`owl:equivalentClass` / `rdfs:subClassOf` links and
  documented false friends); validator checks core files and every alignment triple;
  `playbooks/add-alignment.md` — `4b12373`, 2026-07-17
- CRM 2.0 model: party, person, organisation, customer relationship, assignment, consent,
  campaign member, lead conversion, stage transition, opportunity and quote lines;
  manifest entities and metadata updated — `164afe0`, 2026-08-01
- CRM industry overlays aligned with party relationships for telco, healthcare and gambling,
  and a full telco CRM composition with a comprehensive telco source mapping and sample SQL
  (PR #5) — 2026-08-01
- Expanded industry models (`common.ttl` and `industry.md`) for banking, gambling,
  healthcare, insurance and telco, with standardised cross-domain integration details — 2026-08-01
- Ontology-to-SQL mapping architecture documented in the README — `168893c`, 2026-08-02

### Changed

- Mapping assets moved beside the domain or overlay they extend
  (`domains/{id}/mappings/`, `domains/{id}/industries/{industry}/mappings/`); the
  repository-root `mappings/` path removed and the source registry moved to
  `meta-data/mappings/` (PR #5) — 2026-08-01

### Added after 2.0.0 (same `catalogVersion`)

- RDF/XML (`.owl`) versions of ontology, mappings and shapes for CRM and CVM, and
  `tools/ttl-to-owl.py` to regenerate them (PR #6) — `fb90393`, `0b7a616`, 2026-08-04

## [1.1.0] — 2026-07-15

Public collaboration refresh and domain coverage release. All domain entries in `index.json`
are aligned to **version `1.1.0`**.

### Added

- Public collaboration docs: `LICENSE` (Apache-2.0, Copyright 2026 Ecogenetic LLC),
  `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `GOVERNANCE.md`, GitHub PR/issue templates
- Published design package under `meta-data/` for external product consumers
- Industry overlay for every domain (≥1 industry per domain)
- Validator rules: SemVer format for `version`; `industries` length ≥ 1

### Changed

- README repositioned for ontology / taxonomy / KG specialists
- AGENTS.md and playbooks updated for manifest SemVer policy and public PR titles
- All domain `index.json` versions set to `1.1.0` for this release
- Removed downstream consumer / server-sync instructions from this repo (sync is owned by
  consuming product build pipelines)
