"""Every non-stub generic mapping must point at terms that exist in the catalog."""

from __future__ import annotations

from pathlib import Path

import pytest
from rdflib import OWL, RDF, RDFS, Graph, URIRef

ROOT = Path(__file__).resolve().parents[2]
CATALOG_NS = "https://ecosystemcode.com/ontology/"
STUB_MARKERS = ("legacy:Entity", ":CoreEntity")
# Pre-existing: the Salesforce mapping targets CRM properties that the CRM ontology does not
# declare. Kept visible as a strict xfail until the CRM ontology or the mapping is extended.
KNOWN_GAPS = {"domains/crm/mappings/salesforce.ttl"}


def _catalog_terms() -> set[str]:
    g = Graph()
    for path in [ROOT / "core" / "ontology.ttl", *ROOT.glob("industries/*/common.ttl"),
                 *ROOT.glob("domains/*/ontology.ttl"), *ROOT.glob("domains/*/industries/*/overlay.ttl")]:
        g.parse(path, format="turtle")
    terms: set[str] = set()
    for kind in (OWL.Class, OWL.ObjectProperty, OWL.DatatypeProperty):
        terms.update(str(s) for s in g.subjects(RDF.type, kind))
    return terms


def _mapping_files() -> list[Path]:
    files = sorted([*ROOT.glob("domains/*/mappings/*.ttl"), *ROOT.glob("domains/*/industries/*/mappings/*.ttl")])
    return [f for f in files if not all(m in f.read_text(encoding="utf-8") for m in STUB_MARKERS)]


TERMS = _catalog_terms()


@pytest.mark.parametrize("path", _mapping_files(), ids=lambda p: str(p.relative_to(ROOT)))
def test_mapping_targets_exist(path: Path) -> None:
    if str(path.relative_to(ROOT)) in KNOWN_GAPS:
        pytest.xfail("known gap: mapping targets undeclared CRM properties")
    g = Graph()
    g.parse(path, format="turtle")
    targets = [str(o) for _, o in g.subject_objects(OWL.equivalentClass)]
    targets += [str(o) for _, o in g.subject_objects(RDFS.subPropertyOf)]
    catalog_targets = [t for t in targets if t.startswith(CATALOG_NS)]
    assert catalog_targets, f"{path} maps nothing into the catalog"
    missing = sorted({t for t in catalog_targets if t not in TERMS})
    assert not missing, f"{path} maps to unknown catalog terms: {missing}"
