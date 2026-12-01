"use client";

import useSWR from "swr";
import { useMemo } from "react";
import { Bar, CartesianGrid, Cell, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { DashboardConfig, SalesRow } from "@/lib/types";
import { fmtInt, fmtMoney, num } from "@/lib/utils";

const fetcher = (u: string) => fetch(u).then((r) => r.json());

// Distributor units by product line. Same colors as the Weekly sales chart so lines read the same everywhere.
const LINES = [
  { name: "Ford USL", key: "ford_usl_dist", color: "#c2410c", fol: false },
  { name: "GM USL", key: "gm_usl_dist", color: "#ca8a04", fol: false },
  { name: "Ram USL", key: "ram_dist", color: "#7c3aed", fol: false },
  { name: "Ford FOL", key: "ford_fol_dist", color: "#2563eb", fol: true },
  { name: "GM FOL", key: "gm_fol_dist", color: "#0d9488", fol: true },
] as const;
const ALL_KEYS = [
  "ford_usl_fbm", "ford_usl_fba", "ford_usl_web", "ford_usl_dist",
  "gm_usl_fbm", "gm_usl_fba", "gm_usl_web", "gm_usl_dist",
  "ram_fbm", "ram_fba", "ram_web", "ram_dist",
  "ford_fol_fbm", "ford_fol_fba", "ford_fol_web", "ford_fol_dist",
  "gm_fol_fbm", "gm_fol_fba", "gm_fol_web", "gm_fol_dist",
] as const;
const WEEKS_SHOWN = 26;
const FY_START_MONTH = 10; // fiscal year runs Oct-Sep

const v = (r: SalesRow, k: string) => num((r as unknown as Record<string, unknown>)[k]);
const distUnits = (r: SalesRow) => LINES.reduce((s, l) => s + v(r, l.key), 0);
const allUnits = (r: SalesRow) => ALL_KEYS.reduce((s, k) => s + v(r, k), 0);
const fmtWeek = (iso: string) => new Date(iso + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
function fiscalStart(d: Date) {
  const y = d.getMonth() + 1 >= FY_START_MONTH ? d.getFullYear() : d.getFullYear() - 1;
  return `${y}-${String(FY_START_MONTH).padStart(2, "0")}-01`;
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl border border-stone-200 px-3 py-2 min-w-0">
      <div className="text-xs uppercase tracking-wider text-stone-500 truncate">{label}</div>
      <div className="text-xl font-semibold tabular-nums text-stone-900 leading-tight">{value}</div>
      {sub && <div className="text-xs tabular-nums text-stone-500 truncate">{sub}</div>}
    </div>
  );
}

export function DistributorSales({ reserveRight = 0 }: { reserveRight?: number }) {
  const { data } = useSWR<{ items: SalesRow[] }>("/api/sales", fetcher);
  const { data: cfgData } = useSWR<{ config: DashboardConfig }>("/api/config", fetcher);
  const cfg = cfgData?.config;

  const view = useMemo(() => {
    const rows = (data?.items ?? []).filter((r) => r.type === "Actual").sort((a, b) => a.week_of.localeCompare(b.week_of));
    if (!rows.length) return null;
    const today = new Date();
    const last = rows[rows.length - 1];
    const lastStart = new Date(last.week_of + "T00:00:00");
    const inProgress = today.getTime() - lastStart.getTime() < 7 * 86400_000;
    const uslPrice = cfg?.usl_unit_price ?? 795;
    const folPrice = cfg?.fol_unit_price ?? 1500;
    const ramPrice = cfg?.ram_unit_price ?? uslPrice;
    const listValue = (r: SalesRow) =>
      LINES.reduce((s, l) => s + v(r, l.key) * (l.fol ? folPrice : l.key === "ram_dist" ? ramPrice : uslPrice), 0);

    const shown = rows.slice(-WEEKS_SHOWN);
    const chart = shown.map((r) => {
      const i = rows.indexOf(r);
      const window = rows.slice(Math.max(0, i - 3), i + 1);
      const entry: Record<string, string | number | boolean> = {
        week: fmtWeek(r.week_of),
        partial: inProgress && r === last,
        "4-week average": Math.round((window.reduce((s, w) => s + distUnits(w), 0) / window.length) * 10) / 10,
      };
      for (const l of LINES) entry[l.name] = v(r, l.key);
      return entry;
    });

    const full = inProgress ? rows.slice(0, -1) : rows; // completed weeks
    const last4 = full.slice(-4);
    const prev4 = full.slice(-8, -4);
    const sum = (rs: SalesRow[], f: (r: SalesRow) => number) => rs.reduce((s, r) => s + f(r), 0);
    const fyFrom = fiscalStart(today);
    const fy = rows.filter((r) => r.week_of >= fyFrom);
    const fyDist = sum(fy, distUnits);
    const fyAll = sum(fy, allUnits);
    const fyLabel = `FY${String(Number(fyFrom.slice(0, 4)) + 1).slice(2)}`;
    return {
      chart,
      last,
      inProgress,
      thisWeek: distUnits(last),
      last4: sum(last4, distUnits),
      prev4: sum(prev4, distUnits),
      last4Value: sum(last4, listValue),
      fyDist,
      fyValue: sum(fy, listValue),
      fyShare: fyAll ? Math.round((fyDist / fyAll) * 100) : 0,
      fyLabel,
      // only draw lines that have sold through distributors in the window, to keep the legend short
      lines: LINES.filter((l) => shown.some((r) => v(r, l.key) > 0)),
    };
  }, [data, cfg]);

  const change = view && view.prev4 ? Math.round(((view.last4 - view.prev4) / view.prev4) * 100) : null;

  return (
    <div className="rounded-2xl bg-white border border-stone-200 p-4 shadow-sm h-full min-h-0 flex flex-col">
      <div className="mb-2" style={{ paddingRight: reserveRight }}>
        <h2 className="text-lg font-semibold text-stone-800 truncate">Distributor sales by week</h2>
        <div className="text-xs text-stone-500 truncate">Units on distributor POs, by product line · last {WEEKS_SHOWN} weeks</div>
      </div>

      {!view ? (
        <div className="flex-1 flex items-center justify-center text-stone-400">Loading…</div>
      ) : (
        <>
          <div className="grid grid-cols-4 gap-2 mb-2">
            <Tile
              label={view.inProgress ? "This week so far" : "Latest week"}
              value={fmtInt(view.thisWeek)}
              sub={`week of ${fmtWeek(view.last.week_of)}`}
            />
            <Tile
              label="Last 4 full weeks"
              value={fmtInt(view.last4)}
              sub={change == null ? `${fmtMoney(view.last4Value)} at list` : `${change >= 0 ? "▲" : "▼"} ${Math.abs(change)}% vs prior 4 weeks`}
            />
            <Tile label={`${view.fyLabel} to date`} value={fmtInt(view.fyDist)} sub={`${fmtMoney(view.fyValue)} at list price`} />
            <Tile label={`Share of ${view.fyLabel} units`} value={`${view.fyShare}%`} sub="distributors vs all channels" />
          </div>

          <div className="flex-1 min-h-0">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={view.chart} margin={{ top: 4, right: 8, bottom: 0, left: 0 }} barCategoryGap="20%">
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e7e5e4" />
                <XAxis dataKey="week" tick={{ fontSize: 11, fill: "#78716c" }} tickLine={false} axisLine={{ stroke: "#d6d3d1" }} interval="preserveStartEnd" minTickGap={18} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#78716c" }} tickLine={false} axisLine={false} width={28} />
                <Tooltip
                  cursor={{ fill: "rgba(120,113,108,0.08)" }}
                  formatter={(val, name) => [name === "4-week average" ? (val as number).toFixed(1) : fmtInt(val as number), name]}
                  labelFormatter={(l, p) => (p?.[0]?.payload?.partial ? `${l} (in progress)` : `Week of ${l}`)}
                />
                <Legend verticalAlign="top" align="right" height={20} wrapperStyle={{ fontSize: 12 }} formatter={(t) => <span style={{ color: "#57534e" }}>{t}</span>} />
                {view.lines.map((l, i) => (
                  <Bar key={l.key} name={l.name} dataKey={l.name} stackId="d" fill={l.color} stroke="#fff" strokeWidth={1} isAnimationActive={false}
                    radius={i === view.lines.length - 1 ? [3, 3, 0, 0] : undefined}>
                    {view.chart.map((e, j) => (
                      <Cell key={j} fillOpacity={e.partial ? 0.45 : 1} />
                    ))}
                  </Bar>
                ))}
                <Line name="4-week average" dataKey="4-week average" type="monotone" stroke="#44403c" strokeWidth={2} strokeDasharray="4 3" dot={false} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
    </div>
  );
}
