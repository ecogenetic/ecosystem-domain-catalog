# Deploy runbook: ontology.ecosystem.ai

This runbook covers how the public catalog site is built, how its container runs, how to
check it is healthy, and how to roll it back. It is written from the files in this
repository (`agents/01-build.sh`, `agents/02-push.sh`, `agents/Dockerfile`,
`agents/docker-compose.yml`, `agents/__main__.py`, `agents/gateway.py`). Facts about the
production host that are not in the repository are listed in
[What is not in this repository](#what-is-not-in-this-repository) and must be confirmed by
the site owner before this runbook is complete.

## 1. What runs

One container, one process: the **Ecosystem Agents gateway** (FastAPI + Uvicorn, Python 3.14).

| Path | Served by | Purpose |
|---|---|---|
| `/` and SPA routes | `agents/gateway.py` | React workbench, baked into the image at build time |
| `/catalog/*` | Catalog Agent (`agents/catalog_agent/app.py`) | Catalog search, concepts, mappings, MCP |
| `/data/*` | Data Agent (`agents/data_agent/app.py`) | Source connect, mapping, schema generation, CRUD agent zip, MCP |
| `/docs` | `agents/gateway.py` | Links to both Swagger UIs |
| `/v1/health` | `agents/gateway.py` | Gateway liveness |

The catalog content (`index.json`, `industries.json`, `core/`, `domains/`, `industries/`) is
copied into the image and the catalog index is rebuilt during `docker build`
(`rebuild_index(incremental=False)` in the Dockerfile). A catalog change therefore needs a
new image; nothing is synced at runtime.

Runtime state (`AGENTS_DATA_DIR=/app/agents/data`: SQLite index, pickled graph, connected
sources) lives inside the container filesystem. Restarting the container resets connected
sources to empty and keeps the index that was baked at build time. No volume is required.

## 2. Build and push (AI Ops)

Builds are run by AI Ops (Kai) from Discord:

```text
/build job:ecosystem-domain-catalog
```

That job runs `agents/01-build.sh` and pushes the image to Docker Hub as
`ecosystemai/ecosystem-domain-catalog` (via `agents/02-push.sh`). The job definition itself
lives outside this repository.

What the scripts do (run from any directory; the build context is the repository root):

| Step | Script | Result |
|---|---|---|
| Build | `agents/01-build.sh` | `docker build --platform linux/amd64` and `linux/arm64` with `agents/Dockerfile`; tags `ecosystemai/ecosystem-domain-catalog:amd64` and `:arm64`; tags the native architecture as `:${TAG}` and `ecosystem-domain-catalog:local` |
| Push | `agents/02-push.sh` | pushes `:amd64` and `:arm64`; publishes a multi-arch manifest `:${TAG}` with `docker buildx imagetools create` (falls back to `docker push :${TAG}`) |

Both scripts read `IMAGE` (default `ecosystemai/ecosystem-domain-catalog`) and `TAG`
(default `latest`).

### Image tags today

Images are tagged **`latest` only** unless the caller sets `TAG`. The per-architecture tags
`:amd64` and `:arm64` are overwritten on every build. Nothing in the scripts writes a
version tag (for example the catalog version `2.1.0` from `index.json`) or a git SHA.

Consequence: if every build uses `TAG=latest`, the previous image is only reachable by its
digest, and a rollback by tag is not possible.

### Recommended tagging (no script change needed)

Pass a unique tag on every build and keep `latest` as an alias:

```bash
VERSION=$(python3 -c "import json;print(json.load(open('index.json'))['catalogVersion'])")
SHA=$(git rev-parse --short HEAD)
TAG="${VERSION}-${SHA}" ./agents/01-build.sh
TAG="${VERSION}-${SHA}" ./agents/02-push.sh
TAG=latest ./agents/02-push.sh        # re-points latest at the same per-arch images
```

`docker buildx imagetools create` resolves `:amd64` and `:arm64` to digests when it
creates the manifest, so `:2.1.0-<sha>` stays valid after later builds overwrite the
per-architecture tags. Record each deployed tag (and its digest from
`docker buildx imagetools inspect`) in the release notes or the AI Ops build log.

## 3. Run the container

From the Dockerfile and compose file:

| Setting | Value |
|---|---|
| Command | `python3 -m agents --host 0.0.0.0 --port 8080` (Dockerfile `CMD`) |
| Container port | `8080` (`EXPOSE 8080`, `AGENTS_PORT=8080`) |
| Required env | none (all have defaults) |
| Optional env | `AGENTS_CORS_ORIGINS`, `ECOSYSTEM_LLM_BASE_URL`, `ECOSYSTEM_LLM_MODEL`, `ECOSYSTEM_LLM_API_KEY`, `ONTOLOGY_VALIDATION_SERVER`, `WORKBENCH_ONTOLOGY_SERVER`, `WORKBENCH_API_KEY` |
| Public site env | `AGENTS_PUBLIC_MODE=1` on ontology.ecosystem.ai; optional `AGENTS_SOURCE_EGRESS`, `AGENTS_SOURCE_ALLOWED_HOSTS`, `AGENTS_PUBLIC_BLOCKED_TOOLS` (see `agents/.env.example`) |
| Volumes | none |

Local equivalent (what compose does):

```bash
docker compose -f agents/docker-compose.yml up --build
# or, with a pushed image:
docker run -d --name ecosystem-domain-catalog -p 8080:8080 \
  ecosystemai/ecosystem-domain-catalog:<tag>
```

Secrets (`*_API_KEY`) are supplied by the host environment, never committed. See
`agents/.env.example` for names only.

## 4. Health check

The app already exposes health routes; no new endpoint is required.

| Endpoint | Meaning | Expected |
|---|---|---|
| `GET /v1/health` | gateway process is up | `200` `{"ok":true,"service":"Ecosystem Agents",...}` |
| `GET /catalog/v1/health` | Catalog Agent mounted | `200` `{"ok":true,"service":"Ecosystem Catalog Agent"}` |
| `GET /data/v1/health` | Data Agent mounted | `200` `{"ok":true,"service":"Ecosystem Data Agent"}` |
| `GET /catalog/v1/index/health` | catalog index is complete | `200` with `"ok":true`, `"missingDomains":[]`, `"staleFiles":[]` |
| `GET /catalog/v1/domains` | catalog content loaded | `domains` array length equals the number of entries in `index.json` (51 at catalog 2.1.0) |

These routes are covered by `agents/tests/test_http_apps.py`
(`test_catalog_app_health_and_search`, gateway one-port test).

The compose file defines a container healthcheck against `http://127.0.0.1:8080/v1/health`
(interval 30s, timeout 5s, retries 3, start period 15s). The Dockerfile has no
`HEALTHCHECK`, so a host that runs the image without compose has no container health check
unless it adds one, for example:

```bash
docker run ... --health-cmd \
  "python3 -c \"import urllib.request; urllib.request.urlopen('http://127.0.0.1:8080/v1/health')\"" \
  --health-interval 30s --health-timeout 5s --health-retries 3 --health-start-period 15s ...
```

Post-deploy smoke test (read-only, safe to run against production):

```bash
BASE=https://ontology.ecosystem.ai
curl -fsS "$BASE/v1/health"
curl -fsS "$BASE/catalog/v1/health"
curl -fsS "$BASE/data/v1/health"
curl -fsS "$BASE/catalog/v1/index/health" | python3 -c "import json,sys;d=json.load(sys.stdin);assert d['ok'] and not d['missingDomains'],d"
curl -fsS "$BASE/catalog/v1/domains" | python3 -c "import json,sys;print(len(json.load(sys.stdin)['domains']),'domains')"
curl -fsS "$BASE/" | grep -q '<div id="root">'
```

## 5. Deploy

1. Merge to `main`; CI (`.github/workflows/validate-catalog.yml`) must pass.
2. Run the AI Ops build (`/build job:ecosystem-domain-catalog`) with a unique `TAG`
   (section 2). Note the tag and digest.
3. Tell the site owner exactly what changes (diff summary, new tag) and get approval for a
   production restart.
4. On the production host: pull the new tag and replace the running container
   (host-specific command: see section 7).
5. Run the smoke test (section 4). On the public site also check that
   `GET /data/mcp/info` reports `"publicMode": true`. If any check fails, roll back (section 6).

## 6. Rollback

Rollback is a redeploy of the previous image tag:

1. Find the previous tag/digest in the build log or release notes.
2. On the host, pull that tag (or `ecosystemai/ecosystem-domain-catalog@sha256:<digest>`) and
   replace the running container with it, using the same run command and environment.
3. Run the smoke test.

The container keeps no persistent state, so rollback has no data migration step. Connected
sources held in memory are lost on any restart, forward or back.

If only `latest` has ever been pushed, the previous image can still be recovered by digest
if the host or Docker Hub still lists it; adopting unique tags (section 2) removes this risk.

## 7. What is not in this repository

These facts are needed to finish the deploy and rollback steps and must come from the site
owner:

1. **Host**: which machine or service runs the production container for
   `ontology.ecosystem.ai` (cloud VM, Kubernetes, managed container service), and who has
   access.
2. **Run / restart command**: the exact command or unit used in production (`docker run`
   flags, compose file, systemd unit, or orchestrator manifest), including container name,
   restart policy and environment variables set there.
3. **Ports**: which host port maps to container port `8080`.
4. **Reverse proxy**: the live site answers with `Server: nginx`; the nginx config
   location, the upstream it points to, TLS certificate management, and any path rules or
   access controls in front of the app.
5. **Image pull**: how the host gets a new image (manual `docker pull`, Watchtower or
   similar auto-pull of `latest`, CI/CD job), which tag it tracks, and which Docker Hub
   credentials it uses.
6. **Production environment**: which optional variables (section 3) are set in production,
   in particular `AGENTS_CORS_ORIGINS` and the LLM / Workbench settings.
7. **Previous tag**: which image tag or digest is running now, so a rollback target exists
   before the next deploy.
