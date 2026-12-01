#!/usr/bin/env python3.14
"""AGENTS_PUBLIC_MODE=1 refuses outward-reaching Data Agent tools on every entry point."""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient


@pytest.fixture()
def data_client():
    from agents.data_agent.app import app

    return TestClient(app)


def test_public_mode_off_by_default(monkeypatch, data_client):
    monkeypatch.delenv("AGENTS_PUBLIC_MODE", raising=False)
    res = data_client.post("/v1/sources/connect", json={"kind": "memory", "uri": "memory://sample", "sourceId": "pm-off"})
    assert res.status_code == 200
    assert res.json().get("ok") is True
    assert data_client.get("/mcp/info").json()["publicMode"] is False


@pytest.mark.parametrize(
    "path,body",
    [
        ("/v1/sources/connect", {"kind": "memory", "uri": "memory://sample", "sourceId": "pm-on"}),
        ("/v1/tools/connect_source", {"kind": "memory", "uri": "memory://sample"}),
        ("/v1/physical/ddl", {"domainId": "crm"}),
        ("/v1/physical/mongo-schema", {"domainId": "crm"}),
        ("/v1/physical/compile", {"domainId": "crm"}),
        ("/v1/physical/materialize", {"sourceId": "gen-crm", "domainId": "crm"}),
        ("/v1/physical/crud-agent", {"domainId": "crm", "target": "postgresql"}),
    ],
)
def test_public_mode_blocks_rest(monkeypatch, data_client, path, body):
    monkeypatch.setenv("AGENTS_PUBLIC_MODE", "1")
    res = data_client.post(path, json=body)
    assert res.status_code == 403
    assert res.json()["error"] == "disabled_in_public_mode"


def test_public_mode_blocks_mcp(monkeypatch, data_client):
    monkeypatch.setenv("AGENTS_PUBLIC_MODE", "1")
    rpc = data_client.post(
        "/mcp",
        json={"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "generate_crud_agent", "arguments": {"domainId": "crm"}}},
    )
    assert rpc.status_code == 403
    assert rpc.json()["error"]["code"] == -32001
    call = data_client.post("/mcp/tools/call", json={"name": "connect_source", "arguments": {"kind": "memory"}})
    assert call.status_code == 403
    assert call.json()["isError"] is True
    listed = {t["name"] for t in data_client.post("/mcp/tools/list").json()["tools"]}
    assert "connect_source" not in listed and "generate_crud_agent" not in listed
    assert "validate_iris" in listed
    info = data_client.get("/mcp/info").json()
    assert info["publicMode"] is True and "generate_ddl" in info["disabledTools"]


def test_public_mode_keeps_catalog_and_health(monkeypatch, catalog_ready):
    monkeypatch.setenv("AGENTS_PUBLIC_MODE", "1")
    from agents.gateway import app

    client = TestClient(app)
    assert client.get("/v1/health").json()["ok"] is True
    assert client.get("/data/v1/health").json()["ok"] is True
    body = client.post("/catalog/v1/search", json={"query": "deal", "limit": 4}).json()
    assert any("Opportunity" in m.get("iri", "") for m in body.get("matches") or [])


def test_blocked_list_override(monkeypatch, data_client):
    monkeypatch.setenv("AGENTS_PUBLIC_MODE", "1")
    monkeypatch.setenv("AGENTS_PUBLIC_BLOCKED_TOOLS", "generate_crud_agent")
    assert data_client.post("/v1/physical/ddl", json={"domainId": "crm"}).status_code == 200
    assert data_client.post("/v1/physical/crud-agent", json={"domainId": "crm"}).status_code == 403
