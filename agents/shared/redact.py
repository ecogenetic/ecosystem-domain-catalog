#!/usr/bin/env python3.14
"""Remove credentials from strings before they leave the process."""

from __future__ import annotations

import logging
import os
import re
from typing import Any

MASK = "***"

_USERINFO_RE = re.compile(r"(?i)\b([a-z][a-z0-9+.\-]*://)[^/@\s'\"<>]+@")
_QUERY_SECRET_RE = re.compile(
    r"(?i)([?&;](?:password|passwd|pwd|pass|secret|token|api[_-]?key|access[_-]?key|sslpassword)=)[^&\s'\"<>]+"
)
_KEYWORD_SECRET_RE = re.compile(r"(?i)\b(password|passwd|pwd|sslpassword)\s*=\s*('(?:[^'\\]|\\.)*'|[^\s'\"]+)")


def _env_secrets() -> list[str]:
    names = ("WORKBENCH_API_KEY", "ECOSYSTEM_WORKBENCH_API_KEY", "ECOSYSTEM_LLM_API_KEY", "CRUD_LLM_API_KEY")
    return [v for v in (os.environ.get(n, "").strip() for n in names) if len(v) >= 4]


def redact_text(value: Any, *secrets: str | None) -> str:
    """Mask URI userinfo, password-style parameters, and any known secret values."""
    text = "" if value is None else str(value)
    for secret in [*(s for s in secrets if s), *_env_secrets()]:
        secret = str(secret)
        if len(secret) >= 4 and secret in text:
            text = text.replace(secret, MASK)
    text = _USERINFO_RE.sub(lambda m: f"{m.group(1)}{MASK}@", text)
    text = _QUERY_SECRET_RE.sub(lambda m: f"{m.group(1)}{MASK}", text)
    text = _KEYWORD_SECRET_RE.sub(lambda m: f"{m.group(1)}={MASK}", text)
    return text


def redact_uri(uri: str | None) -> str:
    return redact_text(uri)


# Keys whose string values may carry connection details or upstream error text.
_SENSITIVE_KEYS = {"uri", "url", "error", "message", "detail", "workbencherror", "dsn", "connection"}


def _mask_known(text: str) -> str:
    for secret in _env_secrets():
        if secret in text:
            text = text.replace(secret, MASK)
    return text


def redact_payload(value: Any, _key: str = "") -> Any:
    """Return a copy of a tool result with known secrets masked.

    Server-side secret values (for example WORKBENCH_API_KEY) are masked in every string.
    Fields that usually carry connection strings or error text also get URI userinfo and
    password parameters masked. Other content (generated code, Turtle, DDL) is left as is.
    """
    if isinstance(value, dict):
        return {k: redact_payload(v, str(k)) for k, v in value.items()}
    if isinstance(value, list):
        return [redact_payload(v, _key) for v in value]
    if isinstance(value, tuple):
        return tuple(redact_payload(v, _key) for v in value)
    if isinstance(value, str):
        if _key.lower() in _SENSITIVE_KEYS:
            return redact_text(value)
        return _mask_known(value)
    return value


class RedactingFilter(logging.Filter):
    """Mask secrets and URI credentials in log records before they are emitted."""

    def filter(self, record: logging.LogRecord) -> bool:
        try:
            message = record.getMessage()
        except Exception:  # noqa: BLE001
            return True
        cleaned = redact_text(message)
        if cleaned != message:
            record.msg = cleaned
            record.args = None
        if record.exc_info and record.exc_info[1] is not None:
            exc_text = redact_text(logging.Formatter().formatException(record.exc_info))
            record.exc_info = None
            record.exc_text = None
            record.msg = f"{record.msg}\n{exc_text}"
            record.args = None
        return True


_FILTER = RedactingFilter()
_LOGGERS = ("", "uvicorn", "uvicorn.error", "uvicorn.access", "fastapi", "httpx", "agents")


def install_log_redaction() -> None:
    """Attach the redacting filter to the root, uvicorn and httpx loggers and their handlers."""
    for name in _LOGGERS:
        logger = logging.getLogger(name)
        if _FILTER not in logger.filters:
            logger.addFilter(_FILTER)
        for handler in logger.handlers:
            if _FILTER not in handler.filters:
                handler.addFilter(_FILTER)
