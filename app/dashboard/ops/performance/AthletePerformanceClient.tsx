"use client";

import { useEffect, useMemo, useState } from "react";
import type { OpsProjectComplexity, OpsProjectPhase } from "@prisma/client";
import { AthleteAvatar } from "@/components/ops/AthleteAvatar";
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
  hoursSaved: number;
};

type HistoryRow = {
  projectId: string;
  name: string;
  clientName: string;
  stageLabel: string;
  complexity: string;
  complexityLabel: string;
  workedHours: number;
  dueAt: string | null;
  completedAt: string | null;
  hoursAhead: number;
  outcome: "met" | "beaten" | "missed";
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
  hoursSaved: number;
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
  hoursSaved: number;
  deadlineSuccess: number | null;
  logCompliance: number | null;
};

type Report = {
  athletes: AthleteRow[];
  team: TeamOverview;
  previousTeam: TeamOverview | null;
};

type Period = "30d" | "month" | "all";
type RankKey =
  | "logCompliance"
  | "hoursSaved"
  | "projectsCompleted"
  | "stagesCompleted"
  | "hoursWorked"
  | "deadlineSuccessRate"
  | "backlogged";

const PERIODS: Array<{ value: Period; label: string }> = [
  { value: "30d", label: "Last 30 days" },
  { value: "month", label: "This month" },
  { value: "all", label: "All history" },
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

function isoDate(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function periodRange(period: Period): { from: string; to: string } {
  const today = new Date();
  const to = isoDate(today);
  if (period === "all") return { from: "", to: "" };
  if (period === "month") return { from: `${to.slice(0, 8)}01`, to };
  const from = new Date(today);
  from.setDate(from.getDate() - 29);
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

function FilterMenu({
  label,
  open,
  onToggle,
  children,
  wide = false,
}: {
  label: React.ReactNode;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <div className="relative" data-menu>
      <button
        type="button"
        onClick={onToggle}
        className={`inline-flex h-10 items-center gap-2 rounded-xl border px-3 text-sm ${
          open
            ? "border-brand-400/70 bg-brand-500/10 text-white"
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
          className={`absolute right-0 z-30 mt-2 overflow-hidden rounded-xl border border-white/[0.1] bg-[#0d1118] py-1 shadow-2xl ${
            wide ? "min-w-[16rem]" : "min-w-[12.5rem]"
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
      className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm ${
        active ? "bg-brand-500/15 text-white" : "text-slate-300 hover:bg-white/[0.05]"
      }`}
    >
      <span className="flex min-w-0 items-center gap-2">{children}</span>
      {active ? (
        <svg className="h-4 w-4 shrink-0 text-brand-300" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
          <path d="M7.6 13.2 4.4 10l-1.2 1.2 4.4 4.4 9.2-9.2L15.6 5z" />
        </svg>
      ) : null}
    </button>
  );
}

function Ring({ value, caption }: { value: number | null; caption: string }) {
  const pct = Math.max(0, Math.min(100, value ?? 0));
  const size = 92;
  const stroke = 8;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const dash = (pct / 100) * circumference;
  return (
    <div className="relative h-[92px] w-[92px] shrink-0">
      <svg viewBox={`0 0 ${size} ${size}`} className="h-full w-full -rotate-90">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="rgba(148,163,184,0.18)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#22c55e"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${dash} ${circumference}`}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">
        <div>
          <p className="text-lg font-semibold leading-none text-white">{percent(value)}</p>
          <p className="mt-1 text-[10px] leading-none text-slate-400">{caption}</p>
        </div>
      </div>
    </div>
  );
}

function KpiIcon({ children }: { children: React.ReactNode }) {
  return (
    <span className="grid h-8 w-8 place-items-center rounded-lg bg-white/[0.04] text-slate-300 ring-1 ring-white/[0.06]">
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
    <article className="rounded-2xl border border-white/[0.08] bg-white/[0.03] px-3.5 py-3">
      <div className="flex items-start gap-2.5">
        <KpiIcon>{icon}</KpiIcon>
        <div className="min-w-0">
          <div className="flex items-baseline gap-2">
            <p className="text-2xl font-semibold tabular-nums leading-none text-white">{value}</p>
            {delta != null ? (
              <p className={`text-xs font-semibold ${up ? "text-emerald-400" : "text-red-400"}`}>
                {up ? "↑" : "↓"}
                {Math.abs(delta)}%
              </p>
            ) : null}
          </div>
          <p className="mt-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">{label}</p>
        </div>
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/[0.08]">
        <div className="h-full rounded-full bg-emerald-400" style={{ width: `${Math.max(0, Math.min(100, fill))}%` }} />
      </div>
    </article>
  );
}

function ResultBadge({ row }: { row: HistoryRow }) {
  if (row.outcome === "beaten") {
    return (
      <span className="inline-flex rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300 ring-1 ring-emerald-400/40">
        Beaten ({hours(row.hoursAhead)})
      </span>
    );
  }
  if (row.outcome === "missed") {
    return (
      <span className="inline-flex rounded-full bg-red-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-red-300 ring-1 ring-red-400/40">
        Missed
      </span>
    );
  }
  return (
    <span className="inline-flex rounded-full bg-white/[0.06] px-2.5 py-0.5 text-[11px] font-semibold text-slate-300 ring-1 ring-white/15">
      Met
    </span>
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
  const [clients, setClients] = useState<Array<{ id: string; name: string }>>([]);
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
        const list = (json.clients || []) as Array<{ id: string; name: string }>;
        setClients([...list].sort((a, b) => a.name.localeCompare(b.name)));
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
        b.hoursSaved - a.hoursSaved ||
        a.athleteName.localeCompare(b.athleteName)
    );
    return rows.map((athlete, index) => ({ ...athlete, rank: index + 1 }));
  }, [report, rankBy]);

  const selected = ranked.find((athlete) => athlete.athleteId === selectedId) ?? ranked[0] ?? null;
  const team = report?.team;
  const previous = report?.previousTeam ?? null;
  const periodLabel = PERIODS.find((item) => item.value === period)?.label ?? "Last 30 days";
  const clientLabel = clients.find((client) => client.id === clientId)?.name ?? "All clients";
  const stageLabel =
    OPS_PROJECT_STAGE_OPTIONS.find((option) => option.value === stage)?.label ??
    (stage === "custom" ? "Custom package" : "All stages");
  const complexityLabel = complexity
    ? COMPLEXITY_LABELS[complexity as OpsProjectComplexity]
    : "All complexities";

  function choosePeriod(next: Period) {
    const range = periodRange(next);
    setPeriod(next);
    setFrom(range.from);
    setTo(range.to);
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
    <div className="space-y-4">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
        <h1 className="text-2xl font-semibold tracking-tight text-white">Athlete performance</h1>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <FilterMenu
            open={openMenu === "period"}
            onToggle={() => setOpenMenu((current) => (current === "period" ? null : "period"))}
            label={
              <>
                <svg className="h-4 w-4 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
                  <rect x="4" y="5" width="16" height="15" rx="2" />
                  <path d="M8 3v4M16 3v4M4 10h16" />
                </svg>
                {periodLabel}
              </>
            }
          >
            {PERIODS.map((item) => (
              <MenuItem key={item.value} active={period === item.value} onClick={() => choosePeriod(item.value)}>
                {item.label}
              </MenuItem>
            ))}
          </FilterMenu>

          <FilterMenu
            open={openMenu === "client"}
            onToggle={() => setOpenMenu((current) => (current === "client" ? null : "client"))}
            label={
              <>
                <svg className="h-4 w-4 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
                  <circle cx="9" cy="8" r="3" />
                  <path d="M3.5 19c.6-3 2.7-4.5 5.5-4.5S14 16 14.5 19" />
                  <circle cx="17" cy="9" r="2.2" />
                  <path d="M16 14.6c2 .3 3.5 1.5 4 3.4" />
                </svg>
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
                {client.name}
              </MenuItem>
            ))}
          </FilterMenu>

          <FilterMenu
            open={openMenu === "stage"}
            onToggle={() => setOpenMenu((current) => (current === "stage" ? null : "stage"))}
            label={
              <>
                <svg className="h-4 w-4 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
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
                {option.label}
              </MenuItem>
            ))}
            <MenuItem
              active={stage === "custom"}
              onClick={() => {
                setStage("custom");
                setOpenMenu(null);
              }}
            >
              Custom package
            </MenuItem>
          </FilterMenu>

          <FilterMenu
            open={openMenu === "complexity"}
            onToggle={() => setOpenMenu((current) => (current === "complexity" ? null : "complexity"))}
            label={
              <>
                <svg className="h-4 w-4 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
                  <path d="M4 7h16M7 12h10M10 17h4" />
                </svg>
                {complexity ? <ComplexityBadge value={complexity} label={complexityLabel} /> : "All complexities"}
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
              <ComplexityBadge value="" label="All complexities" />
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
                <ComplexityBadge value={key} label={COMPLEXITY_LABELS[key]} />
                <span className="text-slate-400">{COMPLEXITY_LABELS[key]}</span>
              </MenuItem>
            ))}
          </FilterMenu>

          <FilterMenu
            wide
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
        <div className="mb-2 flex items-baseline gap-2">
          <h2 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Team overview</h2>
          {previous ? (
            <p className="text-xs text-slate-500">
              vs previous {period === "30d" ? "30 days" : "period"}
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

      <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.02]">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <h2 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Team leaderboard</h2>
          <div className="relative" data-menu>
            <button
              type="button"
              onClick={() => setOpenMenu((current) => (current === "rank" ? null : "rank"))}
              className="inline-flex items-center gap-2 rounded-lg border border-white/[0.1] bg-white/[0.03] px-3 py-1.5 text-xs text-slate-200"
            >
              Rank by: {RANK_OPTIONS.find((item) => item.value === rankBy)?.label}
              <svg className="h-3 w-3 text-slate-400" viewBox="0 0 12 12" aria-hidden>
                <path fill="currentColor" d="M3 4.5 6 7.5 9 4.5" />
              </svg>
            </button>
            {openMenu === "rank" ? (
              <div className="absolute right-0 z-30 mt-2 max-h-72 min-w-[16rem] overflow-y-auto rounded-xl border border-white/[0.1] bg-[#0d1118] py-1 shadow-2xl">
                {RANK_OPTIONS.map((item) => (
                  <MenuItem
                    key={item.value}
                    active={rankBy === item.value}
                    onClick={() => {
                      setRankBy(item.value);
                      setOpenMenu(null);
                    }}
                  >
                    {item.label}
                  </MenuItem>
                ))}
              </div>
            ) : null}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead className="text-[10px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-2 font-medium">#</th>
                <th className="px-3 py-2 font-medium">Athlete</th>
                <th className="px-3 py-2 font-medium">Projects</th>
                <th className="px-3 py-2 font-medium">Stages</th>
                <th className="px-3 py-2 font-medium">Worked</th>
                <th className="px-3 py-2 font-medium">Hours saved / ahead</th>
                <th className="px-3 py-2 font-medium">Beaten / met / missed</th>
                <th className="px-3 py-2 font-medium">Backlogged sessions</th>
                <th className="px-4 py-2 font-medium">Log compliance</th>
              </tr>
            </thead>
            <tbody>
              {ranked.map((athlete) => {
                const active = athlete.athleteId === selected?.athleteId;
                return (
                  <tr
                    key={athlete.athleteId}
                    className={`cursor-pointer border-t border-white/[0.06] ${
                      active ? "bg-brand-500/15" : "hover:bg-white/[0.03]"
                    }`}
                    onClick={() => setSelectedId(athlete.athleteId)}
                  >
                    <td className="px-4 py-2.5 tabular-nums text-slate-400">{athlete.rank}</td>
                    <td className="px-3 py-2.5">
                      <span className="flex items-center gap-2">
                        <AthleteAvatar
                          name={athlete.athleteName}
                          photoUrl={athlete.profilePhotoUrl}
                          backgroundColor={athlete.profilePhotoBgColor}
                          textTone={asAvatarTextTone(athlete.profilePhotoTextTone)}
                          size={26}
                        />
                        <span className="whitespace-nowrap text-slate-100">{athlete.athleteName}</span>
                      </span>
                    </td>
                    <td className="px-3 py-2.5 tabular-nums text-slate-200">{athlete.projectsCompleted}</td>
                    <td className="px-3 py-2.5 tabular-nums text-slate-200">{athlete.stagesCompleted}</td>
                    <td className="px-3 py-2.5 tabular-nums text-slate-200">{hours(athlete.hoursWorked)}</td>
                    <td className="px-3 py-2.5 tabular-nums text-slate-200">{hours(athlete.hoursSaved)}</td>
                    <td className="px-3 py-2.5 tabular-nums text-slate-200">
                      {athlete.deadlinesBeaten} / {athlete.deadlinesMet} / {athlete.deadlinesMissed}
                    </td>
                    <td className="px-3 py-2.5 tabular-nums text-slate-200">{athlete.logsBacklogged}</td>
                    <td className="px-4 py-2.5 tabular-nums text-slate-100">{percent(athlete.logCompliance)}</td>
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
          <section className="grid grid-cols-2 items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-3 sm:flex sm:flex-wrap sm:gap-x-6">
            <div className="flex items-center gap-3">
              <AthleteAvatar
                name={selected.athleteName}
                photoUrl={selected.profilePhotoUrl}
                backgroundColor={selected.profilePhotoBgColor}
                textTone={asAvatarTextTone(selected.profilePhotoTextTone)}
                size={40}
              />
              <div>
                <p className="text-base font-semibold text-white">{selected.athleteName}</p>
                <span className="mt-1 inline-flex rounded-md bg-brand-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-brand-200 ring-1 ring-brand-400/30">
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
              <div key={label} className="min-w-[5.5rem] sm:border-l sm:border-white/[0.08] sm:pl-4">
                <p className="text-lg font-semibold tabular-nums text-white">{value}</p>
                <p className="text-[11px] text-slate-500">{label}</p>
              </div>
            ))}
          </section>

          <div className="grid gap-3 xl:grid-cols-[minmax(0,1.15fr)_minmax(16rem,0.85fr)_minmax(16rem,0.85fr)]">
            <section className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4">
              <h2 className="text-sm font-semibold text-white">Pack performance</h2>
              {selected.packs.length === 0 ? (
                <p className="mt-4 text-sm text-slate-500">No finished packs in this view.</p>
              ) : (
                <div className="mt-3 overflow-x-auto">
                  <table className="min-w-full text-left text-sm">
                    <thead className="text-[10px] uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="py-2 pr-3 font-medium">Stage</th>
                        <th className="px-2 py-2 font-medium">Complexity</th>
                        <th className="px-2 py-2 font-medium">Packs</th>
                        <th className="px-2 py-2 font-medium">Avg worked</th>
                        <th className="px-2 py-2 font-medium">Avg turnaround</th>
                        <th className="py-2 pl-2 font-medium">Hours saved</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selected.packs.map((row) => (
                        <tr key={`${row.stageLabel}-${row.complexity}`} className="border-t border-white/[0.06]">
                          <td className="py-2.5 pr-3 text-slate-200">{shortStage(row.stageLabel)}</td>
                          <td className="px-2 py-2.5">
                            <ComplexityBadge value={row.complexity} label={row.complexityLabel} />
                          </td>
                          <td className="px-2 py-2.5 tabular-nums text-slate-200">{row.packs}</td>
                          <td className="px-2 py-2.5 tabular-nums text-slate-200">{hours(row.averageHours)}</td>
                          <td className="px-2 py-2.5 tabular-nums text-slate-200">
                            {row.averageTurnaroundDays == null ? "—" : `${num(row.averageTurnaroundDays)} days`}
                          </td>
                          <td className="py-2.5 pl-2 tabular-nums text-emerald-300">{hours(row.hoursSaved)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4">
              <h2 className="text-sm font-semibold text-white">Deadline performance</h2>
              <div className="mt-4 flex items-center justify-between gap-4">
                <dl className="space-y-2 text-sm">
                  <div className="flex items-baseline justify-between gap-8">
                    <dt className="text-slate-400">Total deadlines</dt>
                    <dd className="tabular-nums text-white">
                      {selected.deadlinesMet + selected.deadlinesBeaten + selected.deadlinesMissed}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-8">
                    <dt className="text-slate-400">Beaten</dt>
                    <dd className="tabular-nums text-white">{selected.deadlinesBeaten}</dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-8">
                    <dt className="text-slate-400">Met</dt>
                    <dd className="tabular-nums text-white">{selected.deadlinesMet}</dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-8">
                    <dt className="text-slate-400">Missed</dt>
                    <dd className="tabular-nums text-white">{selected.deadlinesMissed}</dd>
                  </div>
                </dl>
                <Ring value={selected.deadlineSuccessRate} caption="Success rate" />
              </div>
            </section>

            <section className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4">
              <h2 className="text-sm font-semibold text-white">Daily log performance</h2>
              <div className="mt-4 flex items-center justify-between gap-4">
                <dl className="space-y-2 text-sm">
                  <div className="flex items-baseline justify-between gap-8">
                    <dt className="text-slate-400">Submitted sessions</dt>
                    <dd className="tabular-nums text-white">{submitted}</dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-8">
                    <dt className="text-slate-400">Same day</dt>
                    <dd className="tabular-nums text-white">{selected.logsOnTime}</dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-8">
                    <dt className="text-slate-400">Backlogged</dt>
                    <dd className="tabular-nums text-white">{selected.logsBacklogged}</dd>
                  </div>
                </dl>
                <Ring value={selected.logCompliance} caption="Compliance" />
              </div>
            </section>
          </div>

          <section className="rounded-2xl border border-white/[0.08] bg-white/[0.02] px-4 py-3">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
              <h2 className="flex items-center gap-1.5 text-sm font-semibold text-white">
                Performance points
                <span
                  className="grid h-4 w-4 place-items-center rounded-full text-[10px] text-slate-400 ring-1 ring-white/20"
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
                <div key={label} className="flex items-baseline gap-2 border-l border-white/[0.08] pl-4">
                  <span className="text-xs text-slate-500">{label}</span>
                  <span className={`text-sm font-semibold tabular-nums ${value > 0 ? "text-emerald-300" : value < 0 ? "text-red-300" : "text-slate-300"}`}>
                    {value > 0 ? `+${value}` : value}
                  </span>
                </div>
              ))}
              <div className="ml-auto flex items-baseline gap-2">
                <span className="text-xs text-slate-500">Net</span>
                <span className="text-lg font-semibold tabular-nums text-white">{netPoints}</span>
              </div>
            </div>
          </section>

          <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.02]">
            <h2 className="px-4 py-3 text-sm font-semibold text-white">Recent pack history</h2>
            {selected.history.length === 0 ? (
              <p className="px-4 pb-4 text-sm text-slate-500">No finished packs in this view.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead className="text-[10px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-4 py-2 font-medium">Project</th>
                      <th className="px-3 py-2 font-medium">Client</th>
                      <th className="px-3 py-2 font-medium">Stage</th>
                      <th className="px-3 py-2 font-medium">Complexity</th>
                      <th className="px-3 py-2 font-medium">Worked</th>
                      <th className="px-3 py-2 font-medium">Deadline</th>
                      <th className="px-3 py-2 font-medium">Completed</th>
                      <th className="px-3 py-2 font-medium">Hours ahead</th>
                      <th className="px-4 py-2 font-medium">Result</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selected.history.map((row) => (
                      <tr key={row.projectId} className="border-t border-white/[0.06]">
                        <td className="px-4 py-2.5 text-slate-100">{row.name}</td>
                        <td className="px-3 py-2.5 text-slate-300">{row.clientName}</td>
                        <td className="px-3 py-2.5 text-slate-300">{shortStage(row.stageLabel)}</td>
                        <td className="px-3 py-2.5">
                          <ComplexityBadge value={row.complexity} label={row.complexityLabel} />
                        </td>
                        <td className="px-3 py-2.5 tabular-nums text-slate-200">{hours(row.workedHours)}</td>
                        <td className="px-3 py-2.5 text-slate-300">{formatStamp(row.dueAt)}</td>
                        <td className="px-3 py-2.5 text-slate-300">{formatStamp(row.completedAt)}</td>
                        <td className="px-3 py-2.5 tabular-nums text-slate-200">{hours(row.hoursAhead)}</td>
                        <td className="px-4 py-2.5">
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
