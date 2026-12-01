import React from 'react';
import { fmtDate, php } from '@/lib/plan';

/** Donut chart of spending by category. Pure SVG, no libraries. */
export function Donut({ parts, total, label }: { parts: { key: string; label: string; emoji: string; value: number; color: string }[]; total: number; label: string }) {
  const R = 52, C = 2 * Math.PI * R;
  let offset = 0;
  return (
    <div className="donut">
      <svg viewBox="0 0 140 140" role="img" aria-label={`${label}: ${php(total)} in total`}>
        <circle cx="70" cy="70" r={R} fill="none" stroke="var(--chip)" strokeWidth="18" />
        {total > 0 && parts.filter((p) => p.value > 0).map((p) => {
          const len = (p.value / total) * C;
          const el = (
            <circle key={p.key} cx="70" cy="70" r={R} fill="none" stroke={p.color} strokeWidth="18"
              strokeDasharray={`${Math.max(0, len - 2)} ${C - Math.max(0, len - 2)}`} strokeDashoffset={-offset}
              transform="rotate(-90 70 70)" strokeLinecap="butt" />
          );
          offset += len;
          return el;
        })}
        <text x="70" y="66" textAnchor="middle" fontSize="9" fill="var(--soft)" fontWeight="600">{label}</text>
        <text x="70" y="84" textAnchor="middle" fontSize="15" fill="var(--ink)" fontWeight="700">{php(total).replace('.00', '')}</text>
      </svg>
      <ul className="legend">
        {parts.map((p) => (
          <li key={p.key}><i style={{ background: p.color }} /><span>{p.emoji} {p.label}</span><b>{php(p.value)}</b>
            <small>{total > 0 ? `${Math.round((p.value / total) * 100)}%` : '0%'}</small></li>
        ))}
      </ul>
    </div>
  );
}

/** Line chart of the cash left after each cutoff. Dips below zero are drawn in red. */
export function CashLine({ points, nowIdx }: { points: { date: string; value: number }[]; nowIdx: number }) {
  if (points.length < 2) return <p className="soft tiny">Add your paydays and dates in Settings to see your cash outlook.</p>;
  const W = 600, H = 220, L = 14, Rr = 14, T = 18, B = 34;
  const vals = points.map((p) => p.value);
  const max = Math.max(0, ...vals), min = Math.min(0, ...vals);
  const span = max - min || 1;
  const x = (i: number) => L + (i / (points.length - 1)) * (W - L - Rr);
  const y = (v: number) => T + (1 - (v - min) / span) * (H - T - B);
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
  const area = `${path} L${x(points.length - 1).toFixed(1)},${y(0).toFixed(1)} L${x(0).toFixed(1)},${y(0).toFixed(1)} Z`;
  const lowI = vals.indexOf(Math.min(...vals));
  const step = Math.max(1, Math.ceil(points.length / 6));
  return (
    <div className="cashline">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Cash left after each cutoff. Lowest is ${php(vals[lowI])} on ${fmtDate(points[lowI].date)}.`}>
        <defs>
          <linearGradient id="cl-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#f27a9d" stopOpacity=".28" /><stop offset="100%" stopColor="#f7d070" stopOpacity=".02" /></linearGradient>
        </defs>
        <line x1={L} x2={W - Rr} y1={y(0)} y2={y(0)} stroke="var(--fline)" strokeDasharray="4 4" />
        <path d={area} fill="url(#cl-fill)" />
        <path d={path} fill="none" stroke="#f27a9d" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        {points.map((p, i) => (
          <circle key={p.date} cx={x(i)} cy={y(p.value)} r={i === nowIdx ? 6 : 3.5}
            fill={p.value < 0 ? 'var(--neg)' : i === nowIdx ? '#f27a9d' : 'var(--card)'} stroke={p.value < 0 ? 'var(--neg)' : '#f27a9d'} strokeWidth="2" />
        ))}
        {points.map((p, i) => (i % step === 0 || i === points.length - 1) && (
          <text key={`t${p.date}`} x={x(i)} y={H - 12} textAnchor={i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'} fontSize="11" fill="var(--soft)">{fmtDate(p.date)}</text>
        ))}
        <text x={x(lowI)} y={Math.max(12, y(vals[lowI]) - 10)} textAnchor={lowI === 0 ? 'start' : lowI === points.length - 1 ? 'end' : 'middle'} fontSize="11" fontWeight="700" fill={vals[lowI] < 0 ? 'var(--neg)' : 'var(--ink)'}>{php(vals[lowI]).replace('.00', '')}</text>
      </svg>
      <p className="tiny soft" style={{ margin: '4px 0 0' }}>Cash left after each cutoff. The big dot is the current one, and the number marks the lowest point.</p>
    </div>
  );
}
