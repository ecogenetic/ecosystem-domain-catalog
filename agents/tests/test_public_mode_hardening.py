#!/usr/bin/env python3.14
"""Per-source routes in public mode, source egress policy, and secret redaction."""
from __future__ import annotations

import logging

import pytest
from fastapi.testclient import TestClient

from agents.shared import egress
from agents.shared.redact import RedactingFilter, redact_payload, redact_text

PER_SOURCE = [
    ("post", "/v1/sources/pm-src/introspect", {}),
    ("post", "/v1/sources/pm-src/sample", {"collection": "customers"}),
    ("post", "/v1/sources/pm-src/map", {}),
    ("post", "/v1/sources/pm-src/query", {"query": "count customers"}),
    ("post", "/v1/sources/pm-src/compile", {"query": "count customers"}),
    ("post", "/v1/sources/pm-src/execute", {"plan": {}}),
    ("get", "/v1/sources/pm-src/coverage", None),
    ("get", "/v1/sources/pm-src/complexity", None),
]


@pytest.fixture()
def data_client():
    from agents.data_agent.app import app

    return TestClient(app)


@pytest.mark.parametrize("method,path,body", PER_SOURCE)
def test_public_mode_blocks_per_source_routes(monkeypatch, data_client, method, path, body):
    monkeypatch.delenv("AGENTS_PUBLIC_MODE", raising=False)
    assert data_client.post("/v1/sources/connect", json={"kind": "memory", "uri": "memory://sample", "sourceId": "pm-src"}).json()["ok"]
    monkeypatch.setenv("AGENTS_PUBLIC_MODE", "1")
    res = data_client.post(path, json=body) if method == "post" else data_client.get(path)
    assert res.status_code == 403
    assert res.json()["error"] == "disabled_in_public_mode"


def test_per_source_routes_work_when_public_mode_off(monkeypatch, data_client):
    monkeypatch.delenv("AGENTS_PUBLIC_MODE", raising=False)
    assert data_client.post("/v1/sources/connect", json={"kind": "memory", "uri": "memory://sample", "sourceId": "pm-open"}).json()["ok"]
    res = data_client.post("/v1/sources/pm-open/introspect", json={})
    assert res.status_code == 200
    assert data_client.get("/v1/sources/pm-open/coverage").status_code == 200
    names = {t["name"] for t in data_client.post("/mcp/tools/list").json()["tools"]}
    assert {"introspect_schema", "sample_records", "query_mapped_data"} <= names


def test_public_mode_hides_per_source_tools_from_mcp(monkeypatch, data_client):
    monkeypatch.setenv("AGENTS_PUBLIC_MODE", "1")
    names = {t["name"] for t in data_client.post("/mcp/tools/list").json()["tools"]}
    assert not names & {"introspect_schema", "sample_records", "map_to_catalog", "query_mapped_data",
                        "compile_query_plan", "execute_query_plan", "mapping_coverage", "assess_complexity"}
    rpc = data_client.post("/mcp", json={"jsonrpc": "2.0", "id": 7, "method": "tools/call",
                                         "params": {"name": "sample_records", "arguments": {"id": "x"}}})
    assert rpc.status_code == 403


# --- egress policy ---------------------------------------------------------


@pytest.fixture()
def private_policy(monkeypatch):
    monkeypatch.setenv("AGENTS_SOURCE_EGRESS", "private")
    monkeypatch.delenv("AGENTS_SOURCE_ALLOWED_HOSTS", raising=False)


@pytest.mark.parametrize(
    "uri",
    [
        "postgresql://u:p@10.1.2.3:5432/db",
        "postgresql://u:p@192.168.0.10/db",
        "postgresql://u:p@127.0.0.1/db",
        "mongodb://u:p@host.docker.internal:27017/db",
        "mongodb://172.16.0.5:27017,172.16.0.6:27017/db?replicaSet=rs0",
        "postgresql://u:p@[::1]:5432/db",
    ],
)
def test_private_policy_allows_private_hosts(private_policy, uri):
    egress.check_source_uri(uri)


@pytest.mark.parametrize(
    "uri",
    [
        "postgresql://u:p@8.8.8.8/db",
        "mongodb://10.0.0.1:27017,1.1.1.1:27017/db",
        "postgresql://u:p@169.254.169.254/db",
        "mongodb+srv://u:p@cluster0.example.net/db",
        "postgresql://u:p@[fe80::1]/db",
    ],
)
def test_private_policy_refuses_public_and_link_local(private_policy, uri):
    with pytest.raises(egress.EgressDenied):
        egress.check_source_uri(uri)


def test_allowlist_policy(monkeypatch):
    monkeypatch.setenv("AGENTS_SOURCE_EGRESS", "allowlist")
    monkeypatch.setenv("AGENTS_SOURCE_ALLOWED_HOSTS", "db.internal.example, 203.0.113.0/24")
    egress.check_source_uri("postgresql://u:p@203.0.113.9/db")
    egress.check_source_uri("mongodb+srv://u:p@db.internal.example/db")
    with pytest.raises(egress.EgressDenied):
        egress.check_source_uri("postgresql://u:p@10.0.0.1/db")


def test_policy_defaults(monkeypatch):
    monkeypatch.delenv("AGENTS_SOURCE_EGRESS", raising=False)
    monkeypatch.delenv("AGENTS_PUBLIC_MODE", raising=False)
    assert egress.egress_policy() == "any"
    egress.check_source_uri("postgresql://u:p@8.8.8.8/db")
    monkeypatch.setenv("AGENTS_PUBLIC_MODE", "1")
    assert egress.egress_policy() == "private"


def test_connect_source_refuses_disallowed_host_without_echoing_uri(monkeypatch, data_client):
    monkeypatch.delenv("AGENTS_PUBLIC_MODE", raising=False)
    monkeypatch.setenv("AGENTS_SOURCE_EGRESS", "private")
    uri = "postgresql://admin:s3cretpass@8.8.8.8:5432/prod"
    body = data_client.post("/v1/sources/connect", json={"kind": "postgresql", "uri": uri}).json()
    assert body["ok"] is False
    assert "egress" in body["error"]
    assert "s3cretpass" not in body["error"] and "8.8.8.8" not in body["error"]


# --- redaction --------------------------------------------------------------


def test_workbench_key_never_in_tool_responses(monkeypatch, data_client):
    key = "ewb_public_TESTKEY_1234567890"
    monkeypatch.setenv("WORKBENCH_API_KEY", key)
    monkeypatch.delenv("AGENTS_PUBLIC_MODE", raising=False)
    res = data_client.post("/v1/diagnose", json={"error": f"upstream said {key}", "lastTool": "x"})
    assert key not in res.text
    info = data_client.get("/mcp/info")
    assert key not in info.text


def test_redact_payload_masks_secrets_and_uri_credentials(monkeypatch):
    monkeypatch.setenv("WORKBENCH_API_KEY", "ewb_public_ABCDEF")
    out = redact_payload(
        {
            "error": "failed postgresql://bob:hunter22@10.0.0.1/db password=hunter22",
            "nested": [{"text": "Bearer ewb_public_ABCDEF"}],
            "code": "DATABASE_URL = 'postgresql://user:pass@localhost/db'",
        }
    )
    assert "hunter22" not in out["error"] and "bob" not in out["error"]
    assert "ewb_public_ABCDEF" not in out["nested"][0]["text"]
    # generated code outside sensitive keys is left intact
    assert out["code"] == "DATABASE_URL = 'postgresql://user:pass@localhost/db'"


def test_log_filter_masks_secrets(monkeypatch):
    monkeypatch.setenv("WORKBENCH_API_KEY", "ewb_public_LOGKEY99")
    record = logging.LogRecord("t", logging.INFO, __file__, 1, "calling with %s and %s", ("ewb_public_LOGKEY99", "mongodb://a:b@h/db"), None)
    RedactingFilter().filter(record)
    msg = record.getMessage()
    assert "ewb_public_LOGKEY99" not in msg and "a:b@" not in msg
    assert redact_text("x", None) == "x"


def test_empty_blocked_list_env_keeps_defaults(monkeypatch, data_client):
    # docker-compose passes unset variables through as empty strings
    monkeypatch.setenv("AGENTS_PUBLIC_MODE", "1")
    monkeypatch.setenv("AGENTS_PUBLIC_BLOCKED_TOOLS", "")
    assert data_client.post("/v1/sources/connect", json={"kind": "memory", "uri": "memory://sample"}).status_code == 403
