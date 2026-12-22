import React, { useEffect, useState } from 'react';
import { api } from '../services/api.service';
import {
  AssignmentStrategy,
  Property,
  RoutingDryRunResult,
  RoutingRule,
  TechnicianTeam,
  TicketPriority,
} from '../types';

interface RoutingAdminPanelProps {
  properties: Property[];
  onError: (msg: string) => void;
}

const DEFAULT_CONDITIONS = JSON.stringify(
  {
    match: 'ALL',
    clauses: [
      { field: 'category', operator: 'EQUALS', value: 'Plumbing' },
      { field: 'propertyCode', operator: 'EQUALS', value: 'GF-CORP' },
    ],
  },
  null,
  2
);

const DEFAULT_ACTIONS = JSON.stringify(
  {
    assignTeamSlug: 'plumbing-response',
    assignmentStrategy: 'ROUND_ROBIN',
    setPriority: 'HIGH',
    autoAssign: false,
    stopProcessing: true,
  },
  null,
  2
);

export const RoutingAdminPanel: React.FC<RoutingAdminPanelProps> = ({ properties, onError }) => {
  const [rules, setRules] = useState<RoutingRule[]>([]);
  const [teams, setTeams] = useState<TechnicianTeam[]>([]);
  const [loading, setLoading] = useState<boolean>(false);

  // Create rule state
  const [ruleName, setRuleName] = useState<string>('');
  const [rulePriority, setRulePriority] = useState<number>(10);
  const [conditionsText, setConditionsText] = useState<string>(DEFAULT_CONDITIONS);
  const [actionsText, setActionsText] = useState<string>(DEFAULT_ACTIONS);

  // Dry-run tester state
  const [samplePropertyId, setSamplePropertyId] = useState<string>(properties[0]?.id ?? '');
  const [sampleCategory, setSampleCategory] = useState<string>('Plumbing');
  const [samplePriority, setSamplePriority] = useState<TicketPriority>('MEDIUM');
  const [sampleTitle, setSampleTitle] = useState<string>('Pipe leakage on floor 2');
  const [sampleDescription, setSampleDescription] = useState<string>('Steady drip under basin.');
  const [dryRunResult, setDryRunResult] = useState<RoutingDryRunResult | null>(null);

  // Create team state
  const [teamName, setTeamName] = useState<string>('');
  const [teamSlug, setTeamSlug] = useState<string>('');
  const [teamStrategy, setTeamStrategy] = useState<AssignmentStrategy>('ROUND_ROBIN');

  const loadAll = async () => {
    setLoading(true);
    try {
      const [r, t] = await Promise.all([api.getRoutingRules(), api.getTeams().catch(() => [])]);
      setRules(r);
      setTeams(t);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to load routing rules');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  useEffect(() => {
    if (!samplePropertyId && properties.length > 0) {
      setSamplePropertyId(properties[0].id);
    }
  }, [properties, samplePropertyId]);

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const conditionsJson = JSON.parse(conditionsText);
      const actionsJson = JSON.parse(actionsText);
      await api.createRoutingRule({
        name: ruleName.trim(),
        priority: Number(rulePriority),
        isActive: true,
        conditionsJson,
        actionsJson,
      });
      setRuleName('');
      await loadAll();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Invalid routing rule JSON or request failed');
    }
  };

  const handleToggleRule = async (rule: RoutingRule) => {
    try {
      await api.updateRoutingRule(rule.id, { isActive: !rule.isActive });
      await loadAll();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to toggle rule');
    }
  };

  const handleDeleteRule = async (ruleId: string) => {
    try {
      await api.deleteRoutingRule(ruleId);
      await loadAll();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to delete rule');
    }
  };

  const handleDryRun = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const result = await api.dryRunRoutingRules({
        propertyId: samplePropertyId || undefined,
        category: sampleCategory,
        priority: samplePriority,
        title: sampleTitle,
        description: sampleDescription,
      });
      setDryRunResult(result);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Dry-run evaluation failed');
    }
  };

  const handleCreateTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createTeam({
        name: teamName.trim(),
        slug: teamSlug.trim().toLowerCase(),
        assignmentStrategy: teamStrategy,
      });
      setTeamName('');
      setTeamSlug('');
      await loadAll();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to create team');
    }
  };

  const cardStyle: React.CSSProperties = {
    backgroundColor: '#ffffff',
    borderRadius: '10px',
    border: '1px solid #e2e8f0',
    padding: '1.25rem',
    marginBottom: '1.25rem',
  };

  const inputStyle: React.CSSProperties = {
    width: '100%',
    padding: '0.5rem 0.65rem',
    borderRadius: '6px',
    border: '1px solid #cbd5e1',
    fontSize: '0.85rem',
    boxSizing: 'border-box',
  };

  return (
    <div>
      {/* Interactive Dry-Run Rule Tester (FR-2.05) */}
      <div style={cardStyle}>
        <h3 style={{ marginTop: 0, marginBottom: '0.25rem' }}>🧪 Routing Rule Dry-Run Tester (FR-2.05)</h3>
        <p style={{ marginTop: 0, color: '#64748b', fontSize: '0.82rem' }}>
          Test a sample ticket against active ordered JSON rules without creating a ticket or mutating data.
        </p>
        <form onSubmit={handleDryRun} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem' }}>
          <div>
            <label style={{ fontSize: '0.75rem', fontWeight: 600, color: '#475569' }}>Property</label>
            <select style={inputStyle} value={samplePropertyId} onChange={(e) => setSamplePropertyId(e.target.value)}>
              {properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} — {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label style={{ fontSize: '0.75rem', fontWeight: 600, color: '#475569' }}>Category</label>
            <input style={inputStyle} value={sampleCategory} onChange={(e) => setSampleCategory(e.target.value)} required />
          </div>
          <div>
            <label style={{ fontSize: '0.75rem', fontWeight: 600, color: '#475569' }}>Priority</label>
            <select
              style={inputStyle}
              value={samplePriority}
              onChange={(e) => setSamplePriority(e.target.value as TicketPriority)}
            >
              <option value="LOW">LOW</option>
              <option value="MEDIUM">MEDIUM</option>
              <option value="HIGH">HIGH</option>
              <option value="URGENT">URGENT</option>
            </select>
          </div>
          <div>
            <label style={{ fontSize: '0.75rem', fontWeight: 600, color: '#475569' }}>Title</label>
            <input style={inputStyle} value={sampleTitle} onChange={(e) => setSampleTitle(e.target.value)} required />
          </div>
          <div style={{ gridColumn: '1 / -1' }}>
            <label style={{ fontSize: '0.75rem', fontWeight: 600, color: '#475569' }}>Description</label>
            <input style={inputStyle} value={sampleDescription} onChange={(e) => setSampleDescription(e.target.value)} />
          </div>
          <div>
            <button
              type="submit"
              style={{
                padding: '0.5rem 1rem',
                backgroundColor: '#2563eb',
                color: '#ffffff',
                border: 'none',
                borderRadius: '6px',
                fontWeight: 600,
                cursor: 'pointer',
                fontSize: '0.82rem',
              }}
            >
              Run Dry-Run Test
            </button>
          </div>
        </form>

        {dryRunResult && (
          <div style={{ marginTop: '1rem', padding: '0.9rem', backgroundColor: '#f8fafc', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.82rem' }}>
            {dryRunResult.matchedRule ? (
              <div style={{ color: '#166534', fontWeight: 600, marginBottom: '0.5rem' }}>
                ✅ Matched Rule: #{dryRunResult.matchedRule.priority} — {dryRunResult.matchedRule.name}
                {dryRunResult.simulatedActions && (
                  <div style={{ fontWeight: 400, color: '#334155', marginTop: '0.25rem' }}>
                    Team: <strong>{dryRunResult.simulatedActions.teamName ?? dryRunResult.simulatedActions.teamSlug ?? 'None'}</strong>
                    {' • '}Strategy: <strong>{dryRunResult.simulatedActions.assignmentStrategy ?? 'N/A'}</strong>
                    {' • '}Final Priority: <strong>{dryRunResult.simulatedActions.finalPriority}</strong>
                    {' • '}Auto-assign: <strong>{dryRunResult.simulatedActions.autoAssign ? 'Yes' : 'No'}</strong>
                  </div>
                )}
              </div>
            ) : (
              <div style={{ color: '#9a3412', fontWeight: 600, marginBottom: '0.5rem' }}>
                ℹ️ No active routing rule matched this sample ticket.
              </div>
            )}
            <div>
              <strong>Evaluation Trace ({dryRunResult.evaluatedRules.length} rules checked):</strong>
              <ul style={{ margin: '0.4rem 0 0 1.2rem', padding: 0 }}>
                {dryRunResult.evaluatedRules.map((trace) => (
                  <li key={trace.ruleId} style={{ marginBottom: '0.25rem' }}>
                    <span style={{ fontWeight: 600, color: trace.matched ? '#15803d' : '#64748b' }}>
                      [{trace.matched ? 'MATCH' : 'MISS'}] #{trace.priority} {trace.name}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </div>

      {/* Ordered JSON Routing Rules (FR-2.04) */}
      <div style={cardStyle}>
        <h3 style={{ marginTop: 0 }}>🔀 Ordered JSON Routing Rules ({rules.length})</h3>
        {loading && <div style={{ color: '#64748b', fontSize: '0.85rem' }}>Loading rules...</div>}
        {rules.length === 0 && !loading && (
          <div style={{ color: '#64748b', fontSize: '0.85rem', marginBottom: '1rem' }}>No routing rules configured yet.</div>
        )}
        {rules.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', marginBottom: '1.25rem' }}>
            {rules.map((rule) => (
              <div
                key={rule.id}
                style={{
                  border: '1px solid #e2e8f0',
                  borderRadius: '8px',
                  padding: '0.75rem',
                  backgroundColor: rule.isActive ? '#ffffff' : '#f8fafc',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                  <div>
                    <span style={{ fontWeight: 700, fontSize: '0.88rem' }}>#{rule.priority} — {rule.name}</span>
                    <span
                      style={{
                        marginLeft: '0.5rem',
                        fontSize: '0.7rem',
                        padding: '0.15rem 0.45rem',
                        borderRadius: '999px',
                        backgroundColor: rule.isActive ? '#dcfce7' : '#e2e8f0',
                        color: rule.isActive ? '#166534' : '#475569',
                        fontWeight: 600,
                      }}
                    >
                      {rule.isActive ? 'ACTIVE' : 'DISABLED'}
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: '0.4rem' }}>
                    <button
                      onClick={() => void handleToggleRule(rule)}
                      style={{ fontSize: '0.72rem', padding: '0.25rem 0.55rem', borderRadius: '5px', border: '1px solid #cbd5e1', cursor: 'pointer', backgroundColor: '#fff' }}
                    >
                      {rule.isActive ? 'Disable' : 'Enable'}
                    </button>
                    <button
                      onClick={() => void handleDeleteRule(rule.id)}
                      style={{ fontSize: '0.72rem', padding: '0.25rem 0.55rem', borderRadius: '5px', border: '1px solid #fecaca', cursor: 'pointer', backgroundColor: '#fef2f2', color: '#991b1b' }}
                    >
                      Delete
                    </button>
                  </div>
                </div>
                <pre style={{ margin: '0.5rem 0 0 0', fontSize: '0.72rem', backgroundColor: '#f1f5f9', padding: '0.5rem', borderRadius: '6px', overflowX: 'auto' }}>
                  {JSON.stringify({ conditions: rule.conditionsJson, actions: rule.actionsJson }, null, 2)}
                </pre>
              </div>
            ))}
          </div>
        )}

        <form onSubmit={handleCreateRule} style={{ borderTop: '1px solid #e2e8f0', paddingTop: '1rem' }}>
          <h4 style={{ margin: '0 0 0.65rem 0', fontSize: '0.9rem' }}>Add New JSON Routing Rule</h4>
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '0.75rem', marginBottom: '0.75rem' }}>
            <input
              style={inputStyle}
              placeholder="Rule name (e.g. Tower B Plumbing Urgent)"
              value={ruleName}
              onChange={(e) => setRuleName(e.target.value)}
              required
            />
            <input
              style={inputStyle}
              type="number"
              min={1}
              max={10000}
              value={rulePriority}
              onChange={(e) => setRulePriority(Number(e.target.value))}
              required
            />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '0.75rem' }}>
            <div>
              <label style={{ fontSize: '0.75rem', fontWeight: 600, color: '#475569' }}>conditionsJson</label>
              <textarea
                rows={7}
                style={{ ...inputStyle, fontFamily: 'monospace', fontSize: '0.74rem' }}
                value={conditionsText}
                onChange={(e) => setConditionsText(e.target.value)}
              />
            </div>
            <div>
              <label style={{ fontSize: '0.75rem', fontWeight: 600, color: '#475569' }}>actionsJson</label>
              <textarea
                rows={7}
                style={{ ...inputStyle, fontFamily: 'monospace', fontSize: '0.74rem' }}
                value={actionsText}
                onChange={(e) => setActionsText(e.target.value)}
              />
            </div>
          </div>
          <button
            type="submit"
            style={{
              padding: '0.45rem 0.9rem',
              backgroundColor: '#0f172a',
              color: '#ffffff',
              border: 'none',
              borderRadius: '6px',
              fontWeight: 600,
              cursor: 'pointer',
              fontSize: '0.8rem',
            }}
          >
            Save Routing Rule
          </button>
        </form>
      </div>

      {/* Technician Teams & Assignment Strategies (FR-2.06) */}
      <div style={cardStyle}>
        <h3 style={{ marginTop: 0 }}>👥 Technician Teams & Assignment Strategies ({teams.length})</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.75rem', marginBottom: '1rem' }}>
          {teams.map((team) => (
            <div key={team.id} style={{ padding: '0.75rem', borderRadius: '8px', border: '1px solid #e2e8f0', backgroundColor: '#f8fafc', fontSize: '0.8rem' }}>
              <div style={{ fontWeight: 700 }}>{team.name}</div>
              <div style={{ color: '#64748b', fontSize: '0.74rem' }}>slug: <code>{team.slug}</code></div>
              <div style={{ marginTop: '0.35rem' }}>
                Strategy: <strong>{team.assignmentStrategy}</strong>
              </div>
              <div>Members: <strong>{team.members?.length ?? 0}</strong> • Cursor: <strong>{team.roundRobinCursor}</strong></div>
            </div>
          ))}
        </div>

        <form onSubmit={handleCreateTeam} style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', borderTop: '1px solid #e2e8f0', paddingTop: '0.9rem' }}>
          <input
            style={{ ...inputStyle, flex: '1 1 160px' }}
            placeholder="Team name"
            value={teamName}
            onChange={(e) => setTeamName(e.target.value)}
            required
          />
          <input
            style={{ ...inputStyle, flex: '1 1 140px' }}
            placeholder="team-slug"
            value={teamSlug}
            onChange={(e) => setTeamSlug(e.target.value)}
            required
          />
          <select
            style={{ ...inputStyle, flex: '0 1 160px' }}
            value={teamStrategy}
            onChange={(e) => setTeamStrategy(e.target.value as AssignmentStrategy)}
          >
            <option value="ROUND_ROBIN">ROUND_ROBIN</option>
            <option value="LEAST_LOADED">LEAST_LOADED</option>
          </select>
          <button
            type="submit"
            style={{
              padding: '0.45rem 0.9rem',
              backgroundColor: '#2563eb',
              color: '#ffffff',
              border: 'none',
              borderRadius: '6px',
              fontWeight: 600,
              cursor: 'pointer',
              fontSize: '0.8rem',
            }}
          >
            Create Team
          </button>
        </form>
      </div>
    </div>
  );
};
