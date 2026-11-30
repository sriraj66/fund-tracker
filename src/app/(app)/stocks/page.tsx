"use client";

import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import TrackerSection from "@/components/tracker/TrackerSection";
import {
  TrendingUp, Upload, X,
  Loader2, Calendar, ChevronLeft, ChevronRight,
} from "lucide-react";
import StockAddEntryModal from "./StockAddEntryModal";

/* ─── Month Picker (prev / next navigator) ───────────────────────────────── */
function MonthPicker({
  value, onChange,
}: { value: string; onChange: (v: string) => void }) {
  const [yyyy, mm] = value.split("-").map(Number);

  const prev = () => {
    const d = new Date(yyyy, mm - 2, 1);
    onChange(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  };
  const next = () => {
    const d = new Date(yyyy, mm, 1);
    onChange(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  };
  const label = new Date(yyyy, mm - 1, 1).toLocaleDateString("en-IN", {
    month: "long", year: "numeric",
  });

  return (
    <div className="flex items-center gap-1">
      <button onClick={prev} className="p-1 rounded text-gray-400 hover:text-white hover:bg-gray-700 transition-colors">
        <ChevronLeft className="w-4 h-4" />
      </button>
      <input
        type="month"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="bg-transparent text-sm font-medium text-white text-center cursor-pointer
                   [color-scheme:dark] focus:outline-none focus:ring-1 focus:ring-emerald-500 rounded px-1"
      />
      <span className="sr-only">{label}</span>
      <button onClick={next} className="p-1 rounded text-gray-400 hover:text-white hover:bg-gray-700 transition-colors">
        <ChevronRight className="w-4 h-4" />
      </button>
    </div>
  );
}

/* ─── Import Result shape ────────────────────────────────────────────────── */
interface ImportResult {
  month_label:   string;
  invested:      number;
  current_value: number;
  pnl:           number;
  pnl_pct:       number;
  message:       string;
}

/* ─── Holdings Import Button ─────────────────────────────────────────────── */
function HoldingsImportButton({ onSuccess }: { onSuccess: () => void }) {
  const { user }  = useAuth();
  const inputRef  = useRef<HTMLInputElement>(null);
  const panelRef  = useRef<HTMLDivElement>(null);

  const thisMonth = new Date().toISOString().slice(0, 7); // "YYYY-MM"
  const [showPanel,    setShowPanel]    = useState(false);
  const [importMonth,  setImportMonth]  = useState(thisMonth);
  const [loading,      setLoading]      = useState(false);
  const [result,       setResult]       = useState<ImportResult | null>(null);
  const [error,        setError]        = useState<string | null>(null);

  // Close on outside click
  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node))
        setShowPanel(false);
    };
    if (showPanel) document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [showPanel]);

  const reset = () => { setResult(null); setError(null); };

  const handleFile = async (file: File) => {
    if (!user) return;
    setLoading(true);
    reset();
    try {
      const token    = await user.getIdToken();
      const formData = new FormData();
      formData.append("file",         file);
      formData.append("import_month", importMonth);

      const res  = await fetch("/api/import/stocks", {
        method:  "POST",
        headers: { Authorization: `Bearer ${token}` },
        body:    formData,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Import failed");
      setResult(data as ImportResult);
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Import failed");
    } finally {
      setLoading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const pnlPositive = result && result.pnl >= 0;

  return (
    <div className="relative" ref={panelRef}>
      {/* Trigger */}
      <button
        onClick={() => { setShowPanel((p) => !p); reset(); }}
        className="inline-flex items-center gap-2 px-3 py-2 sm:px-4 bg-gray-800 hover:bg-gray-700
                   text-gray-200 text-sm font-medium rounded-lg border border-gray-700 transition-colors"
      >
        <Upload className="w-4 h-4" />
        <span className="hidden sm:inline">Import Holdings</span>
        <span className="sm:hidden">Import</span>
      </button>

      {/* Panel — bottom sheet on mobile, dropdown on desktop */}
      {showPanel && (
        <div className="
                        fixed bottom-0 left-0 right-0 z-40 rounded-t-2xl
                        sm:absolute sm:bottom-auto sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:rounded-xl sm:w-80
                        bg-gray-900 border border-gray-700
                        shadow-2xl overflow-hidden">
          {/* Mobile handle bar */}
          <div className="sm:hidden flex justify-center pt-3 pb-1">
            <div className="w-10 h-1 rounded-full bg-gray-700" />
          </div>
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-gray-800">
            <div>
              <p className="text-sm font-semibold text-white">Import Holdings Statement</p>
              <p className="text-xs text-gray-500 mt-0.5">Month-end snapshot from your broker</p>
            </div>
            <button onClick={() => setShowPanel(false)} className="text-gray-500 hover:text-gray-300">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-4 space-y-3">

            {/* ── Idle / Month picker ── */}
            {!result && !error && (
              <>
                <div className="bg-gray-800/60 rounded-lg p-3 space-y-1.5">
                  <p className="text-xs font-medium text-gray-300">How it works</p>
                  <ul className="text-xs text-gray-400 space-y-1">
                    <li className="flex gap-2"><span className="text-emerald-400 font-bold">1.</span> Download your Holdings Statement from broker</li>
                    <li className="flex gap-2"><span className="text-emerald-400 font-bold">2.</span> Select the month this statement is for</li>
                    <li className="flex gap-2"><span className="text-emerald-400 font-bold">3.</span> Upload — Invested, Current &amp; P&amp;L are stored</li>
                    <li className="flex gap-2"><span className="text-emerald-400 font-bold">4.</span> Re-uploading the same month safely overwrites it</li>
                  </ul>
                </div>

                {/* Month selector */}
                <div>
                  <p className="text-xs text-gray-400 mb-1.5 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5" />
                    Which month does this statement represent?
                  </p>
                  <div className="bg-gray-800/60 rounded-lg px-3 py-2">
                    <MonthPicker value={importMonth} onChange={setImportMonth} />
                  </div>
                </div>

                <button
                  onClick={() => inputRef.current?.click()}
                  disabled={loading}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5
                             bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60
                             disabled:cursor-not-allowed text-white text-sm font-medium
                             rounded-lg transition-colors"
                >
                  {loading
                    ? <><Loader2 className="w-4 h-4 animate-spin" /> Parsing…</>
                    : <><Upload className="w-4 h-4" /> Choose Holdings XLSX</>
                  }
                </button>

                {loading && (
                  <p className="text-xs text-gray-400 text-center animate-pulse">
                    Reading invested &amp; closing values…
                  </p>
                )}
              </>
            )}

            {/* ── Success ── */}
            {result && (
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-emerald-400">
                  <div className="w-4 h-4 rounded-full bg-emerald-500/20 flex items-center justify-center">
                    <span className="text-xs">✓</span>
                  </div>
                  <p className="text-xs font-semibold">{result.month_label} imported</p>
                </div>

                <div className="bg-gray-800/60 rounded-lg overflow-hidden divide-y divide-gray-700/50">
                  <div className="flex justify-between items-center px-3 py-2">
                    <span className="text-xs text-gray-400">Invested</span>
                    <span className="text-xs font-semibold text-white">
                      ₹{result.invested.toLocaleString("en-IN", { maximumFractionDigits: 0 })}
                    </span>
                  </div>
                  <div className="flex justify-between items-center px-3 py-2">
                    <span className="text-xs text-gray-400">Current Value</span>
                    <span className="text-xs font-semibold text-blue-400">
                      ₹{result.current_value.toLocaleString("en-IN", { maximumFractionDigits: 0 })}
                    </span>
                  </div>
                  <div className="flex justify-between items-center px-3 py-2">
                    <span className="text-xs text-gray-400">P&amp;L</span>
                    <span className={`text-xs font-semibold ${pnlPositive ? "text-emerald-400" : "text-red-400"}`}>
                      {pnlPositive ? "+" : ""}₹{result.pnl.toLocaleString("en-IN", { maximumFractionDigits: 0 })}
                      {" "}({pnlPositive ? "+" : ""}{result.pnl_pct.toFixed(2)}%)
                    </span>
                  </div>
                </div>

                <div className="flex gap-2 pt-1">
                  <button
                    onClick={() => { reset(); }}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2
                               bg-gray-800 hover:bg-gray-700 text-gray-300 text-xs font-medium
                               rounded-lg border border-gray-700 transition-colors"
                  >
                    <Upload className="w-3.5 h-3.5" /> Import another
                  </button>
                  <button
                    onClick={() => setShowPanel(false)}
                    className="flex-1 inline-flex items-center justify-center px-3 py-2
                               bg-emerald-600 hover:bg-emerald-500 text-white text-xs
                               font-medium rounded-lg transition-colors"
                  >
                    Done
                  </button>
                </div>
              </div>
            )}

            {/* ── Error ── */}
            {error && (
              <div className="space-y-2">
                <div className="bg-red-500/10 border border-red-500/20 rounded-lg p-3">
                  <p className="text-xs text-red-400 font-medium">Import failed</p>
                  <p className="text-xs text-red-400/80 mt-1">{error}</p>
                </div>
                <button
                  onClick={() => { reset(); inputRef.current?.click(); }}
                  className="w-full inline-flex items-center justify-center gap-2 px-3 py-2
                             bg-gray-800 hover:bg-gray-700 text-gray-300 text-xs font-medium
                             rounded-lg border border-gray-700 transition-colors"
                >
                  <Upload className="w-3.5 h-3.5" /> Try again
                </button>
              </div>
            )}
          </div>

          {/* Hidden file input */}
          <input
            ref={inputRef}
            type="file"
            accept=".xlsx,.xls"
            className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); }}
          />
        </div>
      )}
    </div>
  );
}

/* ─── Page ───────────────────────────────────────────────────────────────── */
export default function StocksPage() {
  return (
    <TrackerSection
      asset="in_stocks"
      title="Indian Stocks"
      subtitle="Synced from Portfolio Tracker snapshots — NSE & BSE"
      label="Indian stocks"
      icon={TrendingUp}
      iconColor="text-emerald-400"
      iconBg="bg-emerald-500/10"
      monthly={false}
      actions={
        <>
          <HoldingsImportButton onSuccess={() => {}} />
          <StockAddEntryModal />
        </>
      }
    />
  );
}
