"use client";

import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from "recharts";
import { PieChartIcon, Maximize2, X } from "lucide-react";
import { formatINR } from "@/lib/utils";
import { useScrollLock } from "@/hooks/useScrollLock";

interface Snapshot {
  gold_value?: number; crypto_value?: number; mf_value?: number; in_stocks_value?: number; us_stocks_value?: number;
  gold_invested?: number; crypto_invested?: number; mf_invested?: number; in_stocks_invested?: number; us_stocks_invested?: number;
}

type Mode = "current" | "invested";

const SEGMENTS = [
  { key: "Gold",          asset: "gold",      color: "#eab308" },
  { key: "Crypto",        asset: "crypto",    color: "#f97316" },
  { key: "Mutual Funds",  asset: "mf",        color: "#8b5cf6" },
  { key: "Indian Stocks", asset: "in_stocks", color: "#10b981" },
  { key: "US Stocks",     asset: "us_stocks", color: "#3b82f6" },
] as const;

interface Row {
  name: string; color: string;
  current: number; invested: number;
  value: number;       // value for the active mode
  pct: number;         // share of visible total in the active mode
  otherPct: number;    // share of visible total in the other mode
}

interface Props { latestSnapshot: Snapshot | null; }

const num = (v: unknown) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

function CustomTooltip({ active, payload, mode }: { active?: boolean; payload?: { payload: Row }[]; mode: Mode }) {
  if (!active || !payload?.length) return null;
  const r = payload[0].payload;
  const pnl = r.current - r.invested;
  return (
    <div className="bg-gray-900 border border-gray-700 rounded-lg px-4 py-3 shadow-xl text-sm">
      <p className="text-white font-semibold mb-1">{r.name}</p>
      <p className="font-bold" style={{ color: r.color }}>{formatINR(r.value)}</p>
      <p className="text-gray-400 text-xs mt-0.5">{r.pct.toFixed(1)}% of {mode === "current" ? "current value" : "invested"}</p>
      <div className="mt-2 pt-2 border-t border-gray-800 text-xs space-y-0.5">
        <p className="text-gray-400">Invested: <span className="text-gray-200">{formatINR(r.invested)}</span></p>
        <p className="text-gray-400">Current: <span className="text-gray-200">{formatINR(r.current)}</span></p>
        {r.invested > 0 && (
          <p className={pnl >= 0 ? "text-emerald-400" : "text-red-400"}>
            P&L: {formatINR(pnl)} ({((pnl / r.invested) * 100).toFixed(1)}%)
          </p>
        )}
      </div>
    </div>
  );
}

function Donut({ rows, total, mode }: { rows: Row[]; total: number; mode: Mode }) {
  return (
    <div className="relative w-full h-full">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie key={mode} data={rows} cx="50%" cy="50%" outerRadius="80%" innerRadius="55%"
            dataKey="value" nameKey="name" paddingAngle={rows.length > 1 ? 2 : 0} strokeWidth={0}
            startAngle={90} endAngle={-270} isAnimationActive>
            {rows.map((r) => <Cell key={r.name} fill={r.color} />)}
          </Pie>
          <Tooltip content={<CustomTooltip mode={mode} />} />
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[11px] uppercase tracking-wider text-gray-500">{mode === "current" ? "Current" : "Invested"}</span>
        <span className="text-base md:text-lg font-bold text-white">{formatINR(total)}</span>
      </div>
    </div>
  );
}

export default function AllocationChart({ latestSnapshot }: Props) {
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [mode, setMode] = useState<Mode>("current");
  const [maximized, setMaximized] = useState(false);
  useScrollLock(maximized);

  const toggle = (name: string) =>
    setHidden(prev => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name); else next.add(name);
      return next;
    });

  // Every asset that has either an invested amount or a current value.
  const base = useMemo(() => {
    if (!latestSnapshot) return [];
    const s = latestSnapshot as Record<string, unknown>;
    return SEGMENTS
      .map(seg => ({ name: seg.key, color: seg.color, current: num(s[`${seg.asset}_value`]), invested: num(s[`${seg.asset}_invested`]) }))
      .filter(r => r.current > 0 || r.invested > 0);
  }, [latestSnapshot]);

  const visibleBase = base.filter(r => !hidden.has(r.name));
  const totalCurrent = visibleBase.reduce((a, r) => a + r.current, 0);
  const totalInvested = visibleBase.reduce((a, r) => a + r.invested, 0);
  const total = mode === "current" ? totalCurrent : totalInvested;
  const otherTotal = mode === "current" ? totalInvested : totalCurrent;

  const rows: Row[] = visibleBase
    .map(r => {
      const value = mode === "current" ? r.current : r.invested;
      const other = mode === "current" ? r.invested : r.current;
      return { ...r, value, pct: total > 0 ? (value / total) * 100 : 0, otherPct: otherTotal > 0 ? (other / otherTotal) * 100 : 0 };
    })
    .filter(r => r.value > 0)
    .sort((a, b) => b.value - a.value);

  if (!latestSnapshot || base.length === 0) {
    return (
      <div className="glass-card p-4 md:p-6 flex flex-col items-center justify-center min-h-[320px]">
        <PieChartIcon className="w-8 h-8 text-gray-600 mb-3" />
        <p className="text-gray-500 text-sm">No allocation data</p>
      </div>
    );
  }

  const otherLabel = mode === "current" ? "invested" : "current";

  const modeToggle = (
    <div className="inline-flex rounded-lg bg-gray-800/60 p-0.5 text-xs">
      {(["current", "invested"] as Mode[]).map(m => (
        <button key={m} onClick={() => setMode(m)}
          className={`px-2.5 py-1 rounded-md font-medium transition-colors ${mode === m ? "bg-sky-600 text-white" : "text-gray-400 hover:text-white"}`}>
          {m === "current" ? "Current" : "Invested"}
        </button>
      ))}
    </div>
  );

  const legend = (
    <div className="flex flex-wrap gap-x-3 gap-y-2 mt-4">
      {base.map(r => {
        const isHidden = hidden.has(r.name);
        const row = rows.find(x => x.name === r.name);
        return (
          <button key={r.name} onClick={() => toggle(r.name)}
            className={`flex items-center gap-2 text-xs rounded-md px-2 py-1 transition-all ${isHidden ? "opacity-30" : "opacity-100"} hover:bg-gray-800/60`}>
            <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: r.color }} />
            <span className="text-gray-300 font-medium">{r.name}</span>
            <span className="text-gray-500">{row ? `${row.pct.toFixed(1)}%` : isHidden ? "hidden" : "0%"}</span>
          </button>
        );
      })}
    </div>
  );

  const bars = (
    <div className="space-y-2.5">
      {rows.map(r => {
        const drift = r.pct - r.otherPct;
        return (
          <div key={r.name} className="text-xs">
            <div className="flex items-center justify-between mb-1">
              <span className="text-gray-300">{r.name}</span>
              <span className="text-gray-400">
                <span className="text-white font-medium">{r.pct.toFixed(1)}%</span>
                <span className="text-gray-600"> · </span>
                {formatINR(r.value)}
              </span>
            </div>
            <div className="bg-gray-800 rounded-full h-1.5">
              <div className="h-1.5 rounded-full transition-all" style={{ width: `${r.pct}%`, backgroundColor: r.color }} />
            </div>
            <div className="flex items-center justify-between mt-0.5 text-[11px] text-gray-500">
              <span>{r.otherPct.toFixed(1)}% of {otherLabel}</span>
              {Math.abs(drift) >= 0.1 && (
                <span className={drift > 0 ? "text-emerald-400" : "text-red-400"}>
                  {drift > 0 ? "+" : ""}{drift.toFixed(1)} pts
                </span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );

  const footer = (
    <div className="pt-4 border-t border-gray-800/60 grid grid-cols-2 gap-3 text-xs">
      <div>
        <p className="text-gray-500">Total Invested</p>
        <p className="text-sm font-bold text-white">{formatINR(totalInvested)}</p>
      </div>
      <div className="text-right">
        <p className="text-gray-500">Total Current</p>
        <p className="text-sm font-bold text-white">{formatINR(totalCurrent)}</p>
      </div>
    </div>
  );

  return (
    <>
      <div className="glass-card p-4 md:p-6">
        <div className="flex items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-sky-500/10 border border-sky-500/20 flex items-center justify-center flex-shrink-0">
              <PieChartIcon className="w-4 h-4 text-sky-400" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-white">Asset Allocation</h3>
              <p className="text-xs text-gray-500 truncate">By {mode === "current" ? "current value" : "invested amount"}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {modeToggle}
            <button onClick={() => setMaximized(true)}
              className="p-1.5 rounded-md text-gray-500 hover:text-gray-300 hover:bg-gray-800/60 transition-colors" title="Maximize">
              <Maximize2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="h-64">
          {rows.length > 0
            ? <Donut rows={rows} total={total} mode={mode} />
            : <div className="h-full flex items-center justify-center text-sm text-gray-500">All segments hidden</div>}
        </div>

        {legend}
        <div className="mt-4">{bars}</div>
        <div className="mt-4">{footer}</div>
      </div>

      {maximized && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6">
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setMaximized(false)} />
          <div className="relative w-full max-w-3xl bg-gray-900/95 border border-gray-800/60 rounded-2xl p-5 sm:p-8 shadow-2xl max-h-[90vh] overflow-y-auto overscroll-contain">
            <div className="flex items-center justify-between gap-3 mb-6">
              <h3 className="text-lg font-semibold text-white">Asset Allocation</h3>
              <div className="flex items-center gap-3">
                {modeToggle}
                <button onClick={() => setMaximized(false)} className="text-gray-500 hover:text-gray-300 transition-colors">
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
              <div className="h-80">
                {rows.length > 0
                  ? <Donut rows={rows} total={total} mode={mode} />
                  : <div className="h-full flex items-center justify-center text-sm text-gray-500">All segments hidden</div>}
              </div>
              <div>{bars}</div>
            </div>
            {legend}
            <div className="mt-4">{footer}</div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
