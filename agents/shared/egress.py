#!/usr/bin/env python3.14
"""Restrict which hosts a data source connection may reach.

Policy (AGENTS_SOURCE_EGRESS):

* ``any``      no restriction (default for local use).
* ``private``  only loopback, private (RFC 1918 / RFC 4193) addresses and
               ``host.docker.internal``, plus anything in AGENTS_SOURCE_ALLOWED_HOSTS.
* ``allowlist`` only hosts listed in AGENTS_SOURCE_ALLOWED_HOSTS.

When AGENTS_PUBLIC_MODE is on and AGENTS_SOURCE_EGRESS is unset, ``private`` applies.
AGENTS_SOURCE_ALLOWED_HOSTS is a comma-separated list of host names, IP addresses or CIDR
ranges. Link-local addresses (including cloud metadata endpoints) are refused under every
policy except ``any``.
"""

from __future__ import annotations

import ipaddress
import os
import socket
from typing import Iterable
from urllib.parse import urlsplit

DOCKER_HOST_NAMES = {"host.docker.internal", "gateway.docker.internal"}


class EgressDenied(ValueError):
    """Raised when a source URI points at a host the egress policy does not allow."""


def _public_mode() -> bool:
    return os.environ.get("AGENTS_PUBLIC_MODE", "").strip().lower() in {"1", "true", "yes"}


def egress_policy() -> str:
    raw = os.environ.get("AGENTS_SOURCE_EGRESS", "").strip().lower()
    if raw in {"any", "private", "allowlist"}:
        return raw
    return "private" if _public_mode() else "any"


def allowed_entries() -> list[str]:
    raw = os.environ.get("AGENTS_SOURCE_ALLOWED_HOSTS", "")
    return [item.strip().lower() for item in raw.split(",") if item.strip()]


def uri_hosts(uri: str) -> list[str]:
    """Host names in a connection URI, including every host of a multi-host MongoDB URI."""
    parts = urlsplit(uri or "")
    netloc = parts.netloc.rsplit("@", 1)[-1]
    hosts: list[str] = []
    for item in netloc.split(","):
        item = item.strip()
        if not item:
            continue
        if item.startswith("["):
            host = item[1 : item.find("]")] if "]" in item else item[1:]
        else:
            host = item.rsplit(":", 1)[0] if item.count(":") == 1 else item
        if host:
            hosts.append(host.lower())
    if not hosts:
        # libpq style ?host=... parameters
        for chunk in (parts.query or "").split("&"):
            key, _, value = chunk.partition("=")
            if key.lower() == "host" and value:
                hosts.extend(h.strip().lower() for h in value.split(",") if h.strip())
    return hosts


def _ip(value: str) -> ipaddress.IPv4Address | ipaddress.IPv6Address | None:
    try:
        return ipaddress.ip_address(value)
    except ValueError:
        return None


def _resolve(host: str) -> list[ipaddress.IPv4Address | ipaddress.IPv6Address]:
    literal = _ip(host)
    if literal is not None:
        return [literal]
    try:
        infos = socket.getaddrinfo(host, None)
    except OSError:
        return []
    out = []
    for info in infos:
        addr = _ip(str(info[4][0]).split("%", 1)[0])
        if addr is not None:
            out.append(addr)
    return out


def _in_allowlist(host: str, addrs: Iterable, entries: list[str]) -> bool:
    if host in entries:
        return True
    networks = []
    for entry in entries:
        try:
            networks.append(ipaddress.ip_network(entry, strict=False))
        except ValueError:
            continue
    addrs = list(addrs)
    return bool(networks) and bool(addrs) and all(any(a in n for n in networks) for a in addrs)


def _is_private(addr) -> bool:
    if addr.is_link_local or addr.is_multicast or addr.is_unspecified:
        return False
    return addr.is_loopback or addr.is_private


def check_host(host: str, *, srv: bool = False) -> None:
    policy = egress_policy()
    if policy == "any":
        return
    entries = allowed_entries()
    # SRV records are resolved by the driver, so only an explicit name allowlist can cover them.
    addrs = [] if srv else _resolve(host)
    if _in_allowlist(host, addrs, entries):
        return
    if policy == "private" and not srv:
        if host in DOCKER_HOST_NAMES:
            return
        if addrs and all(_is_private(a) for a in addrs):
            return
    raise EgressDenied("source host is not allowed by the egress policy (AGENTS_SOURCE_EGRESS)")


def check_source_uri(uri: str) -> None:
    """Raise EgressDenied unless every host in ``uri`` is allowed by the current policy."""
    if egress_policy() == "any":
        return
    scheme = (urlsplit(uri or "").scheme or "").lower()
    hosts = uri_hosts(uri)
    if not hosts:
        # A host-less URI means a local socket for libpq; refuse unless policy allows private.
        if egress_policy() == "private" and scheme in {"postgres", "postgresql"}:
            return
        raise EgressDenied("source URI has no host the egress policy can check")
    for host in hosts:
        check_host(host, srv=scheme == "mongodb+srv")
