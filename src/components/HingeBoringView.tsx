import React from 'react';
import type { HingeSpecEntry } from '../types';
import { BORING_DATUM, BORING_CHECK } from '../engine/hingeBoring';

function DoorDiagram({ entry }: { entry: HingeSpecEntry }) {
  const b = entry.boring;
  if (!b || b.status === 'manual' || !b.holes.length) return null;
  const scale = Math.min(150 / b.finishedWidthMm, 185 / b.finishedHeightMm);
  const w = b.finishedWidthMm * scale;
  const h = b.finishedHeightMm * scale;
  const x0 = (230 - w) / 2;
  const y0 = 34 + (185 - h) / 2;
  const right = b.frontHingeSide === 'left';
  return (
    <svg viewBox="0 0 230 250" role="img" aria-label="Rear face of door, numbered hinge cup centres"
      className="w-full max-w-[245px] mx-auto text-slate-600 dark:text-slate-300">
      <text x="115" y="14" textAnchor="middle" fontSize="10" fill="currentColor">REAR / INSIDE FACE</text>
      <text x="115" y="26" textAnchor="middle" fontSize="9" fill="currentColor">TOP</text>
      <rect x={x0} y={y0} width={w} height={h} fill="#e2e8f0" stroke="#64748b" />
      <line x1={right ? x0+w : x0} y1={y0} x2={right ? x0+w : x0} y2={y0+h}
        stroke="#F36C0B" strokeWidth="2.5" />
      {b.holes.map(hole => {
        const x = x0 + hole.xFromBackLeftMm * scale;
        const y = y0 + h - hole.yFromBottomMm * scale;
        const r = entry.cupDiameterMm * scale / 2;
        return <g key={hole.number}>
          <circle cx={x} cy={y} r={r} fill="#fff" stroke="#082D5B" strokeWidth="1.1" />
          <path d={`M ${x-2} ${y} h 4 M ${x} ${y-2} v 4`} stroke="#082D5B" strokeWidth=".7" />
          <line x1={x} y1={y} x2={right ? x0+w+13 : x0-13} y2={y} stroke="#94a3b8" />
          <text x={right ? x0+w+15 : x0-15} y={y+3} textAnchor={right ? 'start' : 'end'}
            fontSize="9" fontWeight="bold" fill="currentColor">{hole.number}</text>
        </g>;
      })}
      <circle cx={x0} cy={y0+h} r="2.5" fill="#F36C0B" />
      <text x="115" y="236" textAnchor="middle" fontSize="9" fill="currentColor">BOTTOM · origin at rear-left</text>
      <text x="115" y="248" textAnchor="middle" fontSize="9" fill="currentColor">Diagram for orientation only</text>
    </svg>
  );
}

export function HingeBoringView({ schedule }: { schedule: HingeSpecEntry[] }) {
  const holes = schedule.reduce((sum, h) => sum + (h.boring?.holes.length ?? 0), 0);
  const checks = schedule.filter(h => h.boring?.status !== 'ready').length;
  return (
    <section className="space-y-4">
      <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-zinc-900 p-4 space-y-2">
        <h2 className="text-base font-bold">Door hinge boring schedule</h2>
        <p className="text-sm font-semibold">{schedule.length} doors · {holes} calculated cup centres · {checks} require review / manual template</p>
        <p className="text-xs text-slate-500 dark:text-slate-300">{BORING_DATUM}</p>
        <p className="text-xs text-slate-500 dark:text-slate-300">{BORING_CHECK}</p>
      </div>
      {!schedule.length && <p className="text-sm text-slate-500">No hinged board doors in this selection.</p>}
      {schedule.map((h, index) => {
        const b = h.boring;
        const ready = b?.status === 'ready';
        return (
          <article key={b?.partId ?? index} className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-zinc-900 overflow-hidden">
            <header className="p-4 border-b border-slate-200 dark:border-slate-700 space-y-1">
              <div className="flex flex-wrap justify-between gap-2 items-start">
                <h3 className="font-semibold text-sm">{h.cabinetName} · {h.doorLabel}</h3>
                <span className={`rounded-md px-2 py-1 text-xs font-semibold ${ready ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'}`}>
                  {ready ? 'Calculated' : b?.status === 'review' ? 'Review required' : 'Manual template required'}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-300">{b?.runName} {b?.partKey && ' / ' + b.partKey}</p>
              <p className="text-sm">{h.qty} hinges · {h.brand.toUpperCase()} {h.modelName}</p>
            </header>
            {b && <div className="grid grid-cols-1 lg:grid-cols-[245px_1fr] gap-4 p-4">
              {b.status !== 'manual' && <DoorDiagram entry={h} />}
              <div className="min-w-0 space-y-2">
                <p className="text-xs">Finished door: <b>{b.finishedWidthMm} × {b.finishedHeightMm} mm</b> (W × H). Raw Cutting List: {b.rawWidthW}W × {b.rawLengthL}L mm.</p>
                <p className="text-xs">Hinge side (front view): <b>{b.frontHingeSide ?? 'Not established'}</b>{b.status !== 'manual' && <> · Hinge edge in rear view: <b>{b.frontHingeSide === 'left' ? 'right' : 'left'}</b></>}</p>
                {b.status !== 'manual' && <>
                  <p className="text-xs"><b>{b.holes.length} × Ø{h.cupDiameterMm} mm</b> · K {h.cupSetbackMm} mm · <b>{b.edgeToCentreMm} mm from hinged finished edge to cup centre</b></p>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left whitespace-nowrap">
                      <thead className="bg-slate-100 dark:bg-slate-800"><tr>
                        <th className="p-2">Hole</th><th className="p-2">Rear-left X</th><th className="p-2">From bottom Y</th><th className="p-2">From top</th>
                      </tr></thead>
                      <tbody>{b.holes.map(hole => <tr key={hole.number} className="border-b border-slate-100 dark:border-slate-800 font-mono">
                        <td className="p-2">{hole.number}</td><td className="p-2">{hole.xFromBackLeftMm}</td><td className="p-2">{hole.yFromBottomMm}</td><td className="p-2">{hole.yFromTopMm}</td>
                      </tr>)}</tbody>
                    </table>
                  </div>
                </>}
                {b.notes.map((note, i) => <p key={i} className="text-xs text-amber-700 dark:text-amber-300">{note}</p>)}
              </div>
            </div>}
          </article>
        );
      })}
    </section>
  );
}
