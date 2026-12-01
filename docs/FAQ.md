# ecosystem.Ai Ontology: frequently asked questions

Answers here are taken from this repository. Counts are for catalog version **2.1.0**
(`catalogVersion` in [`index.json`](../index.json)) and change as the catalog grows.

## What is it?

The **ecosystem-domain-catalog** is an open, living catalog of business-domain
descriptions and seed ontologies, browsable at
[ontology.ecosystem.ai](https://ontology.ecosystem.ai). For each business domain (CRM,
billing, loan servicing, subscriber management and so on) it publishes:

- a plain-language **domain description** in seven fixed sections (`description.md`);
- an **OWL + SKOS** vocabulary in Turtle (`ontology.ttl`);
- **SHACL** completeness shapes (`shapes.ttl`);
- add-only **industry overlays** (`industries/{industry}/overlay.ttl` and `overlay.md`);
- **source mappings** from generic tables and columns, and in some cases named products, to
  the canonical classes and properties (`mappings/`).

A shared **core vocabulary** (`core/ontology.ttl`, 40 classes) and curated
**alignments** (`core/alignments.ttl`) connect the same real-world thing across domains,
for example `cvm:Customer` and `ecom:Customer` to `core:Customer`. They also record
"false friends" that share a name but mean different things, such as `crm:Account` (a
customer organisation) and `fin:Account` (a financial account).

Today the catalog holds **51 domains** and **6 industries**.

## Is it a product I can buy?

No. The catalog is not a priced product today. It is published under the Apache-2.0
licence. This FAQ makes no promise about pricing, support levels or service levels.

## Who is it for?

- **Ontologists, taxonomists and knowledge-graph engineers** who want reviewed seed
  ontologies to build on or contribute to.
- **Domain experts** who want to improve definitions, synonyms and industry terms.
- **Data and integration teams** who need a shared vocabulary to map source systems onto.
- **Builders of AI agents and generators** who need grounded, stable terms instead of
  free-text guesses.

## Which standards does it use?

| Layer | Standard | File |
|---|---|---|
| Vocabulary | W3C OWL and SKOS, serialised as RDF Turtle | `domains/{id}/ontology.ttl` |
| Completeness rules | W3C SHACL | `domains/{id}/shapes.ttl`, shapes section of `overlay.ttl` |
| Source mappings | `owl:equivalentClass`, `rdfs:subPropertyOf` | `domains/{id}/mappings/*.ttl` |
| Roles | classes under the BFO role branch (`bfo:0000023`) | `ontology.ttl` |
| Manifests | JSON | `index.json`, `industries.json` |

Some domains (CRM, CVM, CARD, LNS, TRE) also ship RDF/XML `.owl` companions generated
from the Turtle with `tools/ttl-to-owl.py`. The structural contract is
[`AGENTS.md`](../AGENTS.md); the published design rules are in [`meta-data/`](../meta-data/).

## What licence is it under?

[Apache License 2.0](../LICENSE), copyright 2026 Ecogenetic LLC. You may use, modify and
redistribute it, including commercially, under the terms of that licence.

## How do I use or download it?

- **Browse:** search classes, synonyms and definitions, and explore the hierarchy at
  [ontology.ecosystem.ai](https://ontology.ecosystem.ai).
- **Download:** clone or download the repository from
  [github.com/ecogenetic/ecosystem-domain-catalog](https://github.com/ecogenetic/ecosystem-domain-catalog).
  Every file is plain Turtle, Markdown or JSON.
- **Load in order** for multi-domain use: core and domain ontologies, then shared industry
  concepts and the selected overlay, then the base mapping, then the optional industry
  mapping (see the README section "From ontology to SQL").
- **Read programmatically:** the site exposes read endpoints such as
  `GET /catalog/v1/domains`, `GET /catalog/v1/ontology/{domainId}` and
  `GET /catalog/v1/concepts?iri=...`; Swagger is at `/catalog/docs`.
- **Run it yourself:** `agents/` contains a Python 3.14 workbench you can run locally or
  in Docker (`docker compose -f agents/docker-compose.yml up --build`). See
  [`agents/README.md`](../agents/README.md).

## How do agents use it?

The optional workbench in `agents/` has two agents behind one HTTP origin, each available
as OpenAPI and as MCP (JSON-RPC over HTTP or stdio):

- **Catalog Agent** (`/catalog`) searches the catalog by label, synonym or definition and
  returns only IRIs that exist in the graph. It keeps homonyms apart, expands the graph,
  and returns mappings, alignments and ontology Turtle. Deterministic graph retrieval is
  the default; an optional OpenAI-compatible model can re-rank results, but only over IRIs
  that already exist in the catalog.
- **Data Agent** (`/data`) maps a source schema (MongoDB, PostgreSQL, DDL, or an in-memory
  sample) onto catalog classes. It refuses to guess: ambiguous homonyms and mapping gaps
  must be resolved before a query runs. It also generates PostgreSQL DDL, MongoDB JSON
  Schema, or a downloadable CRUD agent package from a domain's OWL and SHACL.

The agents read the catalog; they never change `domains/` or `index.json`.

## How is it versioned? Are IRIs stable?

- Each domain carries its own **SemVer** `version` in `index.json`. Additive concepts,
  overlays or richer language are a MINOR bump; wording-only changes are PATCH; breaking
  SHACL changes (such as a new required `sh:minCount` on an existing concept) or removing a
  seed entity are MAJOR and need explicit maintainer approval.
- The catalog as a whole carries `catalogVersion` (currently 2.1.0); notable changes are in
  [`CHANGELOG.md`](../CHANGELOG.md).
- **IRIs are stable.** Once published, a class or property IRI is never renamed or
  removed. It is deprecated with `owl:deprecated true` and a replacement is added.
- IRIs follow `https://ecosystemcode.com/ontology/{domainId}#` for domains and
  `https://ecosystemcode.com/ontology/industry/{industryId}#` for industries. They are
  identifiers: the `ecosystemcode.com` host in them is fixed by the stable-IRI rule and does
  not change with the address of the site.
- Every change must pass `./tools/validate-catalog.sh`, which CI runs on every pull request.

## Which industries are covered, and how well?

| Industry | Domains with an overlay | Overlay classes (`owl:Class` in overlays) | Coverage |
|---|---|---|---|
| Software | 30 | 81 | broad (added in 2.1.0) |
| Banking | 27 | 137 | broad: includes cards, loan servicing and treasury domains |
| Telecommunications | 22 | 115 | broad: includes 11 operational telco domains (subscriber, number and SIM, provisioning, mediation, charging, billing, wholesale, revenue assurance, service assurance, service catalog, partners) |
| Healthcare | 7 | 34 | moderate |
| Gambling | 4 (CRM, CVM, CMS, POS) | 21 | **thin** |
| Insurance | 2 (CVM, GRC) | 12 | **thin** |

What is **not** covered today:

- **Video and online gaming** (as distinct from gambling) has no industry, overlay or
  domain.
- **MVNO** has no industry of its own. MVNO concepts (host MNO, wholesale agreements,
  MVNO-specific terms) appear only inside the telco overlays of the operational telco
  domains. There is no dedicated MVNO overlay or package.

## How do I contribute?

Read [`CONTRIBUTING.md`](../CONTRIBUTING.md), then the playbook for your change in
[`playbooks/`](../playbooks/) (add a domain, extend a domain, add an industry or overlay,
add an alignment or mapping). In short:

1. Branch from `main` and author files exactly per [`AGENTS.md`](../AGENTS.md).
2. Bump the domain `version` in `index.json` in the same change.
3. Run `./tools/validate-catalog.sh` until it passes.
4. Open a pull request with a conventional title (`feat(domain): ...`,
   `feat(overlay): ...`, `docs: ...`).

Good first contributions: better SKOS synonyms and definitions, an industry overlay that
encodes real terminology or regulatory differences, or SHACL completeness where generated
models need mandatory properties. Participation follows the
[Code of Conduct](../CODE_OF_CONDUCT.md); merge and release decisions follow
[`GOVERNANCE.md`](../GOVERNANCE.md).

## Where do I get help or report a problem?

- **Questions, content problems and proposals:** open an issue or pull request on
  [github.com/ecogenetic/ecosystem-domain-catalog](https://github.com/ecogenetic/ecosystem-domain-catalog).
- **Security issues:** do not open a public issue. Follow [`SECURITY.md`](../SECURITY.md)
  (private security advisory, or the contact on the
  [ecogenetic](https://github.com/ecogenetic) GitHub organisation profile).

This FAQ does not describe any paid support, response time or service level.
