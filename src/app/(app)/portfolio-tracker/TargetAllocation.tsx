"use client";

import { useEffect, useMemo, useState } from "react";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { db } from "@/lib/firebase/config";
import { useAuth } from "@/context/AuthContext";
import { formatINR } from "@/lib/utils";
import { Target, Pencil, Loader2, Check, X } from "lucide-react";

interface Snapshot {
  gold_value?: number; crypto_value?: number; mf_value?: number; in_stocks_value?: number; us_stocks_value?: number;
}

const ASSETS = [
  { asset: "gold",      name: "Gold",          color: "#eab308" },
  { asset: "crypto",    name: "Crypto",        color: "#f97316" },
  { asset: "mf",        name: "Mutual Funds",  color: "#8b5cf6" },
  { asset: "in_stocks", name: "Indian Stocks", color: "#10b981" },
  { asset: "us_stocks", name: "US Stocks",     color: "#3b82f6" },
] as const;

type AssetKey = typeof ASSETS[number]["asset"];
type Targets = Record<AssetKey, number>;

const SETTINGS_KEY = "target_allocation";
const ZERO: Targets = { gold: 0, crypto: 0, mf: 0, in_stocks: 0, us_stocks: 0 };

const num = (v: unknown) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/**
 * Split `amount` of new money across assets so the portfolio moves as close
 * as possible to the targets without selling anything.
 * - First fill each asset's shortfall vs. its target in the post-investment total.
 * - If the money can't cover every shortfall, split it in proportion to the shortfalls.
 * - Anything left once all shortfalls are filled goes out in target proportions.
 */
function suggestSplit(current: Targets, targets: Targets, amount: number): Targets {
  const out = { ...ZERO };
  if (amount <= 0) return out;
  const keys = ASSETS.map(a => a.asset);
  const totalAfter = keys.reduce((s, k) => s + current[k], 0) + amount;
  const deficit = Object.fromEntries(
    keys.map(k => [k, Math.max(0, (targets[k] / 100) * totalAfter - current[k])]),
  ) as Targets;
  const totalDeficit = keys.reduce((s, k) => s + deficit[k], 0);

  if (totalDeficit >= amount && totalDeficit > 0) {
    keys.forEach(k => { out[k] = (deficit[k] / totalDeficit) * amount; });
  } else {
    const rest = amount - totalDeficit;
    keys.forEach(k => { out[k] = deficit[k] + (targets[k] / 100) * rest; });
  }
  return out;
}

export default function TargetAllocation({ latestSnapshot }: { latestSnapshot: Snapshot | null }) {
  const { user } = useAuth();
  const [targets, setTargets] = useState<Targets | null>(null);
  const [draft, setDraft] = useState<Record<AssetKey, string>>({ gold: "", crypto: "", mf: "", in_stocks: "", us_stocks: "" });
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [amountInput, setAmountInput] = useState("");

  const current = useMemo(() => {
    const s = (latestSnapshot ?? {}) as Record<string, unknown>;
    return Object.fromEntries(ASSETS.map(a => [a.asset, num(s[`${a.asset}_value`])])) as Targets;
  }, [latestSnapshot]);
  const currentTotal = ASSETS.reduce((s, a) => s + current[a.asset], 0);
  const currentPct = (k: AssetKey) => (currentTotal > 0 ? (current[k] / currentTotal) * 100 : 0);

  useEffect(() => {
    if (!user) return;
    getDoc(doc(db, "users", user.uid, "settings", "data"))
      .then(snap => {
        const saved = snap.data()?.[SETTINGS_KEY] as Partial<Targets> | undefined;
        if (saved) setTargets({ ...ZERO, ...Object.fromEntries(ASSETS.map(a => [a.asset, num(saved[a.asset])])) } as Targets);
      })
      .finally(() => setLoading(false));
  }, [user]);

  const startEdit = () => {
    // Prefill with saved targets, or the current allocation rounded, as a starting point.
    const src = targets ?? (Object.fromEntries(ASSETS.map(a => [a.asset, Math.round(currentPct(a.asset))])) as Targets);
    setDraft(Object.fromEntries(ASSETS.map(a => [a.asset, src[a.asset] ? String(src[a.asset]) : ""])) as Record<AssetKey, string>);
    setError("");
    setEditing(true);
  };

  const draftTotal = ASSETS.reduce((s, a) => s + num(draft[a.asset]), 0);

  const save = async () => {
    if (!user) return;
    if (Math.abs(draftTotal - 100) > 0.01) { setError(`Targets must add up to 100% (now ${draftTotal.toFixed(1)}%).`); return; }
    const next = Object.fromEntries(ASSETS.map(a => [a.asset, num(draft[a.asset])])) as Targets;
    setSaving(true);
    try {
      await setDoc(doc(db, "users", user.uid, "settings", "data"), { [SETTINGS_KEY]: next }, { merge: true });
      setTargets(next);
      setEditing(false);
    } catch {
      setError("Could not save targets. Try again.");
    } finally { setSaving(false); }
  };

  const amount = num(amountInput);
  const split = targets ? suggestSplit(current, targets, amount) : ZERO;
  const totalAfter = currentTotal + amount;

  const rows = ASSETS
    .filter(a => current[a.asset] > 0 || (targets?.[a.asset] ?? 0) > 0)
    .map(a => {
      const target = targets?.[a.asset] ?? 0;
      const cur = currentPct(a.asset);
      const after = totalAfter > 0 ? ((current[a.asset] + split[a.asset]) / totalAfter) * 100 : 0;
      return { ...a, target, cur, drift: cur - target, buy: split[a.asset], after };
    });

  return (
    <div className="glass-card p-4 md:p-6">
      <div className="flex items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center flex-shrink-0">
            <Target className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-white">Target Allocation</h3>
            <p className="text-xs text-gray-500">Set targets, then see how to split your next investment</p>
          </div>
        </div>
        {!editing && !loading && (
          <button onClick={startEdit} className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-md bg-gray-800/60 text-gray-300 hover:text-white hover:bg-gray-800 transition-colors">
            <Pencil className="w-3.5 h-3.5" />{targets ? "Edit targets" : "Set targets"}
          </button>
        )}
      </div>

      {loading ? (
        <div className="flex justify-center py-8"><Loader2 className="w-5 h-5 animate-spin text-gray-500" /></div>
      ) : editing ? (
        <div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {ASSETS.map(a => (
              <label key={a.asset} className="block">
                <span className="flex items-center gap-2 text-xs text-gray-400 mb-1">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: a.color }} />{a.name}
                  <span className="text-gray-600 ml-auto">now {currentPct(a.asset).toFixed(1)}%</span>
                </span>
                <div className="relative">
                  <input type="number" inputMode="decimal" min={0} max={100} step="0.5" className="form-input w-full" style={{ paddingRight: "1.75rem" }}
                    value={draft[a.asset]} placeholder="0"
                    onChange={e => setDraft(p => ({ ...p, [a.asset]: e.target.value }))} />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-500">%</span>
                </div>
              </label>
            ))}
          </div>
          <div className="mt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className={`text-sm ${Math.abs(draftTotal - 100) <= 0.01 ? "text-emerald-400" : "text-amber-400"}`}>
              Total: {draftTotal.toFixed(1)}% {Math.abs(draftTotal - 100) > 0.01 && `(${draftTotal < 100 ? "need" : "remove"} ${Math.abs(100 - draftTotal).toFixed(1)}%)`}
            </p>
            <div className="flex gap-2">
              <button onClick={() => setEditing(false)} className="flex items-center gap-1.5 text-sm px-3 py-2 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800 transition-colors">
                <X className="w-4 h-4" />Cancel
              </button>
              <button onClick={save} disabled={saving} className="btn-primary">
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}Save targets
              </button>
            </div>
          </div>
          {error && <p className="mt-2 text-sm text-red-400">{error}</p>}
        </div>
      ) : !targets ? (
        <div className="text-center py-8">
          <p className="text-sm text-gray-400 mb-4">Set the percentage you want in each asset, and you'll get a suggested split for your next investment.</p>
          <button onClick={startEdit} className="btn-primary mx-auto"><Target className="w-4 h-4" />Set targets</button>
        </div>
      ) : (
        <>
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 mb-4">
            <label className="text-sm text-gray-400 whitespace-nowrap">Next investment amount</label>
            <div className="relative flex-1 sm:max-w-xs">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-gray-500">₹</span>
              <input type="number" inputMode="decimal" min={0} className="form-input w-full" style={{ paddingLeft: "1.75rem" }} placeholder="e.g. 25000"
                value={amountInput} onChange={e => setAmountInput(e.target.value)} />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Asset</th>
                  <th className="text-right">Current</th>
                  <th className="text-right">Target</th>
                  <th className="text-right">Drift</th>
                  <th className="text-right">Invest</th>
                  <th className="text-right">After</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.asset}>
                    <td>
                      <span className="flex items-center gap-2 text-white font-medium">
                        <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: r.color }} />{r.name}
                      </span>
                      <span className="text-xs text-gray-500">{formatINR(current[r.asset])}</span>
                    </td>
                    <td className="text-right text-gray-300">{r.cur.toFixed(1)}%</td>
                    <td className="text-right text-gray-300">{r.target.toFixed(1)}%</td>
                    <td className={`text-right font-medium ${Math.abs(r.drift) < 1 ? "text-gray-400" : r.drift > 0 ? "text-amber-400" : "text-sky-400"}`}>
                      {r.drift > 0 ? "+" : ""}{r.drift.toFixed(1)}%
                      <div className="text-[11px] font-normal text-gray-500">{Math.abs(r.drift) < 1 ? "on target" : r.drift > 0 ? "overweight" : "underweight"}</div>
                    </td>
                    <td className={`text-right font-semibold ${r.buy >= 1 ? "text-emerald-400" : "text-gray-600"}`}>
                      {amount > 0 ? (r.buy >= 1 ? formatINR(Math.round(r.buy)) : "—") : "—"}
                    </td>
                    <td className="text-right text-gray-300">{amount > 0 ? `${r.after.toFixed(1)}%` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="mt-3 text-xs text-gray-500">
            {amount > 0
              ? "Money goes to underweight assets first, so you get closer to your targets without selling. Based on current values in the latest snapshot."
              : "Enter an amount to see how to split it. Drift is current % minus target %."}
          </p>
        </>
      )}
    </div>
  );
}
