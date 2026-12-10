import React from 'react';
import { formatINR } from '../api';

const PALETTE = ['#087F8C', '#063B50', '#2FD3D9', '#0E8A62', '#E59500', '#C2413B', '#5A67D8'];

export function BarChart({ data = [], valueKey = 'count', labelKey = 'label', formatValue = (v) => v }) {
  if (!data.length) {
    return <p style={{ fontSize: 13, color: 'var(--text-muted)', padding: '18px 0' }}>No records in this view yet.</p>;
  }
  const max = Math.max(...data.map((d) => Number(d[valueKey] || 0)), 1);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {data.map((item, idx) => {
        const val = Number(item[valueKey] || 0);
        const pct = Math.max(4, Math.round((val / max) * 100));
        return (
          <div key={item[labelKey] || idx}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginBottom: 4 }}>
              <span style={{ fontWeight: 600 }}>{item[labelKey] || 'Unknown'}</span>
              <span className="num" style={{ fontWeight: 700 }}>{formatValue(val)}</span>
            </div>
            <div style={{ height: 9, borderRadius: 999, background: 'var(--surface-alt)', overflow: 'hidden', border: '1px solid var(--border)' }}>
              <div
                style={{
                  width: `${pct}%`,
                  height: '100%',
                  background: PALETTE[idx % PALETTE.length],
                  borderRadius: 999,
                  transition: 'width 0.3s ease'
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function DonutChart({ segments = [], centerLabel = 'Total' }) {
  const valid = segments.filter((s) => Number(s.value || 0) > 0);
  const total = valid.reduce((sum, s) => sum + Number(s.value || 0), 0);

  if (!valid.length || total <= 0) {
    return <p style={{ fontSize: 13, color: 'var(--text-muted)', padding: '18px 0' }}>No verified allocation data yet.</p>;
  }

  const radius = 56;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 22, flexWrap: 'wrap' }}>
      <svg width="150" height="150" viewBox="0 0 150 150" style={{ flexShrink: 0 }}>
        <g transform="rotate(-90 75 75)">
          {valid.map((seg, i) => {
            const frac = Number(seg.value) / total;
            const dash = frac * circumference;
            const currentOffset = offset;
            offset += dash;
            return (
              <circle
                key={seg.label}
                cx="75"
                cy="75"
                r={radius}
                fill="none"
                stroke={seg.color || PALETTE[i % PALETTE.length]}
                strokeWidth="22"
                strokeDasharray={`${dash} ${circumference - dash}`}
                strokeDashoffset={-currentOffset}
              />
            );
          })}
        </g>
        <text x="75" y="70" textAnchor="middle" fill="var(--text-muted)" fontSize="10.5" fontWeight="600">
          {centerLabel}
        </text>
        <text x="75" y="88" textAnchor="middle" fill="var(--text)" fontSize="13" fontWeight="700">
          {formatINR(total)}
        </text>
      </svg>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, flex: 1, minWidth: 160 }}>
        {valid.map((seg, i) => {
          const pct = ((Number(seg.value) / total) * 100).toFixed(1);
          return (
            <div key={seg.label} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12.5 }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <span style={{ width: 10, height: 10, borderRadius: 3, background: seg.color || PALETTE[i % PALETTE.length] }} />
                <strong>{seg.label}</strong>
              </span>
              <span className="num">
                {pct}% ({formatINR(seg.value)})
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function GrowthLineChart({ series = [] }) {
  if (!series.length) {
    return <p style={{ fontSize: 13, color: 'var(--text-muted)', padding: '18px 0' }}>No transaction history available to plot growth yet.</p>;
  }
  const w = 520;
  const h = 190;
  const padX = 44;
  const padY = 24;
  const maxVal = Math.max(...series.map((s) => s.netInvested), 1);

  const coords = series.map((pt, i) => {
    const x = series.length === 1 ? w / 2 : padX + (i / (series.length - 1)) * (w - padX * 2);
    const y = h - padY - (pt.netInvested / maxVal) * (h - padY * 2);
    return { x, y, ...pt };
  });

  const pathD = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x} ${c.y}`).join(' ');
  const areaD = `${pathD} L ${coords[coords.length - 1].x} ${h - padY} L ${coords[0].x} ${h - padY} Z`;

  return (
    <div style={{ width: '100%', overflowX: 'auto' }}>
      <svg viewBox={`0 0 ${w} ${h}`} style={{ width: '100%', minWidth: 320, maxHeight: 210 }}>
        <defs>
          <linearGradient id="kpAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#087F8C" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#087F8C" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <line x1={padX} y1={h - padY} x2={w - padX} y2={h - padY} stroke="var(--border)" />
        <path d={areaD} fill="url(#kpAreaGrad)" />
        <path d={pathD} fill="none" stroke="var(--primary)" strokeWidth="2.8" strokeLinecap="round" />
        {coords.map((c) => (
          <g key={c.month}>
            <circle cx={c.x} cy={c.y} r="4.2" fill="var(--surface)" stroke="var(--primary)" strokeWidth="2.5" />
            <text x={c.x} y={h - 6} textAnchor="middle" fontSize="10" fill="var(--text-muted)">
              {c.month}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}
