import React, { useEffect, useState } from 'react';
import { Bot, Send, ShieldAlert } from 'lucide-react';
import { apiRequest } from '../api';

export function AiAssistantPage() {
  const [caps, setCaps] = useState(null);
  const [query, setQuery] = useState('');
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    apiRequest('/ai/capabilities').then(setCaps).catch(() => {});
  }, []);

  async function ask(text) {
    const q = (text ?? query).trim();
    if (!q) return;
    setLoading(true);
    setQuery('');
    try {
      const res = await apiRequest('/ai/query', { method: 'POST', body: { query: q } });
      setHistory((prev) => [{ q, res }, ...prev]);
    } catch (err) {
      setHistory((prev) => [{ q, err: err.message }, ...prev]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title"><Bot size={18} /> AI Operations Assistant (Live Database Connected)</h2>
            <p style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
              {caps ? `${caps.architecture} · Engine: ${caps.llmProviderStatus}` : 'Loading AI capabilities...'}
            </p>
          </div>
        </div>

        <div className="alert alert-warn" style={{ marginBottom: 14 }}>
          <ShieldAlert size={16} />
          <span>{caps?.consequentialActionsPolicy || 'Consequential actions require explicit Admin authorization.'}</span>
        </div>

        <div className="pill-bar" style={{ marginBottom: 14 }}>
          {(caps?.supportedSampleQueries || []).map((sample) => (
            <button key={sample} className="pill" onClick={() => ask(sample)}>
              {sample}
            </button>
          ))}
        </div>

        <form onSubmit={(e) => { e.preventDefault(); ask(); }} style={{ display: 'flex', gap: 10 }}>
          <input
            className="input"
            style={{ flex: 1 }}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ask a live CRM question, e.g. How many SIPs are ending this month?"
          />
          <button className="btn btn-primary" type="submit" disabled={loading}>
            <Send size={14} /> {loading ? 'Querying...' : 'Ask CRM'}
          </button>
        </form>
      </div>

      {history.map((item, idx) => (
        <div className="card" key={idx}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginBottom: 6 }}>Query: <strong>{item.q}</strong></div>
          {item.err ? (
            <div className="alert alert-neg">{item.err}</div>
          ) : (
            <>
              <p style={{ fontSize: 14.5, fontWeight: 600, marginBottom: 10 }}>{item.res.answer}</p>
              {item.res.data?.rows && item.res.data.rows.length > 0 && (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>{Object.keys(item.res.data.rows[0]).map((k) => <th key={k}>{k}</th>)}</tr>
                    </thead>
                    <tbody>
                      {item.res.data.rows.map((r, rIdx) => (
                        <tr key={rIdx}>
                          {Object.values(r).map((v, cIdx) => <td key={cIdx}>{v === null ? '—' : String(v)}</td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      ))}
    </div>
  );
}
