import { ArrowRight, Building2, Radio, Users } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../AppContext';

const FEATURED = [
  {
    id: 'crm',
    to: '/ontology/domains/crm',
    icon: Users,
    title: 'CRM domain',
    body: 'Party, account, contact, opportunity and case, with Salesforce and generic source mappings.',
  },
  {
    id: 'banking',
    to: '/ontology/industries/banking',
    icon: Building2,
    title: 'Banking overlay',
    body: 'Retail-banking terms layered on shared domains: cards, loans, treasury, KYC and regulated documents.',
  },
  {
    id: 'telco',
    to: '/ontology/industries/telco',
    icon: Radio,
    title: 'Telco overlay',
    body: 'Subscriber, SIM and number, charging, billing and MVNO wholesale terms on the telco domains.',
  },
];

const GUIDED_QUERY = 'deal';

/** Overview "Start here" panel: what the catalog is, featured entry points, and one guided example. */
export function StartHerePanel({ onTryExample }: { onTryExample: (query: string) => void }) {
  const { domains, industries } = useApp();
  const navigate = useNavigate();

  return (
    <section className="start-here" aria-labelledby="start-here-title">
      <div className="start-here-intro">
        <span className="start-here-kicker">Start here</span>
        <h2 id="start-here-title">An open catalog of business vocabulary</h2>
        <p>
          {domains.length || 'The'} domain ontologies and {industries.length || 'several'} industry overlays in OWL,
          SKOS and SHACL, with stable IRIs and source mappings. Agents use it to ground answers and
          generated schemas in one shared meaning. Apache-2.0.
        </p>
      </div>

      <div className="start-here-grid">
        {FEATURED.map(({ id, to, icon: Icon, title, body }) => (
          <button key={id} type="button" className="card interactive start-here-card" onClick={() => navigate(to)}>
            <span className="start-here-card-title">
              <Icon size={16} aria-hidden="true" />
              {title}
              <ArrowRight size={14} className="start-here-arrow" aria-hidden="true" />
            </span>
            <span className="start-here-card-body">{body}</span>
          </button>
        ))}
      </div>

      <div className="start-here-guide">
        <h3>Guided example: one meaning, many words</h3>
        <ol>
          <li>
            Search <code>{GUIDED_QUERY}</code>. The catalog resolves the synonym to the CRM class
            Opportunity through its SKOS alternative labels.
          </li>
          <li>Select the result to see its definition, relationships, mappings and validation rules.</li>
          <li>Open Hierarchy to follow subclass and alignment links across domains.</li>
        </ol>
        <div className="start-here-actions">
          <button type="button" className="btn btn-primary" onClick={() => onTryExample(GUIDED_QUERY)}>
            Try the example
          </button>
          <button type="button" className="btn" onClick={() => navigate('/ontology/hierarchy')}>
            Open Hierarchy
          </button>
        </div>
      </div>
    </section>
  );
}
