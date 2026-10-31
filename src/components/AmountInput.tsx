"use client";

import { useState } from "react";

/**
 * Evaluates a simple arithmetic expression such as "65+32+4" or "120 - 15*2".
 * Supports + - * / and parentheses. Returns null when the input is not a valid expression.
 */
export function evalAmount(input: string): number | null {
  const src = input.replace(/[,\s₹]/g, "");
  if (!src || !/^[\d.+\-*/()]+$/.test(src)) return null;
  let pos = 0;

  const peek = () => src[pos];
  const number = (): number | null => {
    const m = /^\d*\.?\d+|^\d+\.?/.exec(src.slice(pos));
    if (!m) return null;
    pos += m[0].length;
    return parseFloat(m[0]);
  };
  const factor = (): number | null => {
    if (peek() === "-") { pos++; const v = factor(); return v === null ? null : -v; }
    if (peek() === "+") { pos++; return factor(); }
    if (peek() === "(") {
      pos++;
      const v = expr();
      if (v === null || peek() !== ")") return null;
      pos++;
      return v;
    }
    return number();
  };
  const term = (): number | null => {
    let v = factor();
    while (v !== null && (peek() === "*" || peek() === "/")) {
      const op = src[pos++];
      const r = factor();
      if (r === null || (op === "/" && r === 0)) return null;
      v = op === "*" ? v * r : v / r;
    }
    return v;
  };
  const expr = (): number | null => {
    let v = term();
    while (v !== null && (peek() === "+" || peek() === "-")) {
      const op = src[pos++];
      const r = term();
      if (r === null) return null;
      v = op === "+" ? v + r : v - r;
    }
    return v;
  };

  const result = expr();
  if (result === null || pos !== src.length || !isFinite(result)) return null;
  return Math.round(result * 100) / 100;
}

const isExpression = (s: string) => /\d\s*[+\-*/]/.test(s);

interface Props {
  name?: string;
  value: string;
  onChange: (value: string) => void;
  className?: string;
  placeholder?: string;
  required?: boolean;
  autoFocus?: boolean;
}

/** Amount field that accepts sums like "65+32+4" and replaces them with the total on blur. */
export default function AmountInput({ name, value, onChange, className, placeholder = "0.00", required, autoFocus }: Props) {
  const [focused, setFocused] = useState(false);
  const preview = focused && isExpression(value) ? evalAmount(value) : null;

  const commit = () => {
    if (!isExpression(value)) return;
    const total = evalAmount(value);
    if (total !== null) onChange(String(total));
  };

  return (
    <div className="relative">
      <input
        type="text"
        inputMode="text"
        autoComplete="off"
        name={name}
        className={className}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => { setFocused(false); commit(); }}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === "=") { if (e.key === "=") e.preventDefault(); commit(); } }}
        required={required}
        autoFocus={autoFocus}
      />
      {preview !== null && (
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-emerald-400">
          = {preview.toLocaleString("en-IN")}
        </span>
      )}
    </div>
  );
}
