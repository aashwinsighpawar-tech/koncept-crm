import React, { useEffect, useState, useCallback } from 'react';
import { apiRequest, formatINR } from '../api';
import { DonutChart, GrowthLineChart } from '../components/Charts';

export function PortfolioPage({ onOpenClient }) {
  const [clients, setClients] = useState([]);
  const [selectedClientId, setSelectedClientId] = useState('');
  const [data, setData] = useState(null);

  const load = useCallback(async () => {
    const qs = selectedClientId ? `?clientId=${selectedClientId}` : '';
    const [port, cliRes] = await Promise.all([
      apiRequest(`/portfolio${qs}`),
      apiRequest('/clients?limit=200')
    ]);
    setData(port);
    setClients(cliRes.clients || []);
  }, [selectedClientId]);

  useEffect(() => {
    load();
  }, [load]);

  if (!data) return <div className="card">Loading portfolio data...</div>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="card" style={{ padding: '14px 18px' }}>
        <div className="filter-bar" style={{ justifyContent: 'space-between' }}>
          <div className="filter-bar">
            <strong>Portfolio Scope:</strong>
            <select className="select" value={selectedClientId} onChange={(e) => setSelectedClientId(e.target.value)}>
              <option value="">All Accessible Clients</option>
              {clients.map((c) => <option key={c.id} value={c.id}>{c.full_name} ({c.client_code})</option>)}
            </select>
          </div>
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Authorized RTA/CAS feed adapter ready</span>
        </div>
      </div>

      <div className="alert alert-info">{data.valuationNote}</div>

      <div className="kpi-grid">
        <div className="kpi-card"><span className="kpi-label">Total Invested Amount</span><span className="kpi-value">{formatINR(data.totalInvestedAmount)}</span></div>
        <div className="kpi-card"><span className="kpi-label">Current Portfolio Value</span><span className="kpi-value" style={{ color: 'var(--primary)' }}>{formatINR(data.currentPortfolioValue)}</span></div>
        <div className="kpi-card">
          <span className="kpi-label">Absolute Returns</span>
          <span className="kpi-value" style={{ color: data.absoluteReturns >= 0 ? 'var(--pos)' : 'var(--neg)' }}>
            {data.absoluteReturns !== null ? `${formatINR(data.absoluteReturns)} (${data.absoluteReturnPct}%)` : '—'}
          </span>
        </div>
        <div className="kpi-card"><span className="kpi-label">XIRR</span><span className="kpi-value">{data.xirr !== null ? `${data.xirr}%` : '—'}</span></div>
      </div>

      <div className="grid-2">
        <div className="card">
          <h3 className="card-title" style={{ marginBottom: 12 }}>Asset Allocation (Equity / Debt / Hybrid)</h3>
          <DonutChart
            centerLabel="AUM"
            segments={data.allocation ? [
              { label: 'Equity', value: data.allocation.values.Equity, color: '#087F8C' },
              { label: 'Debt', value: data.allocation.values.Debt, color: '#0E8A62' },
              { label: 'Hybrid', value: data.allocation.values.Hybrid, color: '#E59500' },
              { label: 'Other', value: data.allocation.values.Other, color: '#5A67D8' }
            ] : []}
          />
        </div>
        <div className="card">
          <h3 className="card-title" style={{ marginBottom: 12 }}>Verified Cashflow Growth</h3>
          <GrowthLineChart series={data.growthSeries} />
        </div>
      </div>

      <div className="card">
        <h3 className="card-title" style={{ marginBottom: 12 }}>Fund-wise Verified Investments ({data.folios.length})</h3>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Client</th><th>Scheme</th><th>Category</th><th>Folio</th><th>Invested</th><th>Current Value</th><th>Valuation Date</th></tr></thead>
            <tbody>
              {data.folios.length === 0 ? <tr><td colSpan={7}>No verified folios available yet.</td></tr> : data.folios.map((f) => (
                <tr key={f.id}>
                  <td>
                    <button style={{ background: 'none', border: 0, fontWeight: 700, color: 'var(--primary)' }} onClick={() => onOpenClient(f.client_id)}>
                      {f.client_name}
                    </button>
                  </td>
                  <td><strong>{f.scheme_name}</strong></td>
                  <td>{f.category}</td>
                  <td className="num">{f.folio_number}</td>
                  <td className="num">{formatINR(f.invested_amount)}</td>
                  <td className="num" style={{ fontWeight: 700 }}>{formatINR(f.current_value)}</td>
                  <td className="num">{f.valuation_date || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
