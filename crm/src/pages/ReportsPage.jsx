import React, { useEffect, useState, useCallback } from 'react';
import { FileSpreadsheet, FileText } from 'lucide-react';
import { apiRequest } from '../api';

const REPORT_TYPES = [
  ['clients', 'Client Reports'],
  ['sips', 'SIP Reports'],
  ['followups', 'Follow-up Reports'],
  ['employee-performance', 'Employee Performance Reports'],
  ['leads', 'Lead Conversion Reports'],
  ['monthly-business', 'Monthly Business Reports']
];

export function ReportsPage({ user }) {
  const today = new Date().toISOString().slice(0, 10);
  const monthStart = `${today.slice(0, 7)}-01`;
  const [type, setType] = useState('clients');
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(today);
  const [employeeId, setEmployeeId] = useState('');
  const [employees, setEmployees] = useState([]);
  const [report, setReport] = useState(null);

  const load = useCallback(async () => {
    const qs = new URLSearchParams({ from, to });
    if (employeeId) qs.set('employeeId', employeeId);
    const [rRes, eRes] = await Promise.all([
      apiRequest(`/reports/${type}?${qs.toString()}`),
      apiRequest('/employees')
    ]);
    setReport(rRes);
    setEmployees(eRes.employees || []);
  }, [type, from, to, employeeId]);

  useEffect(() => {
    load();
  }, [load]);

  const exportUrl = (format) => {
    const qs = new URLSearchParams({ format, from, to });
    if (employeeId) qs.set('employeeId', employeeId);
    return `/api/reports/${type}?${qs.toString()}`;
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Reports &amp; Authorized Exports</h2>
            <p style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>Live database reports exportable to Excel (.xlsx) and PDF (.pdf) with audit trail</p>
          </div>
          <div className="filter-bar">
            <a className="btn btn-primary" href="/api/reports/kp-crm-workbook"><FileSpreadsheet size={15} /> KP CRM 5-Tab (.xlsx)</a>
            <a className="btn" href={exportUrl('xlsx')}><FileSpreadsheet size={15} /> Export Excel</a>
            <a className="btn" href={exportUrl('pdf')}><FileText size={15} /> Export PDF</a>
          </div>
        </div>

        <div className="pill-bar" style={{ marginBottom: 14 }}>
          {REPORT_TYPES.map(([k, label]) => (
            <button key={k} className={`pill ${type === k ? 'active' : ''}`} onClick={() => setType(k)}>
              {label}
            </button>
          ))}
        </div>

        <div className="filter-bar" style={{ marginBottom: 16 }}>
          <label className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            From <input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            To <input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
          {user.role === 'admin' && (
            <select className="select" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
              <option value="">All Employees</option>
              {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}
            </select>
          )}
        </div>

        {report && (
          <div>
            <h3 style={{ fontSize: 15, marginBottom: 10 }}>{report.title} ({report.rows.length} rows)</h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>{report.columns.map((c) => <th key={c.key}>{c.header}</th>)}</tr>
                </thead>
                <tbody>
                  {report.rows.length === 0 ? (
                    <tr><td colSpan={report.columns.length}>No records in this report window.</td></tr>
                  ) : report.rows.map((row, i) => (
                    <tr key={i}>
                      {report.columns.map((c) => (
                        <td key={c.key}>{row[c.key] === null || row[c.key] === undefined ? '—' : String(row[c.key])}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
