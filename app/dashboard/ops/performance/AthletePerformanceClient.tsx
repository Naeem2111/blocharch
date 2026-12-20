"use client";

import { useEffect, useMemo, useState } from "react";
import type { OpsProjectComplexity, OpsProjectPhase } from "@prisma/client";
import { AthleteAvatar } from "@/components/ops/AthleteAvatar";
import { ClientAvatar } from "@/components/ops/ClientAvatar";
import { ComplexityBadge } from "@/components/ops/ComplexityBadge";
import { asAvatarTextTone } from "@/lib/avatar-text-tone";
import { COMPLEXITY_LABELS, OPS_PROJECT_STAGE_OPTIONS } from "@/lib/ops-constants";

type PackRow = {
  stageLabel: string;
  complexity: string;
  complexityLabel: string;
  packs: number;
  averageHours: number | null;
  averageTurnaroundDays: number | null;
  hoursSaved: number | null;
};

type HistoryRow = {
  projectId: string;
  name: string;
  clientName: string;
  clientLogoUrl: string | null;
  clientLogoBgColor: string | null;
  clientLogoTextTone: string | null;
  stageLabel: string;
  complexity: string;
  complexityLabel: string;
  workedHours: number;
  dueAt: string | null;
  completedAt: string | null;
  hoursAhead: number;
  outcome: "met" | "beaten" | "missed" | "none";
};

type AthleteRow = {
  athleteId: string;
  athleteName: string;
  athleteCode: string;
  profilePhotoUrl: string | null;
  profilePhotoBgColor: string | null;
  profilePhotoTextTone: string | null;
  projectsCompleted: number;
  stagesCompleted: number;
  hoursWorked: number;
  hoursSaved: number | null;
  deadlinesMet: number;
  deadlinesBeaten: number;
  deadlinesMissed: number;
  deadlineSuccessRate: number | null;
  logsOnTime: number;
  logsBacklogged: number;
  outstandingDays: number;
  logCompliance: number | null;
  packs: PackRow[];
  history: HistoryRow[];
};

type TeamOverview = {
  projects: number;
  stagesCompleted: number;
  hoursWorked: number;
  hoursSaved: number | null;
  deadlineSuccess: number | null;
  logCompliance: number | null;
};

type Report = {
  athletes: AthleteRow[];
  team: TeamOverview;
  previousTeam: TeamOverview | null;
};

type ClientOption = {
  id: string;
  name: string;
  logoUrl: string | null;
  logoBgColor: string | null;
  logoTextTone: string | null;
};

type Period = "all" | "7d" | "30d" | "month" | "custom";
type RankKey =
  | "logCompliance"
  | "hoursSaved"
  | "projectsCompleted"
  | "stagesCompleted"
  | "hoursWorked"
  | "deadlineSuccessRate"
  | "backlogged";

const PERIODS: Array<{ value: Period; label: string }> = [
  { value: "all", label: "All time" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "month", label: "This month" },
  { value: "custom", label: "Custom range" },
];

const RANK_OPTIONS: Array<{ value: RankKey; label: string }> = [
  { value: "logCompliance", label: "Log compliance" },
  { value: "hoursSaved", label: "Hours saved" },
  { value: "projectsCompleted", label: "Projects completed" },
  { value: "stagesCompleted", label: "Stages completed" },
  { value: "hoursWorked", label: "Hours worked" },
  { value: "deadlineSuccessRate", label: "Deadline success" },
  { value: "backlogged", label: "Backlogged sessions (fewest first)" },
];

const STAGE_SHORT: Record<string, string> = {
  "Survey Conversion (Existing Drawings)": "Existing",
  "Survey Conversion": "Existing",
  "Existing Drawings": "Existing",
  "Proposed Drawings": "Proposed",
  "Planning / Submission": "Planning",
  "Tender / Construction Pack": "Tender",
  Construction: "Construction",
  "Housekeeping / Internal": "Housekeeping",
};

const STAGE_TONE: Record<string, { background: string; border: string; color: string }> = {
  Existing: { background: "rgba(34, 211, 238, 0.16)", border: "rgba(34, 211, 238, 0.45)", color: "#67e8f9" },
  Proposed: { background: "rgba(168, 85, 247, 0.18)", border: "rgba(192, 132, 252, 0.5)", color: "#d8b4fe" },
  Planning: { background: "rgba(245, 158, 11, 0.18)", border: "rgba(251, 191, 36, 0.5)", color: "#fbbf24" },
  Tender: { background: "rgba(249, 115, 22, 0.18)", border: "rgba(251, 146, 60, 0.5)", color: "#fdba74" },
  Construction: { background: "rgba(59, 130, 246, 0.18)", border: "rgba(96, 165, 250, 0.5)", color: "#93c5fd" },
  Housekeeping: { background: "rgba(148, 163, 184, 0.16)", border: "rgba(148, 163, 184, 0.4)", color: "#cbd5e1" },
};

const GREEN = "#16a34a";

function isoDate(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function periodRange(period: Period): { from: string; to: string } {
  const today = new Date();
  const to = isoDate(today);
  if (period === "all" || period === "custom") return { from: "", to: "" };
  if (period === "month") return { from: `${to.slice(0, 8)}01`, to };
  const from = new Date(today);
  from.setDate(from.getDate() - (period === "7d" ? 6 : 29));
  return { from: isoDate(from), to };
}

function num(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return "—";
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function hours(value: number | null | undefined): string {
  const text = num(value);
  return text === "—" ? text : `${text}h`;
}

function percent(value: number | null | undefined): string {
  const text = num(value);
  return text === "—" ? text : `${text}%`;
}

function shortStage(label: string): string {
  return STAGE_SHORT[label] ?? label;
}

function shortDay(iso: string): string {
  const date = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }).format(date);
}

function formatStamp(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  const day = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Africa/Johannesburg",
  }).format(date);
  const time = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Africa/Johannesburg",
  }).format(date);
  return `${day} ${time}`;
}

function deltaPercent(current: number | null, previous: number | null): number | null {
  if (current == null || previous == null) return null;
  if (previous === 0) return current === 0 ? 0 : 100;
  return Math.round(((current - previous) / Math.abs(previous)) * 100);
}

function rankValue(athlete: AthleteRow, key: RankKey): number {
  if (key === "backlogged") return -(athlete.logsBacklogged);
  const value = athlete[key];
  return value == null ? -1 : value;
}

function useOutsideClose(open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    function onPointer(event: MouseEvent) {
      const target = event.target as HTMLElement | null;
      if (!target?.closest("[data-menu]")) onClose();
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);
}

function StageBadge({ label }: { label: string }) {
  const short = shortStage(label);
  const tone = STAGE_TONE[short] ?? STAGE_TONE.Housekeeping;
  return (
    <span
      className="inline-flex rounded-md border px-2.5 py-1 text-xs font-semibold"
      style={{ backgroundColor: tone.background, borderColor: tone.border, color: tone.color }}
    >
      {short}
    </span>
  );
}

function RankIcon({ rankKey }: { rankKey: RankKey }) {
  const common = "h-4 w-4 shrink-0 text-slate-300";
  if (rankKey === "hoursSaved") {
    return (
      <svg className={common} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
        <path d="M13 3 5 14h6l-1 7 8-11h-6l1-7z" />
      </svg>
    );
  }
  if (rankKey === "projectsCompleted") {
    return (
      <svg className={common} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
        <path d="M12 3 4 7.5 12 12l8-4.5L12 3zM4 12.5 12 17l8-4.5M4 16.5 12 21l8-4.5" />
      </svg>
    );
  }
  if (rankKey === "stagesCompleted") {
    return (
      <svg className={common} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
        <rect x="4" y="5" width="16" height="14" rx="2" />
        <path d="m8 12 2.5 2.5L16 9" />
      </svg>
    );
  }
  if (rankKey === "hoursWorked") {
    return (
      <svg className={common} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
        <circle cx="12" cy="12" r="8" />
        <path d="M12 8v4.5l3 1.5" />
      </svg>
    );
  }
  if (rankKey === "deadlineSuccessRate") {
    return (
      <svg className={common} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
        <circle cx="12" cy="12" r="8" />
        <circle cx="12" cy="12" r="3" />
      </svg>
    );
  }
  if (rankKey === "backlogged") {
    return (
      <svg className={common} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
        <path d="M5 7h14M5 12h10M5 17h7" />
      </svg>
    );
  }
  return (
    <svg className={common} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
      <rect x="5" y="4" width="14" height="16" rx="2" />
      <path d="M8 9h8M8 13h8M8 17h5" />
    </svg>
  );
}

function FilterMenu({
  label,
  open,
  active = false,
  onToggle,
  children,
  wide = false,
}: {
  label: React.ReactNode;
  open: boolean;
  active?: boolean;
  onToggle: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  const highlighted = open || active;
  return (
    <div className="relative" data-menu>
      <button
        type="button"
        onClick={onToggle}
        className={`inline-flex h-11 items-center gap-2 rounded-xl border px-3 text-sm ${
          highlighted
            ? "border-emerald-400/70 bg-emerald-500/10 text-white"
            : "border-white/[0.1] bg-white/[0.03] text-slate-200 hover:bg-white/[0.06]"
        }`}
      >
        {label}
        <svg className="h-3.5 w-3.5 text-slate-400" viewBox="0 0 12 12" aria-hidden>
          <path fill="currentColor" d="M3 4.5 6 7.5 9 4.5" />
        </svg>
      </button>
      {open ? (
        <div
          className={`absolute right-0 z-40 mt-2 overflow-hidden rounded-xl border border-white/[0.1] bg-[#0d1118] py-1 shadow-2xl ${
            wide ? "min-w-[20rem]" : "min-w-[13.5rem]"
          }`}
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}

function MenuItem({
  active,
  onClick,
  children,
}: {
  active?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-sm ${
        active ? "bg-emerald-500/15 text-white" : "text-slate-300 hover:bg-white/[0.05]"
      }`}
    >
      <span className="flex min-w-0 items-center gap-2">{children}</span>
      {active ? (
        <svg className="h-4 w-4 shrink-0 text-emerald-300" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
          <path d="M7.6 13.2 4.4 10l-1.2 1.2 4.4 4.4 9.2-9.2L15.6 5z" />
        </svg>
      ) : null}
    </button>
  );
}

function Ring({ value, caption }: { value: number | null; caption: string }) {
  const pct = Math.max(0, Math.min(100, value ?? 0));
  const size = 118;
  const stroke = 9;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const dash = (pct / 100) * circumference;
  return (
    <div className="relative h-[118px] w-[118px] shrink-0">
      <svg viewBox={`0 0 ${size} ${size}`} className="h-full w-full -rotate-90">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="rgba(148,163,184,0.18)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={GREEN}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${dash} ${circumference}`}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">
        <div>
          <p className="text-2xl font-semibold leading-none text-white">{percent(value)}</p>
          <p className="mt-1.5 text-xs leading-none text-slate-300">{caption}</p>
        </div>
      </div>
    </div>
  );
}

function KpiIcon({ children }: { children: React.ReactNode }) {
  return (
    <span className="grid h-9 w-9 place-items-center rounded-lg bg-white/[0.04] text-slate-200 ring-1 ring-white/[0.06]">
      {children}
    </span>
  );
}

function KpiCard({
  icon,
  value,
  label,
  delta,
  fill,
}: {
  icon: React.ReactNode;
  value: string;
  label: string;
  delta: number | null;
  fill: number;
}) {
  const up = (delta ?? 0) >= 0;
  return (
    <article className="rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-3.5">
      <div className="flex items-start gap-3">
        <KpiIcon>{icon}</KpiIcon>
        <div className="min-w-0">
          <div className="flex items-baseline gap-2">
            <p className="text-[1.7rem] font-semibold tabular-nums leading-none text-white">{value}</p>
            {delta != null ? (
              <p className={`text-sm font-semibold ${up ? "text-emerald-400" : "text-red-400"}`}>
                {up ? "↑" : "↓"}
                {Math.abs(delta)}%
              </p>
            ) : null}
          </div>
          <p className="mt-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-300">{label}</p>
        </div>
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/[0.08]">
        <div className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, fill))}%`, backgroundColor: GREEN }} />
      </div>
    </article>
  );
}

function ResultBadge({ row }: { row: HistoryRow }) {
  if (row.outcome === "beaten") {
    return (
      <span className="inline-flex rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-300 ring-1 ring-emerald-400/40">
        Beaten ({hours(row.hoursAhead)})
      </span>
    );
  }
  if (row.outcome === "missed") {
    return (
      <span className="inline-flex rounded-full bg-red-500/15 px-2.5 py-1 text-xs font-semibold text-red-300 ring-1 ring-red-400/40">
        Missed
      </span>
    );
  }
  if (row.outcome === "none") {
    return (
      <span className="inline-flex rounded-full bg-white/[0.06] px-2.5 py-1 text-xs font-semibold text-slate-300 ring-1 ring-white/15">
        No deadline
      </span>
    );
  }
  return (
    <span className="inline-flex rounded-full bg-white/[0.06] px-2.5 py-1 text-xs font-semibold text-slate-200 ring-1 ring-white/15">
      Met
    </span>
  );
}

function MetricLine({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string | number;
}) {
  return (
    <div className="flex items-center justify-between gap-6">
      <dt className="flex items-center gap-2.5 text-sm text-slate-200">
        <span className="grid h-8 w-8 place-items-center rounded-lg bg-white/[0.05] text-slate-200 ring-1 ring-white/[0.08]">
          {icon}
        </span>
        {label}
      </dt>
      <dd className="text-base font-semibold tabular-nums text-white">{value}</dd>
    </div>
  );
}

export function AthletePerformanceClient() {
  const initial = periodRange("30d");
  const [period, setPeriod] = useState<Period>("30d");
  const [clientId, setClientId] = useState("");
  const [stage, setStage] = useState("");
  const [complexity, setComplexity] = useState("");
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [customFrom, setCustomFrom] = useState(initial.from);
  const [customTo, setCustomTo] = useState(initial.to);
  const [clients, setClients] = useState<ClientOption[]>([]);
  const [report, setReport] = useState<Report | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const [rankBy, setRankBy] = useState<RankKey>("logCompliance");
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useOutsideClose(openMenu != null, () => setOpenMenu(null));

  useEffect(() => {
    fetch("/api/ops/clients")
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((json) => {
        const list = (json.clients || []) as ClientOption[];
        setClients(
          [...list]
            .map((client) => ({
              id: client.id,
              name: client.name,
              logoUrl: client.logoUrl ?? null,
              logoBgColor: client.logoBgColor ?? null,
              logoTextTone: client.logoTextTone ?? null,
            }))
            .sort((a, b) => a.name.localeCompare(b.name))
        );
      })
      .catch(() => setClients([]));
  }, []);

  useEffect(() => {
    const params = new URLSearchParams();
    if (clientId) params.set("clientId", clientId);
    if (stage) params.set("stage", stage);
    if (complexity) params.set("complexity", complexity);
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    const query = params.toString();
    let cancelled = false;
    setSelectedId("");
    setLoading(true);
    setError("");
    fetch(`/api/ops/performance${query ? `?${query}` : ""}`)
      .then(async (res) => {
        if (!res.ok) throw new Error("Could not load athlete performance");
        return res.json() as Promise<Report>;
      })
      .then((json) => {
        if (cancelled) return;
        setReport(json);
        setSelectedId((current) =>
          json.athletes.some((athlete) => athlete.athleteId === current) ? current : ""
        );
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Could not load athlete performance");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [clientId, stage, complexity, from, to]);

  const ranked = useMemo(() => {
    const rows = [...(report?.athletes ?? [])];
    rows.sort(
      (a, b) =>
        rankValue(b, rankBy) - rankValue(a, rankBy) ||
        (b.hoursSaved ?? -1) - (a.hoursSaved ?? -1) ||
        a.athleteName.localeCompare(b.athleteName)
    );
    return rows.map((athlete, index) => ({ ...athlete, rank: index + 1 }));
  }, [report, rankBy]);

  const selected = ranked.find((athlete) => athlete.athleteId === selectedId) ?? ranked[0] ?? null;
  const team = report?.team;
  const previous = report?.previousTeam ?? null;
  const periodLabel = PERIODS.find((item) => item.value === period)?.label ?? "Last 30 days";
  const selectedClient = clients.find((client) => client.id === clientId) ?? null;
  const clientLabel = selectedClient?.name ?? "All clients";
  const stageLabel =
    OPS_PROJECT_STAGE_OPTIONS.find((option) => option.value === stage)?.label ??
    (stage === "custom" ? "Custom package" : "All stages");
  const complexityLabel = complexity
    ? COMPLEXITY_LABELS[complexity as OpsProjectComplexity]
    : "All complexities";

  function choosePeriod(next: Period) {
    if (next === "custom") {
      setPeriod("custom");
      setCustomFrom(from || periodRange("30d").from);
      setCustomTo(to || periodRange("30d").to);
      return;
    }
    const range = periodRange(next);
    setPeriod(next);
    setFrom(range.from);
    setTo(range.to);
    setOpenMenu(null);
  }

  function applyCustomRange() {
    if (!customFrom || !customTo) return;
    const start = customFrom <= customTo ? customFrom : customTo;
    const end = customFrom <= customTo ? customTo : customFrom;
    setPeriod("custom");
    setCustomFrom(start);
    setCustomTo(end);
    setFrom(start);
    setTo(end);
    setOpenMenu(null);
  }

  const submitted = selected ? selected.logsOnTime + selected.logsBacklogged : 0;
  const sameDayPoints = selected?.logsOnTime ?? 0;
  const backlogPoints = -(selected?.logsBacklogged ?? 0);
  const beatenPoints = selected?.deadlinesBeaten ?? 0;
  const missedPoints = -(selected?.deadlinesMissed ?? 0);
  const netPoints = sameDayPoints + backlogPoints + beatenPoints + missedPoints;

  function fillFor(current: number | null, prior: number | null, asPercent = false): number {
    if (current == null) return 0;
    if (asPercent) return current;
    const ceiling = Math.max(current, prior ?? 0, 1);
    return (current / ceiling) * 100;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
        <h1 className="shrink-0 whitespace-nowrap text-2xl font-semibold tracking-tight text-white">Athlete performance</h1>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <FilterMenu
            wide
            open={openMenu === "period"}
            onToggle={() => setOpenMenu((current) => (current === "period" ? null : "period"))}
            label={
              <>
                <svg className="h-4 w-4 text-slate-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
                  <rect x="4" y="5" width="16" height="15" rx="2" />
                  <path d="M8 3v4M16 3v4M4 10h16" />
                </svg>
                {period === "custom" && from && to ? `${shortDay(from)} – ${shortDay(to)}` : periodLabel}
              </>
            }
          >
            {PERIODS.map((item) => (
              <MenuItem key={item.value} active={period === item.value} onClick={() => choosePeriod(item.value)}>
                {item.label}
              </MenuItem>
            ))}
            {period === "custom" || openMenu === "period" ? (
              <div className="space-y-2 border-t border-white/[0.08] px-3 py-3">
                <div className="grid grid-cols-2 gap-2">
                  <label className="block text-xs text-slate-400">
                    From
                    <input
                      type="date"
                      value={customFrom}
                      onChange={(event) => {
                        setPeriod("custom");
                        setCustomFrom(event.target.value);
                      }}
                      className="mt-1 w-full rounded-lg border border-white/[0.1] bg-white/[0.04] px-2 py-1.5 text-sm text-white"
                    />
                  </label>
                  <label className="block text-xs text-slate-400">
                    To
                    <input
                      type="date"
                      value={customTo}
                      onChange={(event) => {
                        setPeriod("custom");
                        setCustomTo(event.target.value);
                      }}
                      className="mt-1 w-full rounded-lg border border-white/[0.1] bg-white/[0.04] px-2 py-1.5 text-sm text-white"
                    />
                  </label>
                </div>
                <button
                  type="button"
                  onClick={applyCustomRange}
                  className="w-full rounded-lg bg-emerald-500 px-3 py-1.5 text-sm font-semibold text-slate-950"
                >
                  Apply
                </button>
              </div>
            ) : null}
          </FilterMenu>

          <FilterMenu
            wide
            open={openMenu === "client"}
            onToggle={() => setOpenMenu((current) => (current === "client" ? null : "client"))}
            label={
              <>
                {selectedClient ? (
                  <ClientAvatar
                    name={selectedClient.name}
                    logoUrl={selectedClient.logoUrl}
                    backgroundColor={selectedClient.logoBgColor}
                    textTone={asAvatarTextTone(selectedClient.logoTextTone)}
                    size={22}
                  />
                ) : (
                  <svg className="h-4 w-4 text-slate-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
                    <circle cx="9" cy="8" r="3" />
                    <path d="M3.5 19c.6-3 2.7-4.5 5.5-4.5S14 16 14.5 19" />
                    <circle cx="17" cy="9" r="2.2" />
                    <path d="M16 14.6c2 .3 3.5 1.5 4 3.4" />
                  </svg>
                )}
                {clientLabel}
              </>
            }
          >
            <MenuItem
              active={!clientId}
              onClick={() => {
                setClientId("");
                setOpenMenu(null);
              }}
            >
              All clients
            </MenuItem>
            {clients.map((client) => (
              <MenuItem
                key={client.id}
                active={clientId === client.id}
                onClick={() => {
                  setClientId(client.id);
                  setOpenMenu(null);
                }}
              >
                <ClientAvatar
                  name={client.name}
                  logoUrl={client.logoUrl}
                  backgroundColor={client.logoBgColor}
                  textTone={asAvatarTextTone(client.logoTextTone)}
                  size={22}
                />
                {client.name}
              </MenuItem>
            ))}
          </FilterMenu>

          <FilterMenu
            wide
            open={openMenu === "stage"}
            onToggle={() => setOpenMenu((current) => (current === "stage" ? null : "stage"))}
            label={
              <>
                <svg className="h-4 w-4 text-slate-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
                  <path d="M12 3 4 7.5 12 12l8-4.5L12 3z" />
                  <path d="M4 12.5 12 17l8-4.5" />
                  <path d="M4 16.5 12 21l8-4.5" />
                </svg>
                {stage ? shortStage(stageLabel) : "All stages"}
              </>
            }
          >
            <MenuItem
              active={!stage}
              onClick={() => {
                setStage("");
                setOpenMenu(null);
              }}
            >
              All stages
            </MenuItem>
            {OPS_PROJECT_STAGE_OPTIONS.map((option) => (
              <MenuItem
                key={option.value}
                active={stage === option.value}
                onClick={() => {
                  setStage(option.value as OpsProjectPhase);
                  setOpenMenu(null);
                }}
              >
                <StageBadge label={option.label} />
                <span className="whitespace-nowrap">{option.label}</span>
              </MenuItem>
            ))}
            <MenuItem
              active={stage === "custom"}
              onClick={() => {
                setStage("custom");
                setOpenMenu(null);
              }}
            >
              <StageBadge label="Custom package" />
              Custom package
            </MenuItem>
          </FilterMenu>

          <FilterMenu
            open={openMenu === "complexity"}
            onToggle={() => setOpenMenu((current) => (current === "complexity" ? null : "complexity"))}
            label={
              <>
                <svg className="h-4 w-4 text-slate-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
                  <path d="M4 7h16M7 12h10M10 17h4" />
                </svg>
                {complexity ? (
                  <ComplexityBadge value={complexity} label={complexityLabel} size="md" />
                ) : (
                  "All complexities"
                )}
              </>
            }
          >
            <MenuItem
              active={!complexity}
              onClick={() => {
                setComplexity("");
                setOpenMenu(null);
              }}
            >
              <ComplexityBadge value="" label="All complexities" size="md" />
            </MenuItem>
            {(Object.keys(COMPLEXITY_LABELS) as OpsProjectComplexity[]).map((key) => (
              <MenuItem
                key={key}
                active={complexity === key}
                onClick={() => {
                  setComplexity(key);
                  setOpenMenu(null);
                }}
              >
                <ComplexityBadge value={key} label={COMPLEXITY_LABELS[key]} size="md" />
              </MenuItem>
            ))}
          </FilterMenu>

          <FilterMenu
            wide
            active={Boolean(selected)}
            open={openMenu === "athlete"}
            onToggle={() => setOpenMenu((current) => (current === "athlete" ? null : "athlete"))}
            label={
              selected ? (
                <>
                  <AthleteAvatar
                    name={selected.athleteName}
                    photoUrl={selected.profilePhotoUrl}
                    backgroundColor={selected.profilePhotoBgColor}
                    textTone={asAvatarTextTone(selected.profilePhotoTextTone)}
                    size={22}
                  />
                  {selected.athleteName}
                </>
              ) : (
                "Athlete"
              )
            }
          >
            {ranked.map((athlete) => (
              <MenuItem
                key={athlete.athleteId}
                active={athlete.athleteId === selected?.athleteId}
                onClick={() => {
                  setSelectedId(athlete.athleteId);
                  setOpenMenu(null);
                }}
              >
                <AthleteAvatar
                  name={athlete.athleteName}
                  photoUrl={athlete.profilePhotoUrl}
                  backgroundColor={athlete.profilePhotoBgColor}
                  textTone={asAvatarTextTone(athlete.profilePhotoTextTone)}
                  size={22}
                />
                {athlete.athleteName}
              </MenuItem>
            ))}
          </FilterMenu>
        </div>
      </div>

      {error ? <p className="text-sm text-red-300">{error}</p> : null}
      {loading ? <p className="text-sm text-slate-400">{report ? "Updating…" : "Loading performance…"}</p> : null}

      <section>
        <div className="mb-3 flex items-baseline gap-2">
          <h2 className="text-base font-semibold tracking-tight text-white">Team overview</h2>
          {previous ? (
            <p className="text-sm text-slate-400">
              vs previous {period === "30d" ? "30 days" : period === "7d" ? "7 days" : "period"}
            </p>
          ) : null}
        </div>
        <div className="grid grid-cols-2 gap-2 xl:grid-cols-6">
          <KpiCard
            label="Projects"
            value={num(team?.projects ?? null)}
            delta={deltaPercent(team?.projects ?? null, previous?.projects ?? null)}
            fill={fillFor(team?.projects ?? null, previous?.projects ?? null)}
            icon={
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
                <path d="M12 3 4 7.5 12 12l8-4.5L12 3zM4 12.5 12 17l8-4.5M4 16.5 12 21l8-4.5" />
              </svg>
            }
          />
          <KpiCard
            label="Stages completed"
            value={num(team?.stagesCompleted ?? null)}
            delta={deltaPercent(team?.stagesCompleted ?? null, previous?.stagesCompleted ?? null)}
            fill={fillFor(team?.stagesCompleted ?? null, previous?.stagesCompleted ?? null)}
            icon={
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
                <rect x="4" y="5" width="16" height="14" rx="2" />
                <path d="m8 12 2.5 2.5L16 9" />
              </svg>
            }
          />
          <KpiCard
            label="Worked"
            value={hours(team?.hoursWorked ?? null)}
            delta={deltaPercent(team?.hoursWorked ?? null, previous?.hoursWorked ?? null)}
            fill={fillFor(team?.hoursWorked ?? null, previous?.hoursWorked ?? null)}
            icon={
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
                <circle cx="12" cy="12" r="8" />
                <path d="M12 8v4.5l3 1.5" />
              </svg>
            }
          />
          <KpiCard
            label="Saved"
            value={hours(team?.hoursSaved ?? null)}
            delta={deltaPercent(team?.hoursSaved ?? null, previous?.hoursSaved ?? null)}
            fill={fillFor(team?.hoursSaved ?? null, previous?.hoursSaved ?? null)}
            icon={
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
                <path d="M13 3 5 14h6l-1 7 8-11h-6l1-7z" />
              </svg>
            }
          />
          <KpiCard
            label="Deadline success"
            value={percent(team?.deadlineSuccess ?? null)}
            delta={deltaPercent(team?.deadlineSuccess ?? null, previous?.deadlineSuccess ?? null)}
            fill={fillFor(team?.deadlineSuccess ?? null, previous?.deadlineSuccess ?? null, true)}
            icon={
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
                <circle cx="12" cy="12" r="8" />
                <circle cx="12" cy="12" r="3" />
              </svg>
            }
          />
          <KpiCard
            label="Log compliance"
            value={percent(team?.logCompliance ?? null)}
            delta={deltaPercent(team?.logCompliance ?? null, previous?.logCompliance ?? null)}
            fill={fillFor(team?.logCompliance ?? null, previous?.logCompliance ?? null, true)}
            icon={
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
                <rect x="5" y="4" width="14" height="16" rx="2" />
                <path d="M8 9h8M8 13h8M8 17h5" />
              </svg>
            }
          />
        </div>
      </section>

      <section className="rounded-2xl border border-white/[0.08] bg-white/[0.02]">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
          <h2 className="text-base font-semibold tracking-tight text-white">Team leaderboard</h2>
          <div className="relative" data-menu>
            <button
              type="button"
              onClick={() => setOpenMenu((current) => (current === "rank" ? null : "rank"))}
              className="inline-flex items-center gap-2 rounded-lg border border-white/[0.1] bg-white/[0.03] px-3 py-2 text-sm text-slate-100"
            >
              <RankIcon rankKey={rankBy} />
              Rank by: {RANK_OPTIONS.find((item) => item.value === rankBy)?.label}
              <svg className="h-3 w-3 text-slate-400" viewBox="0 0 12 12" aria-hidden>
                <path fill="currentColor" d="M3 4.5 6 7.5 9 4.5" />
              </svg>
            </button>
            {openMenu === "rank" ? (
              <div className="absolute right-0 z-40 mt-2 max-h-80 min-w-[18rem] overflow-y-auto rounded-xl border border-white/[0.1] bg-[#0d1118] py-1 shadow-2xl">
                {RANK_OPTIONS.map((item) => (
                  <MenuItem
                    key={item.value}
                    active={rankBy === item.value}
                    onClick={() => {
                      setRankBy(item.value);
                      setOpenMenu(null);
                    }}
                  >
                    <RankIcon rankKey={item.value} />
                    {item.label}
                  </MenuItem>
                ))}
              </div>
            ) : null}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-[15px]">
            <thead className="text-xs uppercase tracking-wider text-slate-300">
              <tr>
                <th className="px-4 py-2.5 font-semibold">#</th>
                <th className="px-3 py-2.5 font-semibold">Athlete</th>
                <th className="px-3 py-2.5 font-semibold">Projects</th>
                <th className="px-3 py-2.5 font-semibold">Stages</th>
                <th className="px-3 py-2.5 font-semibold">Worked</th>
                <th className="px-3 py-2.5 font-semibold">Hours saved / ahead</th>
                <th className="px-3 py-2.5 font-semibold">Beaten / met / missed</th>
                <th className="px-3 py-2.5 font-semibold">Backlogged sessions</th>
                <th className="px-4 py-2.5 font-semibold">Log compliance</th>
              </tr>
            </thead>
            <tbody>
              {ranked.map((athlete) => {
                const active = athlete.athleteId === selected?.athleteId;
                return (
                  <tr
                    key={athlete.athleteId}
                    className={`cursor-pointer border-t border-white/[0.06] ${
                      active ? "bg-emerald-500/15" : "hover:bg-white/[0.03]"
                    }`}
                    onClick={() => setSelectedId(athlete.athleteId)}
                  >
                    <td className="px-4 py-3 tabular-nums text-slate-300">{athlete.rank}</td>
                    <td className="px-3 py-3">
                      <span className="flex items-center gap-2.5">
                        <AthleteAvatar
                          name={athlete.athleteName}
                          photoUrl={athlete.profilePhotoUrl}
                          backgroundColor={athlete.profilePhotoBgColor}
                          textTone={asAvatarTextTone(athlete.profilePhotoTextTone)}
                          size={30}
                        />
                        <span className="whitespace-nowrap font-medium text-white">{athlete.athleteName}</span>
                      </span>
                    </td>
                    <td className="px-3 py-3 tabular-nums text-white">{athlete.projectsCompleted}</td>
                    <td className="px-3 py-3 tabular-nums text-white">{athlete.stagesCompleted}</td>
                    <td className="px-3 py-3 tabular-nums text-white">{hours(athlete.hoursWorked)}</td>
                    <td className="px-3 py-3 tabular-nums text-white">{hours(athlete.hoursSaved)}</td>
                    <td className="px-3 py-3 tabular-nums text-white">
                      {athlete.deadlinesBeaten} / {athlete.deadlinesMet} / {athlete.deadlinesMissed}
                    </td>
                    <td className="px-3 py-3 tabular-nums text-white">{athlete.logsBacklogged}</td>
                    <td className="px-4 py-3 tabular-nums font-medium text-white">{percent(athlete.logCompliance)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {report && ranked.length === 0 ? (
            <p className="px-4 py-6 text-sm text-slate-500">No athletes match these filters.</p>
          ) : null}
        </div>
      </section>

      {selected ? (
        <>
          <section className="flex flex-wrap items-center gap-x-0 gap-y-4 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-5 py-4">
            <div className="flex min-w-[14rem] items-center gap-3 pr-5">
              <AthleteAvatar
                name={selected.athleteName}
                photoUrl={selected.profilePhotoUrl}
                backgroundColor={selected.profilePhotoBgColor}
                textTone={asAvatarTextTone(selected.profilePhotoTextTone)}
                size={52}
              />
              <div>
                <p className="text-xl font-semibold text-white">{selected.athleteName}</p>
                <span className="mt-1 inline-flex rounded-md bg-emerald-500/15 px-2 py-0.5 text-xs font-semibold text-emerald-200 ring-1 ring-emerald-400/30">
                  #{selected.rank}
                </span>
              </div>
            </div>
            {(
              [
                ["Projects", String(selected.projectsCompleted)],
                ["Packs", String(selected.stagesCompleted)],
                ["Hours worked", hours(selected.hoursWorked)],
                ["Hours saved", hours(selected.hoursSaved)],
                ["Deadline success", percent(selected.deadlineSuccessRate)],
                ["Log compliance", percent(selected.logCompliance)],
              ] as Array<[string, string]>
            ).map(([label, value]) => (
              <div key={label} className="min-w-[7.5rem] flex-1 border-l border-white/[0.08] px-5">
                <p className="text-2xl font-semibold tabular-nums text-white">{value}</p>
                <p className="mt-1 text-sm text-slate-300">{label}</p>
              </div>
            ))}
          </section>

          <div className="grid gap-3 xl:grid-cols-[minmax(0,1.15fr)_minmax(18rem,0.9fr)_minmax(18rem,0.9fr)]">
            <section className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-5">
              <h2 className="text-base font-semibold text-white">Pack performance</h2>
              {selected.packs.length === 0 ? (
                <p className="mt-4 text-sm text-slate-400">No finished packs in this view.</p>
              ) : (
                <div className="mt-3 overflow-x-auto">
                  <table className="min-w-full text-left text-[15px]">
                    <thead className="text-xs uppercase tracking-wider text-slate-300">
                      <tr>
                        <th className="py-2 pr-3 font-semibold">Stage</th>
                        <th className="px-2 py-2 font-semibold">Complexity</th>
                        <th className="px-2 py-2 font-semibold">Packs</th>
                        <th className="px-2 py-2 font-semibold">Avg worked</th>
                        <th className="px-2 py-2 font-semibold">Avg turnaround</th>
                        <th className="py-2 pl-2 font-semibold">Hours saved</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selected.packs.map((row) => (
                        <tr key={`${row.stageLabel}-${row.complexity}`} className="border-t border-white/[0.06]">
                          <td className="py-3 pr-3">
                            <StageBadge label={row.stageLabel} />
                          </td>
                          <td className="px-2 py-3">
                            <ComplexityBadge value={row.complexity} label={row.complexityLabel} size="md" />
                          </td>
                          <td className="px-2 py-3 tabular-nums text-white">{row.packs}</td>
                          <td className="px-2 py-3 tabular-nums text-white">{hours(row.averageHours)}</td>
                          <td className="px-2 py-3 tabular-nums text-white">
                            {row.averageTurnaroundDays == null ? "—" : `${num(row.averageTurnaroundDays)} days`}
                          </td>
                          <td className="py-3 pl-2 tabular-nums font-semibold" style={{ color: GREEN }}>
                            {hours(row.hoursSaved)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-5">
              <h2 className="text-base font-semibold text-white">Deadline performance</h2>
              <div className="mt-5 flex items-center justify-between gap-4">
                <dl className="min-w-0 flex-1 space-y-3">
                  <MetricLine
                    label="Total deadlines"
                    value={selected.deadlinesMet + selected.deadlinesBeaten + selected.deadlinesMissed}
                    icon={
                      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
                        <circle cx="12" cy="12" r="8" />
                        <circle cx="12" cy="12" r="3" />
                      </svg>
                    }
                  />
                  <MetricLine
                    label="Beaten"
                    value={selected.deadlinesBeaten}
                    icon={
                      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
                        <path d="M5 12h14M13 6l6 6-6 6" />
                      </svg>
                    }
                  />
                  <MetricLine
                    label="Met"
                    value={selected.deadlinesMet}
                    icon={
                      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
                        <path d="m6 12 4 4 8-8" />
                      </svg>
                    }
                  />
                  <MetricLine
                    label="Missed"
                    value={selected.deadlinesMissed}
                    icon={
                      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
                        <path d="M7 7l10 10M17 7 7 17" />
                      </svg>
                    }
                  />
                </dl>
                <Ring value={selected.deadlineSuccessRate} caption="Success rate" />
              </div>
            </section>

            <section className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-5">
              <h2 className="text-base font-semibold text-white">Daily log performance</h2>
              <div className="mt-5 flex items-center justify-between gap-4">
                <dl className="min-w-0 flex-1 space-y-3">
                  <MetricLine
                    label="Submitted sessions"
                    value={submitted}
                    icon={
                      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
                        <rect x="5" y="4" width="14" height="16" rx="2" />
                        <path d="M8 9h8M8 13h8M8 17h5" />
                      </svg>
                    }
                  />
                  <MetricLine
                    label="Same day"
                    value={selected.logsOnTime}
                    icon={
                      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
                        <circle cx="12" cy="12" r="8" />
                        <path d="M12 8v4.5l3 1.5" />
                      </svg>
                    }
                  />
                  <MetricLine
                    label="Backlogged"
                    value={selected.logsBacklogged}
                    icon={
                      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
                        <path d="M5 7h14M5 12h10M5 17h7" />
                      </svg>
                    }
                  />
                </dl>
                <Ring value={selected.logCompliance} caption="Compliance" />
              </div>
            </section>
          </div>

          <section className="rounded-2xl border border-white/[0.08] bg-white/[0.02] px-5 py-4">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
              <h2 className="flex items-center gap-2 text-base font-semibold text-white">
                Performance points
                <span
                  className="grid h-5 w-5 place-items-center rounded-full text-xs text-slate-300 ring-1 ring-white/20"
                  title="Same-day logs and beaten deadlines add a point. Backlogged logs and missed deadlines subtract a point."
                >
                  i
                </span>
              </h2>
              {(
                [
                  ["Same-day logs", sameDayPoints],
                  ["Backlogged logs", backlogPoints],
                  ["Beaten deadlines", beatenPoints],
                  ["Missed deadlines", missedPoints],
                ] as Array<[string, number]>
              ).map(([label, value]) => (
                <div key={label} className="flex items-baseline gap-2 border-l border-white/[0.08] pl-5">
                  <span className="text-sm text-slate-300">{label}</span>
                  <span
                    className={`text-lg font-semibold tabular-nums ${
                      value > 0 ? "text-emerald-300" : value < 0 ? "text-red-300" : "text-slate-200"
                    }`}
                  >
                    {value > 0 ? `+${value}` : value}
                  </span>
                </div>
              ))}
              <div className="ml-auto flex items-baseline gap-2">
                <span className="text-sm text-slate-300">Net</span>
                <span className="text-2xl font-semibold tabular-nums text-white">{netPoints}</span>
              </div>
            </div>
          </section>

          <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.02]">
            <h2 className="px-5 py-3.5 text-base font-semibold text-white">Recent pack history</h2>
            {selected.history.length === 0 ? (
              <p className="px-5 pb-4 text-sm text-slate-400">No finished packs in this view.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full text-left text-[15px]">
                  <thead className="text-xs uppercase tracking-wider text-slate-300">
                    <tr>
                      <th className="px-5 py-2.5 font-semibold">Project</th>
                      <th className="px-3 py-2.5 font-semibold">Client</th>
                      <th className="px-3 py-2.5 font-semibold">Stage</th>
                      <th className="px-3 py-2.5 font-semibold">Complexity</th>
                      <th className="px-3 py-2.5 font-semibold">Worked</th>
                      <th className="px-3 py-2.5 font-semibold">Deadline</th>
                      <th className="px-3 py-2.5 font-semibold">Completed</th>
                      <th className="px-3 py-2.5 font-semibold">Hours ahead</th>
                      <th className="px-5 py-2.5 font-semibold">Result</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selected.history.map((row) => (
                      <tr key={row.projectId} className="border-t border-white/[0.06]">
                        <td className="px-5 py-3 text-white">{row.name}</td>
                        <td className="px-3 py-3 text-slate-100">
                          <span className="flex items-center gap-2">
                            <ClientAvatar
                              name={row.clientName}
                              logoUrl={row.clientLogoUrl}
                              backgroundColor={row.clientLogoBgColor}
                              textTone={asAvatarTextTone(row.clientLogoTextTone)}
                              size={22}
                            />
                            {row.clientName}
                          </span>
                        </td>
                        <td className="px-3 py-3">
                          <StageBadge label={row.stageLabel} />
                        </td>
                        <td className="px-3 py-3">
                          <ComplexityBadge value={row.complexity} label={row.complexityLabel} size="md" />
                        </td>
                        <td className="px-3 py-3 tabular-nums text-white">{hours(row.workedHours)}</td>
                        <td className="px-3 py-3 text-slate-200">{formatStamp(row.dueAt)}</td>
                        <td className="px-3 py-3 text-slate-200">{formatStamp(row.completedAt)}</td>
                        <td className="px-3 py-3 tabular-nums text-white">{hours(row.hoursAhead)}</td>
                        <td className="px-5 py-3">
                          <ResultBadge row={row} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
