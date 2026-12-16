import { ArrowUp, Download, Loader2 } from 'lucide-react';
import { FormEvent, useEffect, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { dataApi } from '../../adapters/dataApi';
import { errorText } from '../../adapters/http';
import {
  DATA_EXAMPLES,
  type MappingHomonym,
  type MappingReadiness,
  type PhysicalModel,
  type QueryResult,
} from '../../contracts/data';
import { useApp } from '../AppContext';
import { Button } from '../common/Button';
import { Card } from '../common/Card';
import { EmptyState } from '../common/EmptyState';
import { GraphCanvas } from '../common/GraphCanvas';
import { SearchableSelect, type SearchableOption } from '../common/SearchableSelect';
import type { GraphPayload } from '../../contracts/catalog';
import { DATA_STEPS, dataStepFromPath } from '../layout/nav';

const SAMPLE_DDL = `CREATE TABLE customer (
  id TEXT PRIMARY KEY,
  status TEXT,
  region TEXT
);
CREATE TABLE "order" (
  id TEXT PRIMARY KEY,
  customer_id TEXT REFERENCES customer(id),
  ordered_at TIMESTAMP,
  status TEXT
);`;

type SourceKind = 'mongodb' | 'postgresql' | 'ddl';

function queryErrorMessage(answer: QueryResult): string {
  if (answer.error === 'mapping_not_ready') return 'Resolve every ambiguous or unmatched source entity before querying.';
  if (answer.error === 'ambiguous_target_class') return `Name one business entity to count: ${(answer.targetCandidates || []).join(', ')}.`;
  if (answer.error === 'no_target_class') return 'Name the mapped business entity you want to count.';
  if (answer.error === 'unmapped_field') return 'The question uses a field that is not present in the reviewed mapping.';
  if (answer.error === 'unmapped_relationship') return 'The reviewed mapping has no join path for the entities in this question.';
  if (answer.error === 'unsupported_operator' || answer.error === 'unsupported_aggregate') {
    return 'That calculation is not supported by the verified query executor.';
  }
  if (answer.error === 'incomplete_execution') {
    return `The local join would exceed the verified limit of ${answer.maxRowsPerEntity ?? 10_000} rows per entity.`;
  }
  return answer.error || 'That question is outside the mapped data.';
}

function homonymOptions(homonym: MappingHomonym): NonNullable<MappingHomonym['options']> {
  return homonym.options?.length ? homonym.options : homonym.candidates.map((iri) => ({ iri }));
}

type GenSelection = { kind: 'catalog' | 'session' | 'paste'; id: string };

function parseGenSelection(raw: string): GenSelection {
  if (raw.startsWith('domain:')) return { kind: 'catalog', id: raw.slice('domain:'.length) };
  if (raw.startsWith('session:')) return { kind: 'session', id: raw.slice('session:'.length) };
  return { kind: 'paste', id: '' };
}

function genSelectionValue(sel: GenSelection): string {
  if (sel.kind === 'catalog') return `domain:${sel.id}`;
  if (sel.kind === 'session') return `session:${sel.id}`;
  return '';
}

const PG_DDL_HEADER = `-- Connection: postgresql://user:pass@localhost:5432/mydb
-- Create the database, then apply this file:
--   createdb mydb
--   psql "postgresql://user:pass@localhost:5432/mydb" -f schema.sql
`;

export function DataWizard() {
  const { useLlm, dataOk, sourceId, setSourceId, setSourceKind, domains, industries, sessionLibrary } = useApp();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const step = DATA_STEPS.indexOf(dataStepFromPath(pathname));
  const [kind, setKind] = useState<SourceKind>('mongodb');
  const [uri, setUri] = useState('mongodb://localhost:27017');
  const [database, setDatabase] = useState('mydb');
  const [ddl, setDdl] = useState(SAMPLE_DDL);
  const [ddlName, setDdlName] = useState('uploaded-schema');
  const [schemaOnly, setSchemaOnly] = useState(false);
  const [collections, setCollections] = useState<{ name: string; entity?: string; count?: number; infrastructure?: boolean }[]>([]);
  const [mapped, setMapped] = useState<{ entity: string; collection?: string; prefLabel?: string; definition?: string; catalogDomain?: string; joins?: { field: string; targetEntity: string }[] }[]>([]);
  const [unmapped, setUnmapped] = useState<{ entity: string; reason?: string }[]>([]);
  const [homonyms, setHomonyms] = useState<MappingHomonym[]>([]);
  const [mappingSelections, setMappingSelections] = useState<Record<string, string>>({});
  const [readiness, setReadiness] = useState<MappingReadiness | null>(null);
  const [coverage, setCoverage] = useState<number | null>(null);
  const [preferDomain, setPreferDomain] = useState('');
  const initialDomain = searchParams.get('domain') || '';
  const [genSelection, setGenSelection] = useState<GenSelection>(
    initialDomain ? { kind: 'catalog', id: initialDomain } : { kind: 'paste', id: '' },
  );
  const [genIndustry, setGenIndustry] = useState(searchParams.get('industry') || '');
  const [genTurtle, setGenTurtle] = useState('');
  const [genDdl, setGenDdl] = useState('');
  const [genModel, setGenModel] = useState<PhysicalModel | null>(null);
  const [genHeader, setGenHeader] = useState(PG_DDL_HEADER);
  const [query, setQuery] = useState('');
  const [answer, setAnswer] = useState<QueryResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<{ collection: string; documents: unknown[] } | null>(null);
  const [joinGraph, setJoinGraph] = useState<GraphPayload | null>(null);

  const genDomain = genSelection.kind === 'catalog' ? genSelection.id : '';
  const selectedSession = genSelection.kind === 'session'
    ? sessionLibrary.items.find((item) => item.id === genSelection.id) || null
    : null;

  const catalogDomainOptions: SearchableOption[] = [
    ...sessionLibrary.items.map((item) => ({
      id: `session:${item.id}`,
      label: item.name,
      hint: item.fileName || 'Uploaded ontology',
      group: 'Your ontologies',
      tone: 'session' as const,
    })),
    ...domains.map((d) => ({
      id: `domain:${d.id}`,
      label: d.name || d.id,
      hint: d.acronym || d.id,
      group: 'Catalog domains',
    })),
  ];

  useEffect(() => {
    const d = searchParams.get('domain');
    if (d) setGenSelection({ kind: 'catalog', id: d });
    const i = searchParams.get('industry');
    if (i) setGenIndustry(i);
    const sessionId = sessionStorage.getItem('ecosystem.generate.sessionId');
    const stored = sessionStorage.getItem('ecosystem.generate.turtle');
    if (sessionId) {
      setGenSelection({ kind: 'session', id: sessionId });
      sessionStorage.removeItem('ecosystem.generate.sessionId');
    }
    if (stored) {
      setGenTurtle(stored);
      sessionStorage.removeItem('ecosystem.generate.turtle');
      if (!sessionId && !d) setGenSelection({ kind: 'paste', id: '' });
    }
  }, [searchParams]);

  function ontologyPayload(): { domainId?: string; industry?: string; turtle?: string } {
    if (genSelection.kind === 'catalog') {
      return { domainId: genSelection.id, industry: genIndustry || undefined };
    }
    if (genSelection.kind === 'session') {
      const turtle = selectedSession?.turtle || genTurtle;
      return { turtle: turtle.trim() || undefined };
    }
    return { turtle: genTurtle.trim() || undefined };
  }

  if (dataOk === false) {
    return (
      <div className="page">
        <EmptyState title="Data agent is offline" body="Start the catalog agents gateway, then reload this page." />
      </div>
    );
  }

  async function connect(sample = false) {
    setBusy(true);
    setError('');
    try {
      const res = sample
        ? await dataApi.connect({ kind: 'memory', uri: 'memory://sample', database: 'sample', sourceId: 'sample' })
        : kind === 'ddl'
          ? await dataApi.connect({ kind: 'ddl', ddl, sourceId: ddlName || 'uploaded-schema' })
          : await dataApi.connect({ kind, uri, database, sourceId: database || undefined });
      if (!res.ok) {
        setError(res.error || 'Could not connect.');
        return;
      }
      setSourceId(res.sourceId);
      setSourceKind(sample ? 'memory' : kind === 'ddl' ? 'ddl' : kind);
      setSchemaOnly(Boolean(res.schemaOnly));
      setMapped([]);
      setUnmapped([]);
      setHomonyms([]);
      setMappingSelections({});
      setReadiness(null);
      setCoverage(null);
      setAnswer(null);
      setJoinGraph(null);
      navigate('/sources/understand');
      const schema = await dataApi.introspect(res.sourceId);
      setCollections((schema.collections || []).filter((c) => !c.infrastructure));
    } catch (err) {
      setError(errorText(err, 'Could not connect. Check the database, paste DDL, or use sample data.'));
    } finally {
      setBusy(false);
    }
  }

  async function mapNow(selections: Record<string, string> = mappingSelections) {
    setBusy(true);
    setError('');
    try {
      await dataApi.generateOntology(sourceId);
      const validation = await dataApi.validateOntology(sourceId);
      if (!validation.ok) throw new Error('Generated source ontology did not validate.');
      const mappedRes = await dataApi.map(sourceId, preferDomain, selections);
      setMapped(mappedRes.mapped || []);
      setUnmapped(mappedRes.unmapped || []);
      setHomonyms(mappedRes.homonyms || []);
      const cov = await dataApi.coverage(sourceId);
      setCoverage(cov.coveragePct);
      setReadiness(mappedRes.readiness || cov.readiness || null);
      const nodes = [
        ...(mappedRes.mapped || []).map((m) => ({
          iri: m.catalogIri || m.entity,
          prefLabel: m.prefLabel || m.entity,
          definition: m.definition,
          domainId: m.catalogDomain,
          kind: 'class',
        })),
        ...(mappedRes.unmapped || []).map((m) => ({
          iri: m.entity,
          prefLabel: m.entity,
          definition: m.reason,
          kind: 'unmapped',
        })),
      ];
      const edges = (mappedRes.mapped || []).flatMap(
        (m) =>
          (m.joins || []).map((j) => ({
            from: m.catalogIri || m.entity,
            to: j.targetEntity,
            rel: 'mapping',
          })),
      );
      setJoinGraph({ nodes, edges });
      navigate('/sources/map');
    } catch (err) {
      setError(errorText(err, 'Mapping failed. Review the source profile and catalog choices, then try again.'));
    } finally {
      setBusy(false);
    }
  }

  async function ask(text: string) {
    const q = text.trim();
    if (!q) return;
    setBusy(true);
    setError('');
    navigate('/sources/ask');
    try {
      const res = await dataApi.query(sourceId, q, useLlm);
      setAnswer(res);
    } catch (err) {
      setError(errorText(err, 'The question could not be answered through the mapping.'));
    } finally {
      setBusy(false);
    }
  }

  function onAsk(e: FormEvent) {
    e.preventDefault();
    void ask(query);
  }

  function setKindAndDefaults(next: SourceKind) {
    setKind(next);
    if (next === 'mongodb') {
      setUri('mongodb://localhost:27017');
      setDatabase('mydb');
    }
    if (next === 'postgresql') {
      setUri('postgresql://user:pass@localhost:5432/mydb');
      setDatabase('mydb');
    }
  }

  async function generateFromOntology(openAsSource = false) {
    setBusy(true);
    setError('');
    try {
      const payload = ontologyPayload();
      const sid = payload.domainId
        ? `gen-${payload.domainId}${payload.industry ? `-${payload.industry}` : ''}`
        : selectedSession
          ? `gen-${selectedSession.id}`
          : 'gen-session';
      if (!payload.domainId && !payload.turtle) {
        setError('Choose a catalog domain, one of your ontologies, or paste Turtle.');
        return;
      }
      const ddlPreview = await dataApi.generateDdl(payload);
      const rawDdl = ddlPreview.ddl || '';
      const withHeader = rawDdl.startsWith('-- Connection:') ? rawDdl : `${PG_DDL_HEADER}\n${rawDdl}`;
      setGenDdl(withHeader);
      setGenHeader(PG_DDL_HEADER);
      setGenModel(ddlPreview.model || null);
      if (openAsSource) {
        const res = await dataApi.materialize({
          sourceId: sid,
          ...payload,
          autoMap: true,
          preferDomain: payload.domainId || undefined,
        });
        if (!res.ok) {
          setError('Could not materialize schema.');
          return;
        }
        setSourceId(res.sourceId || sid);
        setSourceKind('ddl');
        setSchemaOnly(true);
        const matDdl = res.ddl || '';
        setGenDdl(matDdl.startsWith('-- Connection:') ? matDdl : `${PG_DDL_HEADER}\n${matDdl}`);
        const mapping = res.mapping || {};
        setMapped((mapping.mapped as typeof mapped) || []);
        setHomonyms(mapping.homonyms || []);
        setReadiness(mapping.readiness || null);
        navigate('/sources/map');
      }
    } catch (err) {
      setError(errorText(err, 'Generation failed. Check domain selection or Turtle syntax.'));
    } finally {
      setBusy(false);
    }
  }

  function downloadText(filename: string, text: string) {
    const blob = new Blob([text], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  function openCrudAgent() {
    const payload = ontologyPayload();
    if (payload.domainId) {
      const q = new URLSearchParams({ domain: payload.domainId });
      if (payload.industry) q.set('industry', payload.industry);
      navigate(`/sources/crud?${q.toString()}`);
      return;
    }
    if (genSelection.kind === 'session' && genSelection.id) {
      sessionStorage.setItem('ecosystem.crud.sessionId', genSelection.id);
      if (payload.turtle) sessionStorage.setItem('ecosystem.crud.turtle', payload.turtle);
      navigate('/sources/crud');
      return;
    }
    if (payload.turtle) {
      sessionStorage.setItem('ecosystem.crud.turtle', payload.turtle);
    }
    navigate('/sources/crud');
  }

  const generateStep = step === 0;
  const connectStep = step === 1;
  const understandStep = step === 2;
  const mapStep = step === 3;
  const askStep = step === 4;

  return (
    <div className={generateStep ? 'page page-stretch' : 'page'}>
      {error && <p className="error">{error}</p>}
      {step > 1 && !sourceId ? (
        <EmptyState
          title="Connect a source first"
          body="Open Data sources in the left navigation, then attach MongoDB, PostgreSQL, DDL, or sample data."
        />
      ) : null}

      {generateStep && (
        <Card className="card-fill">
          <h3>Generate schema from ontology</h3>
          <p className="muted">
            Compile catalog OWL + SHACL, or one of your uploaded ontologies, into PostgreSQL DDL. On the public site this
            produces downloadable artefacts only. SHACL for an upload must be in the same Turtle document. Uploads are
            not written into the catalog. For a runnable Python agent, use{' '}
            <button type="button" className="linkish" onClick={() => openCrudAgent()}>
              CRUD agent
            </button>
            .
          </p>
          <div className="form-group">
            <label>Catalog domain</label>
            <SearchableSelect
              className="select-catalog-domain"
              value={genSelectionValue(genSelection)}
              allLabel={sessionLibrary.items.length ? 'Paste Turtle' : 'Session Turtle only'}
              placeholder="Search catalog or your ontologies…"
              ariaLabel="Catalog domain"
              options={catalogDomainOptions}
              onChange={(id) => {
                const next = parseGenSelection(id);
                setGenSelection(next);
                if (next.kind === 'session') {
                  const item = sessionLibrary.items.find((row) => row.id === next.id);
                  if (item?.turtle) setGenTurtle(item.turtle);
                }
                if (next.kind !== 'catalog') setGenIndustry('');
              }}
            />
          </div>
          {genSelection.kind === 'catalog' && (
            <div className="form-group">
              <label>Industry overlay (optional)</label>
              <select value={genIndustry} onChange={(e) => setGenIndustry(e.target.value)}>
                <option value="">Base domain only</option>
                {industries.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.label}
                  </option>
                ))}
              </select>
            </div>
          )}
          {genSelection.kind === 'paste' && (
            <div className="form-group">
              <label>Session Turtle</label>
              <textarea
                value={genTurtle}
                onChange={(e) => setGenTurtle(e.target.value)}
                rows={8}
                placeholder="@prefix : <https://example.com/ontology/mine#> ."
              />
            </div>
          )}
          {genSelection.kind === 'session' && selectedSession && (
            <p className="muted">Using uploaded ontology “{selectedSession.name}” ({selectedSession.classes.length} classes).</p>
          )}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Button variant="primary" disabled={busy} onClick={() => void generateFromOntology(false)}>
              {busy ? <Loader2 className="spin" size={16} /> : null} Preview DDL
            </Button>
            <Button disabled={busy} onClick={() => void generateFromOntology(true)}>
              Open as data source
            </Button>
            {genDdl && (
              <Button onClick={() => downloadText(`${genDomain || selectedSession?.name || 'session'}.sql`, genDdl)}>
                <Download size={14} /> Download SQL
              </Button>
            )}
            <Button disabled={busy} onClick={() => openCrudAgent()}>
              Open CRUD agent
            </Button>
          </div>
          {genHeader && (
            <details open style={{ marginTop: 16 }}>
              <summary className="muted">Connection and create commands</summary>
              <pre className="pre">{genHeader}</pre>
            </details>
          )}
          {genModel?.tables && (
            <details open style={{ marginTop: 16 }}>
              <summary className="muted">{genModel.tableCount ?? genModel.tables.length} tables</summary>
              <table className="table">
                <thead>
                  <tr>
                    <th>Table</th>
                    <th>Class</th>
                    <th>Columns</th>
                  </tr>
                </thead>
                <tbody>
                  {genModel.tables.map((t) => (
                    <tr key={t.table}>
                      <td>{t.table}</td>
                      <td>{t.entity}</td>
                      <td>{(t.columns || []).map((c) => c.name).join(', ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          )}
          {genDdl && (
            <details style={{ marginTop: 12 }}>
              <summary className="muted">PostgreSQL DDL</summary>
              <pre className="pre">{genDdl}</pre>
            </details>
          )}
        </Card>
      )}

      {connectStep && (
        <Card>
          <h3>Where is the data?</h3>
          <p className="muted">Connect MongoDB or PostgreSQL, or upload CREATE TABLE statements. Sample data works without a database.</p>
          <div className="chip-row" style={{ marginBottom: 16 }}>
            <button className={`chip${kind === 'mongodb' ? ' active' : ''}`} type="button" onClick={() => setKindAndDefaults('mongodb')}>
              MongoDB
            </button>
            <button className={`chip${kind === 'postgresql' ? ' active' : ''}`} type="button" onClick={() => setKindAndDefaults('postgresql')}>
              PostgreSQL
            </button>
            <button className={`chip${kind === 'ddl' ? ' active' : ''}`} type="button" onClick={() => setKind('ddl')}>
              DDL
            </button>
          </div>
          {kind !== 'ddl' ? (
            <>
              <div className="form-group">
                <label>Connection</label>
                <input value={uri} onChange={(e) => setUri(e.target.value)} />
              </div>
              <div className="form-group">
                <label>Database</label>
                <input value={database} onChange={(e) => setDatabase(e.target.value)} />
              </div>
            </>
          ) : (
            <>
              <div className="form-group">
                <label>Source name</label>
                <input value={ddlName} onChange={(e) => setDdlName(e.target.value)} />
              </div>
              <div className="form-group">
                <label>CREATE TABLE</label>
                <textarea value={ddl} onChange={(e) => setDdl(e.target.value)} rows={10} />
              </div>
            </>
          )}
          <div style={{ display: 'flex', gap: 8 }}>
            <Button variant="primary" disabled={busy} onClick={() => void connect(false)}>
              {busy ? <Loader2 className="spin" size={16} /> : null} Connect
            </Button>
            <Button onClick={() => void connect(true)}>Use sample data</Button>
          </div>
        </Card>
      )}

      {understandStep && sourceId && (
        <Card>
          <h3>Here is what we found</h3>
          <p className="muted">Business collections only. Infrastructure tables are hidden.</p>
          <table className="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Rows</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {collections.map((c) => (
                <tr key={c.name}>
                  <td>{c.entity || c.name}</td>
                  <td>{c.count ?? '—'}</td>
                  <td>
                    {!schemaOnly && (
                      <Button
                        onClick={() =>
                          void dataApi.sample(sourceId, c.name).then((s) =>
                            setPreview({ collection: c.name, documents: s.documents || [] }),
                          )
                        }
                      >
                        Preview rows
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {preview && (
            <details open>
              <summary className="muted">Preview: {preview.collection}</summary>
              <pre className="pre">{JSON.stringify(preview.documents, null, 2)}</pre>
            </details>
          )}
          <div className="form-group" style={{ marginTop: 16 }}>
            <label>Prefer catalog domain (optional)</label>
            <select value={preferDomain} onChange={(e) => setPreferDomain(e.target.value)}>
              <option value="">Graph-first (no preference)</option>
              {domains.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name || d.id}
                </option>
              ))}
            </select>
          </div>
          <Button variant="primary" disabled={busy} onClick={() => void mapNow()}>
            Match to catalog
          </Button>
        </Card>
      )}

      {mapStep && sourceId && (
        <div className="workspace" style={{ minHeight: 480 }}>
          <div className="workspace-left">
            <h3>Matched to the catalog</h3>
            {coverage != null && (
              <div className="form-group">
                <label>Coverage {coverage}%</label>
                <div className="coverage">
                  <span style={{ width: `${coverage}%` }} />
                </div>
              </div>
            )}
            {readiness && (
              <Card>
                <h3>{readiness.readyForQuery ? 'Mapping ready' : 'Mapping review required'}</h3>
                <p className="muted">
                  {readiness.catalogAligned} catalog aligned · {readiness.ambiguous} ambiguous · {readiness.unresolved} unresolved
                </p>
              </Card>
            )}
            {mapped.map((m) => (
              <Card key={m.entity}>
                <h3>{m.prefLabel || m.entity}</h3>
                <p>{m.catalogDomain || m.collection} · catalog aligned</p>
              </Card>
            ))}
            {homonyms.map((homonym) => (
              <Card key={homonym.entity}>
                <h3>Choose the meaning of {homonym.entity}</h3>
                <p className="muted">The source name matches more than one catalog concept. It will not be selected automatically.</p>
                <select
                  aria-label={`Catalog concept for ${homonym.entity}`}
                  value={mappingSelections[homonym.entity] || ''}
                  onChange={(event) =>
                    setMappingSelections((current) => ({ ...current, [homonym.entity]: event.target.value }))
                  }
                >
                  <option value="">Choose a catalog concept…</option>
                  {homonymOptions(homonym).map((option) => (
                    <option key={option.iri} value={option.iri}>
                      {option.prefLabel || option.iri.split('#').at(-1)}{option.domainId ? ` — ${option.domainId}` : ''}
                    </option>
                  ))}
                </select>
              </Card>
            ))}
            {unmapped
              .filter((item) => item.reason !== 'ambiguous_catalog_class' && item.reason !== 'invalid_catalog_selection')
              .map((item) => (
                <Card key={`${item.entity}-${item.reason || 'unmatched'}`}>
                  <h3>Unmatched: {item.entity}</h3>
                  <p className="muted">{item.reason || 'No catalog class could be verified.'}</p>
                </Card>
              ))}
            {homonyms.length > 0 && (
              <Button
                variant="primary"
                disabled={busy || homonyms.some((item) => !mappingSelections[item.entity])}
                onClick={() => void mapNow(mappingSelections)}
              >
                Apply catalog choices
              </Button>
            )}
            {unmapped.some((item) => item.reason !== 'ambiguous_catalog_class') && (
              <Button onClick={() => void dataApi.heal(sourceId).then(() => mapNow())}>Retry unmatched</Button>
            )}
            <Button variant="primary" disabled={!readiness?.readyForQuery} onClick={() => navigate('/sources/ask')}>
              {!readiness?.readyForQuery ? 'Resolve mapping before query' : schemaOnly ? 'Review mapping' : 'Ask a question'}
            </Button>
          </div>
          <div className="workspace-right">
            <GraphCanvas payload={joinGraph} />
          </div>
        </div>
      )}

      {askStep && sourceId && (
        <div style={{ maxWidth: 720, margin: '0 auto' }}>
          {schemaOnly ? (
            <Card>
              <h3>Schema only</h3>
              <p>This source has no rows. Mapping is available; counts need MongoDB, PostgreSQL, or sample data.</p>
            </Card>
          ) : (
            <>
              <form className="composer" onSubmit={onAsk}>
                <textarea value={query} onChange={(e) => setQuery(e.target.value)} placeholder="How many customers do I have?" rows={2} />
                <button className="send-btn" type="submit" disabled={busy}>
                  {busy ? <Loader2 className="spin" size={16} /> : <ArrowUp size={16} />}
                </button>
              </form>
              <div className="chip-row">
                {DATA_EXAMPLES.map((q) => (
                  <button key={q} className="chip" type="button" onClick={() => { setQuery(q); void ask(q); }}>
                    {q}
                  </button>
                ))}
              </div>
              {answer && (
                <Card>
                  <h3>{answer.ok === false ? 'Could not count that' : `${answer.result ?? 0}`}</h3>
                  <p>
                    {answer.ok === false
                      ? queryErrorMessage(answer)
                      : `We counted ${answer.plan?.targetClass || 'records'} using only mapped fields.`}
                  </p>
                  <details>
                    <summary className="muted">How we counted</summary>
                    <pre className="pre">{JSON.stringify(answer.plan || answer, null, 2)}</pre>
                    {answer.plan?.joins?.length ? (
                      <div style={{ height: 320, marginTop: 12 }}>
                        <GraphCanvas
                          payload={(() => {
                            const nodeMap = new Map<string, { iri: string; prefLabel: string }>();
                            const target = answer.plan!.targetClass || 'Result';
                            nodeMap.set(target, { iri: target, prefLabel: target });
                            for (const j of answer.plan!.joins!) {
                              if (!nodeMap.has(j.from)) nodeMap.set(j.from, { iri: j.from, prefLabel: j.from });
                              if (!nodeMap.has(j.to)) nodeMap.set(j.to, { iri: j.to, prefLabel: j.to });
                            }
                            return {
                              nodes: [...nodeMap.values()],
                              edges: answer.plan!.joins!.map((j) => ({ from: j.from, to: j.to, rel: 'mapping' })),
                            };
                          })()}
                        />
                      </div>
                    ) : null}
                  </details>
                </Card>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
