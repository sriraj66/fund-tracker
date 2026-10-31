"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { useScrollLock } from "@/hooks/useScrollLock";
import { collection, addDoc, getDocs, doc, updateDoc } from "firebase/firestore";
import { db } from "@/lib/firebase/config";
import { useAuth } from "@/context/AuthContext";
import { Plus, X, Loader2, RefreshCw, CheckCircle, Pencil } from "lucide-react";
import { formatINR } from "@/lib/utils";

const EMPTY_FIELDS = {
  gold_invested: "", gold_value: "",
  crypto_invested: "", crypto_value: "",
  mf_invested: "", mf_value: "",
  in_stocks_invested: "", in_stocks_value: "",
  us_stocks_invested: "", us_stocks_value: "",
  total_invested: "", total_value: "",
};
type FieldKey = keyof typeof EMPTY_FIELDS;

const ASSET_KEYS = ["gold", "crypto", "mf", "in_stocks", "us_stocks"] as const;
type AssetKey = typeof ASSET_KEYS[number];
const EMPTY_SOLD: Record<AssetKey, string> = { gold: "", crypto: "", mf: "", in_stocks: "", us_stocks: "" };

type SnapshotRecord = { id: string; snapshot_date: string } & Partial<Record<FieldKey | `${AssetKey}_sold`, number>>;

interface Props {
  onAdded?: () => void;
  snapshot?: SnapshotRecord; // edit mode when set
  history?: SnapshotRecord[]; // all snapshots, used to detect full exits
}

export default function SnapshotAddModal({ onAdded, snapshot, history = [] }: Props) {
  const isEdit = !!snapshot;
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [synced, setSynced] = useState(false);
  const [error, setError] = useState("");

  useScrollLock(open);

  const today = new Date().toISOString().slice(0, 10);
  const [form, setForm] = useState({ snapshot_date: today, ...EMPTY_FIELDS });
  const [sold, setSold] = useState(EMPTY_SOLD);

  const openModal = () => {
    if (snapshot) {
      const fields = Object.fromEntries(
        (Object.keys(EMPTY_FIELDS) as FieldKey[]).map((k) => [k, snapshot[k] == null ? "" : String(snapshot[k])]),
      ) as typeof EMPTY_FIELDS;
      setForm({ snapshot_date: snapshot.snapshot_date, ...fields });
      setSold(Object.fromEntries(
        ASSET_KEYS.map((a) => [a, snapshot[`${a}_sold`] ? String(snapshot[`${a}_sold`]) : ""]),
      ) as Record<AssetKey, string>);
    }
    setOpen(true);
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const n = (v: string) => parseFloat(v) || 0;

  // Latest snapshot before this one; an asset it held that is now 0 / 0 has been fully sold.
  const prevSnapshot = history
    .filter((h) => h.id !== snapshot?.id && h.snapshot_date < form.snapshot_date)
    .sort((a, b) => b.snapshot_date.localeCompare(a.snapshot_date))[0];
  const isExit = (a: AssetKey) =>
    !!prevSnapshot
    && (Number(prevSnapshot[`${a}_invested`] ?? 0) > 0 || Number(prevSnapshot[`${a}_value`] ?? 0) > 0)
    && n(form[`${a}_invested`]) === 0 && n(form[`${a}_value`]) === 0;

  // Auto-compute totals from per-asset fields
  const autoTotalInvested = n(form.gold_invested) + n(form.crypto_invested) + n(form.mf_invested) + n(form.in_stocks_invested) + n(form.us_stocks_invested);
  const autoTotalValue = n(form.gold_value) + n(form.crypto_value) + n(form.mf_value) + n(form.in_stocks_value) + n(form.us_stocks_value);

  const syncInvested = async () => {
    if (!user) return;
    setSyncing(true); setSynced(false); setError("");
    try {
      const uid = user.uid;
      const base = (col: string) => collection(db, "users", uid, col);
      const [goldTx, goldH, cryptoTx, mfTx, stockTx, usTx, settingsSnap] = await Promise.all([
        getDocs(base("gold_transactions")),
        getDocs(base("gold_holdings")),
        getDocs(base("crypto_transactions")),
        getDocs(base("mf_transactions")),
        getDocs(base("stock_monthly_entries")),
        getDocs(base("us_stock_transactions")),
        getDocs(base("settings")),
      ]);
      const settingsDoc = settingsSnap.docs.find(d => d.id === "data");
      const usdToInr = settingsDoc?.data()?.usd_to_inr_rate ?? 83.50;

      const goldInv = goldTx.docs.reduce((s, d) => s + Number(d.data().amount ?? 0), 0)
        + goldH.docs.reduce((s, d) => s + Number(d.data().invested_amount ?? 0), 0);
      const cryptoInv = cryptoTx.docs.reduce((s, d) => {
        const amt = Number(d.data().total_inr ?? 0);
        return d.data().trade_type === "BUY" ? s + amt : s - amt;
      }, 0);
      const mfInv = mfTx.docs.reduce((s, d) => {
        const amt = Number(d.data().amount ?? 0);
        const t = d.data().transaction_type;
        return (t === "REDEMPTION" || t === "REDEEM") ? s - amt : s + amt;
      }, 0);
      // Use the most recent month's invested + current_value from the holdings-snapshot model
      const stockDocs = stockTx.docs.map(d => d.data() as {
        month?: string;
        invested?: number;
        current_value?: number;
        net_invested?: number;
      });
      const latestStockDoc = stockDocs.sort((a, b) => (b.month ?? "").localeCompare(a.month ?? ""))[0];
      const stockInv = latestStockDoc ? Number(latestStockDoc.invested ?? latestStockDoc.net_invested ?? 0) : 0;
      const stockCur = latestStockDoc ? Number(latestStockDoc.current_value ?? 0) : 0;
      const usInv = usTx.docs.reduce((s, d) => {
        const amt = Math.abs(Number(d.data().amount ?? 0)) * usdToInr;
        return d.data().side === "buy" ? s + amt : s - amt;
      }, 0);

      setForm(prev => ({
        ...prev,
        gold_invested:      goldInv  > 0 ? goldInv.toFixed(2)  : "",
        crypto_invested:    cryptoInv > 0 ? cryptoInv.toFixed(2) : "",
        mf_invested:        mfInv    > 0 ? mfInv.toFixed(2)    : "",
        in_stocks_invested: stockInv > 0 ? stockInv.toFixed(2) : "",
        in_stocks_value:    stockCur > 0 ? stockCur.toFixed(2) : "",
        us_stocks_invested: usInv    > 0 ? usInv.toFixed(2)    : "",
      }));
      setSynced(true);
    } catch (err) {
      setError(`Sync failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally { setSyncing(false); }
  };

  const resetForm = () => {
    setForm({ snapshot_date: today, ...EMPTY_FIELDS });
    setSold(EMPTY_SOLD);
    setSynced(false);
    setError("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setError(""); setLoading(true);
    try {
      const totalInv = autoTotalInvested;
      const totalVal = autoTotalValue;
      const returnPct = totalInv > 0 ? ((totalVal - totalInv) / totalInv) * 100 : 0;
      const profit = totalVal - totalInv;
      const ret = (inv: number, val: number) => inv > 0 ? ((val - inv) / inv) * 100 : 0;

      const missing = ASSET_KEYS.filter((a) => isExit(a) && n(sold[a]) <= 0);
      if (missing.length) {
        setError("Enter the amount you received for the holdings you sold.");
        setLoading(false);
        return;
      }
      const soldFields = Object.fromEntries(ASSET_KEYS.map((a) => [`${a}_sold`, isExit(a) ? n(sold[a]) : 0]));

      const data = {
        snapshot_date: form.snapshot_date,
        ...soldFields,
        gold_invested: n(form.gold_invested), gold_value: n(form.gold_value), gold_return_pct: ret(n(form.gold_invested), n(form.gold_value)),
        crypto_invested: n(form.crypto_invested), crypto_value: n(form.crypto_value), crypto_return_pct: ret(n(form.crypto_invested), n(form.crypto_value)),
        mf_invested: n(form.mf_invested), mf_value: n(form.mf_value), mf_return_pct: ret(n(form.mf_invested), n(form.mf_value)),
        in_stocks_invested: n(form.in_stocks_invested), in_stocks_value: n(form.in_stocks_value), in_stocks_return_pct: ret(n(form.in_stocks_invested), n(form.in_stocks_value)),
        us_stocks_invested: n(form.us_stocks_invested), us_stocks_value: n(form.us_stocks_value), us_stocks_return_pct: ret(n(form.us_stocks_invested), n(form.us_stocks_value)),
        total_invested: totalInv, total_value: totalVal, total_return_pct: returnPct, profit,
      };
      if (snapshot) {
        await updateDoc(doc(db, "users", user.uid, "portfolio_snapshots", snapshot.id), { ...data, updated_at: new Date().toISOString() });
      } else {
        await addDoc(collection(db, "users", user.uid, "portfolio_snapshots"), { ...data, created_at: new Date().toISOString() });
      }
      setOpen(false);
      resetForm();
      onAdded?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save");
    } finally { setLoading(false); }
  };

  return (
    <>
      {isEdit ? (
        <button onClick={openModal} className="text-sky-400 hover:text-sky-300 transition-colors" title="Edit snapshot">
          <Pencil className="w-4 h-4" />
        </button>
      ) : (
        <button onClick={openModal} className="btn-primary"><Plus className="w-4 h-4" />Add Snapshot</button>
      )}
      {open && createPortal(
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => { setOpen(false); resetForm(); }} />
          <div className="relative w-full sm:max-w-2xl bg-gray-900/95 backdrop-blur-sm border border-gray-800/60 rounded-t-2xl sm:rounded-2xl p-4 sm:p-6 shadow-2xl max-h-[88vh] overflow-y-auto overscroll-contain">
            <div className="sm:hidden flex justify-center mb-3 -mt-1">
              <div className="w-10 h-1 rounded-full bg-gray-700" />
            </div>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-lg font-semibold text-white">{isEdit ? "Edit Portfolio Snapshot" : "Add Portfolio Snapshot"}</h2>
                <p className="text-xs text-gray-500 mt-0.5">Sync invested amounts, then enter current market values</p>
              </div>
              <button onClick={() => { setOpen(false); resetForm(); }} className="text-gray-500 hover:text-gray-300"><X className="w-5 h-5" /></button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Date + Sync row */}
              <div className="flex items-end gap-3">
                <div className="flex-1 min-w-0">
                  <label className="form-label">Snapshot Date *</label>
                  <input type="date" name="snapshot_date" className="form-input min-w-0" value={form.snapshot_date} onChange={handleChange} required />
                </div>
                <button type="button" onClick={syncInvested} disabled={syncing}
                  className="btn-secondary gap-2 whitespace-nowrap h-[38px]">
                  {syncing ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                  {syncing ? "Syncing…" : "Sync Invested"}
                </button>
              </div>

              {synced && (
                <div className="flex flex-col gap-1 text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-lg px-3 py-2.5">
                  <div className="flex items-center gap-2">
                    <CheckCircle className="w-3.5 h-3.5 flex-shrink-0" />
                    <span className="font-medium">Sync complete</span>
                  </div>
                  <ul className="ml-5 space-y-0.5 text-emerald-300/80">
                    <li>• Invested amounts synced from all asset collections</li>
                    <li>• Indian Stocks: <span className="text-emerald-300 font-medium">Invested &amp; Current Value</span> synced from latest holdings statement</li>
                    <li>• Fill in current market values for Gold, Crypto, MF &amp; US Stocks</li>
                  </ul>
                </div>
              )}

              {/* Per-asset rows: Invested (synced/editable) | Current Value (user enters) */}
              <div>
                <div className="grid grid-cols-3 gap-2 mb-1.5">
                  <span className="text-xs text-gray-600 uppercase tracking-wider">Asset</span>
                  <span className="text-xs text-gray-600 uppercase tracking-wider">Invested (₹) *</span>
                  <span className="text-xs text-gray-600 uppercase tracking-wider">Current Value (₹)</span>
                </div>
                <div className="space-y-2">
                  {[
                    { key: "gold" as AssetKey,      label: "Gold",          inv: "gold_invested",      val: "gold_value",      color: "text-yellow-400",  autoVal: false },
                    { key: "crypto" as AssetKey,    label: "Crypto",         inv: "crypto_invested",    val: "crypto_value",    color: "text-orange-400",  autoVal: false },
                    { key: "mf" as AssetKey,        label: "Mutual Funds",   inv: "mf_invested",        val: "mf_value",        color: "text-violet-400",  autoVal: false },
                    { key: "in_stocks" as AssetKey, label: "IN Stocks",      inv: "in_stocks_invested", val: "in_stocks_value", color: "text-emerald-400", autoVal: true  },
                    { key: "us_stocks" as AssetKey, label: "US Stocks (₹)", inv: "us_stocks_invested", val: "us_stocks_value", color: "text-blue-400",    autoVal: false },
                  ].map((asset) => {
                    const exit = isExit(asset.key);
                    const costBasis = exit ? Number(prevSnapshot?.[`${asset.key}_invested`] ?? 0) : 0;
                    const realised = n(sold[asset.key]) - costBasis;
                    return (
                    <div key={asset.label} className="space-y-1.5">
                    <div className="grid grid-cols-3 gap-2 items-center">
                      <div>
                        <span className={`text-sm font-medium ${asset.color}`}>{asset.label}</span>
                        {asset.autoVal && (
                          <span className="block text-[10px] text-emerald-500/70 leading-tight">auto from holdings</span>
                        )}
                      </div>
                      <input type="number" inputMode="decimal" name={asset.inv}
                        className={`form-input text-sm ${asset.autoVal ? "bg-emerald-900/20 border-emerald-700/40" : "bg-gray-800/80"}`}
                        placeholder="0.00" step="0.01"
                        value={form[asset.inv as keyof typeof form]} onChange={handleChange} />
                      <input type="number" inputMode="decimal" name={asset.val}
                        className={`form-input text-sm ${asset.autoVal ? "bg-emerald-900/20 border-emerald-700/40" : ""}`}
                        placeholder={asset.autoVal ? "auto-filled" : "Enter value"}
                        step="0.01"
                        value={form[asset.val as keyof typeof form]} onChange={handleChange} />
                    </div>
                    {exit && (
                      <div className="grid grid-cols-3 gap-2 items-center bg-amber-500/5 border border-amber-500/20 rounded-lg p-2">
                        <span className="text-xs text-amber-300 leading-tight">Fully sold — amount received (₹) *</span>
                        <input type="number" inputMode="decimal" className="form-input text-sm" placeholder="Sold amount" step="0.01" min="0"
                          value={sold[asset.key]} onChange={(e) => setSold((p) => ({ ...p, [asset.key]: e.target.value }))} required />
                        <span className={`text-xs ${n(sold[asset.key]) <= 0 ? "text-gray-500" : realised >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                          {n(sold[asset.key]) <= 0
                            ? `Invested ${formatINR(costBasis)}`
                            : `${realised >= 0 ? "Profit" : "Loss"} ${formatINR(Math.abs(realised))}${costBasis > 0 ? ` (${((realised / costBasis) * 100).toFixed(2)}%)` : ""}`}
                        </span>
                      </div>
                    )}
                    </div>
                    );
                  })}
                </div>
              </div>

              {/* Auto-computed totals preview */}
              <div className="grid grid-cols-3 gap-3 bg-gray-800/40 rounded-lg p-3 border border-gray-700/40">
                <div className="text-center">
                  <p className="text-xs text-gray-500 mb-0.5">Total Invested</p>
                  <p className="text-sm font-bold text-white">{formatINR(autoTotalInvested)}</p>
                </div>
                <div className="text-center">
                  <p className="text-xs text-gray-500 mb-0.5">Total Value</p>
                  <p className="text-sm font-bold text-emerald-400">{formatINR(autoTotalValue)}</p>
                </div>
                <div className="text-center">
                  <p className="text-xs text-gray-500 mb-0.5">Return</p>
                  <p className={`text-sm font-bold ${autoTotalValue >= autoTotalInvested ? "text-emerald-400" : "text-red-400"}`}>
                    {autoTotalInvested > 0 ? `${(((autoTotalValue - autoTotalInvested) / autoTotalInvested) * 100).toFixed(2)}%` : "—"}
                  </p>
                </div>
              </div>

              {error && <div className="bg-red-500/10 border border-red-500/30 rounded-lg px-4 py-2 text-sm text-red-400">{error}</div>}
              <div className="flex gap-3 pt-1 pb-4">
                <button type="button" onClick={() => { setOpen(false); resetForm(); }} className="btn-secondary flex-1 justify-center">Cancel</button>
                <button type="submit" disabled={loading} className="btn-primary flex-1 justify-center">
                  {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                  {loading ? "Saving…" : isEdit ? "Update Snapshot" : "Save Snapshot"}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
