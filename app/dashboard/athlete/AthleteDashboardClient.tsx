"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ClientAvatar } from "@/components/ops/ClientAvatar";
import { ComplexityBadge } from "@/components/ops/ComplexityBadge";
import { asAvatarTextTone } from "@/lib/avatar-text-tone";

type OpsAlert = {
  code: string;
  severity: "info" | "warning" | "critical";
  message: string;
  linkPath?: string;
};

type ActivePack = {
  id: string;
  name: string;
  projectNumber: string;
  address: string | null;
  stageLabel: string;
  status: string;
  statusLabel: string;
  complexity: string;
  complexityLabel: string;
  dueAt: string | null;
  clientName: string;
  clientLogoUrl: string | null;
  clientLogoBgColor: string | null;
  clientLogoTextTone: string | null;
};

type DashboardData = {
  profile: {
    fullName: string;
    athleteCode: string;
    profilePhotoUrl: string | null;
    profilePhotoBgColor: string | null;
    profilePhotoTextTone: string | null;
    monthlyHourCap: number;
    baseMonthlyPayZar: number;
    overtimeRateZar: number;
  };
  summary: {
    lifetimeHours: number;
    monthHours: number;
    monthOvertimeHours: number;
    hoursRemaining: number;
    baseEarningsZar: number;
    overtimeEarningsZar: number;
    totalEarningsZar: number;
  };
  earnings: {
    productionSupportMonthZar: number;
    privateWorkMonthZar: number;
    combinedLifetimeZar: number;
  };
  activePack: ActivePack | null;
  logPerformance: {
    submitted: number;
    sameDay: number;
    backlogged: number;
    compliance: number | null;
  };
  todaySubmitted: boolean;
  activeProjects: number;
  completedProjects: number;
  todayHours: number;
  alerts: OpsAlert[];
  recentSubmissions: Array<{ submissionDate: string; totalHours: number }>;
  beatenDeadlines: { count: number; hoursAhead: number };
  quickLinks: Array<{ label: string; url: string }>;
};

function zar(amount: number) {
  return `R${Math.round(amount).toLocaleString("en-ZA")}`;
}

function formatHours(hours: number) {
  const rounded = Math.round(hours * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function formatDeadline(iso: string | null) {
  if (!iso) return "No deadline set";
  const date = new Date(iso);
  const day = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "Africa/Johannesburg",
  }).format(date);
  const time = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Africa/Johannesburg",
  }).format(date);
  return `${day} · ${time} SAST`;
}

function formatLogDate(day: string) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${day}T00:00:00Z`));
}

function statusClass(status: string) {
  if (status === "in_progress" || status === "completed" || status === "handed_over") {
    return "bg-emerald-500/15 text-emerald-300 ring-emerald-400/40";
  }
  if (status === "blocked") return "bg-red-500/15 text-red-300 ring-red-400/40";
  if (status === "waiting_on_feedback" || status === "zoom_required") {
    return "bg-amber-500/15 text-amber-200 ring-amber-400/40";
  }
  return "bg-white/10 text-slate-300 ring-white/15";
}

function zoneOffsetMinutes(timeZone: string, date: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(date);
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  const asUtc = Date.UTC(read("year"), read("month") - 1, read("day"), read("hour") % 24, read("minute"));
  return Math.round((asUtc - date.getTime()) / 60000);
}

function utcLabel(minutes: number) {
  const sign = minutes >= 0 ? "+" : "−";
  const abs = Math.abs(minutes);
  const hours = Math.floor(abs / 60);
  const mins = abs % 60;
  return mins ? `UTC${sign}${hours}:${String(mins).padStart(2, "0")}` : `UTC${sign}${hours}`;
}

function clock(timeZone: string, date: Date) {
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone,
  }).format(date);
}

function TimeZones() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const saOffset = zoneOffsetMinutes("Africa/Johannesburg", now);
  const ukOffset = zoneOffsetMinutes("Europe/London", now);
  const ahead = Math.round((saOffset - ukOffset) / 60);
  const ukName =
    new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", timeZoneName: "short" })
      .formatToParts(now)
      .find((part) => part.type === "timeZoneName")?.value ?? "GMT";

  return (
    <section className="card-tool rounded-2xl p-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-white">Time zones</h2>
        <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
          Live
        </span>
      </div>
      <div className="mt-4 flex items-center gap-3">
        <span className="text-2xl" aria-hidden>
          🇿🇦
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-slate-300">South Africa</p>
          <p className="text-[11px] text-slate-500">SAST · {utcLabel(saOffset)}</p>
        </div>
        <p className="text-xl font-semibold tabular-nums text-white">{clock("Africa/Johannesburg", now)}</p>
      </div>
      <div className="mt-4 flex items-center gap-3 border-t border-white/[0.06] pt-4">
        <span className="text-2xl" aria-hidden>
          🇬🇧
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-slate-300">London, UK</p>
          <p className="text-[11px] text-slate-500">
            {ukName} · {utcLabel(ukOffset)}
          </p>
        </div>
        <p className="text-xl font-semibold tabular-nums text-white">{clock("Europe/London", now)}</p>
      </div>
      <div className="mt-4 rounded-xl bg-brand-500/15 px-3 py-2.5 text-center">
        <p className="text-sm font-semibold text-brand-200">
          SA is {ahead} hour{ahead === 1 ? "" : "s"} ahead
        </p>
        <p className="mt-0.5 text-[11px] text-slate-400">Adjusts with UK daylight saving</p>
      </div>
    </section>
  );
}

function ComplianceRing({ percent }: { percent: number | null }) {
  const value = percent ?? 0;
  return (
    <div
      className="relative grid h-24 w-24 shrink-0 place-items-center rounded-full"
      style={{ background: `conic-gradient(#22c55e ${value * 3.6}deg, rgba(148,163,184,0.22) 0deg)` }}
      aria-label={percent == null ? "No daily logs yet" : `${percent}% compliance`}
    >
      <div className="grid h-[4.6rem] w-[4.6rem] place-items-center rounded-full bg-[var(--bg-main)] text-center">
        <p className="text-lg font-semibold leading-none text-white">{percent == null ? "—" : `${percent}%`}</p>
        <p className="mt-1 text-[10px] text-slate-400">Compliance</p>
      </div>
    </div>
  );
}

function Stat({ label, value, tone = "text-white" }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-xl bg-white/[0.03] px-3 py-3 ring-1 ring-white/[0.06]">
      <p className="text-[11px] text-slate-400">{label}</p>
      <p className={`mt-1 text-2xl font-semibold tabular-nums ${tone}`}>{value}</p>
    </div>
  );
}

export function AthleteDashboardClient() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    void fetch("/api/athlete/dashboard")
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Failed to load dashboard");
        setData(body);
      })
      .catch((reason) => setError(reason instanceof Error ? reason.message : "Failed to load"));
  }, []);

  if (error) return <p className="text-sm text-red-400">{error}</p>;
  if (!data) return <p className="text-sm text-slate-500">Loading dashboard…</p>;

  const { profile, summary, earnings, activePack } = data;
  const capacity = Math.max(1, profile.monthlyHourCap);
  const capacityPct = Math.min(100, Math.round((summary.monthHours / capacity) * 100));
  const packTitle = activePack
    ? [activePack.projectNumber, activePack.address || activePack.name].filter(Boolean).join(" · ")
    : "";

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-white">My dashboard</h1>
            <span className="rounded-md bg-brand-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-brand-300 ring-1 ring-brand-500/30">
              Athlete
            </span>
          </div>
          <p className="mt-2 text-sm text-slate-400">
            Your hours, earnings, active projects, and daily work — all in one place.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <ClientAvatar
            name={profile.fullName}
            logoUrl={profile.profilePhotoUrl}
            backgroundColor={profile.profilePhotoBgColor}
            textTone={asAvatarTextTone(profile.profilePhotoTextTone)}
            size={42}
            objectFit="cover"
          />
          <div>
            <p className="text-sm font-semibold text-white">{profile.fullName}</p>
            <p className="text-xs text-slate-500">{profile.athleteCode}</p>
          </div>
        </div>
      </header>

      {data.alerts.length > 0 ? (
        <ul className="space-y-1">
          {data.alerts.slice(0, 3).map((alert) => (
            <li key={alert.code} className="text-sm text-amber-200">
              {alert.linkPath ? (
                <Link href={alert.linkPath} className="hover:underline">
                  {alert.message}
                </Link>
              ) : (
                alert.message
              )}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(16rem,0.85fr)_17rem]">
        <section className="card-tool rounded-2xl p-5">
          <h2 className="text-sm font-semibold text-white">My active pack</h2>
          {activePack ? (
            <div className="mt-4 flex h-[calc(100%-1.75rem)] flex-col">
              <div className="flex items-start gap-3">
                <ClientAvatar
                  name={activePack.clientName}
                  logoUrl={activePack.clientLogoUrl}
                  backgroundColor={activePack.clientLogoBgColor}
                  textTone={asAvatarTextTone(activePack.clientLogoTextTone)}
                  size={48}
                />
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">{activePack.clientName}</p>
                  <p className="mt-0.5 text-lg font-semibold text-white">{packTitle}</p>
                  <p className="text-sm text-slate-400">{activePack.stageLabel}</p>
                </div>
              </div>
              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Deadline</p>
                  <p className="mt-1 text-sm font-medium text-white">{formatDeadline(activePack.dueAt)}</p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Next handover</p>
                  <p className="mt-1 text-sm font-medium text-white">{activePack.name}</p>
                </div>
              </div>
              <div className="mt-auto flex flex-wrap items-center justify-between gap-3 pt-5">
                <div className="flex flex-wrap items-center gap-2">
                  <ComplexityBadge value={activePack.complexity} label={activePack.complexityLabel} />
                  <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${statusClass(activePack.status)}`}>
                    {activePack.statusLabel}
                  </span>
                </div>
                <Link
                  href="/dashboard/athlete/projects"
                  className="rounded-full bg-white px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-slate-100"
                >
                  Open pack
                </Link>
              </div>
            </div>
          ) : (
            <div className="mt-6">
              <p className="text-sm text-slate-400">No active project right now.</p>
              <Link href="/dashboard/athlete/projects" className="mt-3 inline-flex text-sm font-medium text-brand-300 hover:text-brand-200">
                View my projects
              </Link>
            </div>
          )}
        </section>

        <section className="card-tool flex flex-col rounded-2xl p-5">
          <h2 className="text-sm font-semibold text-white">Daily log</h2>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <div>
              <p className="text-[11px] text-slate-500">Today&apos;s log</p>
              <p className={`mt-2 inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${data.todaySubmitted ? "bg-emerald-500/15 text-emerald-300" : "bg-white/[0.06] text-slate-300"}`}>
                {data.todaySubmitted ? "Submitted" : "Not submitted"}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[11px] text-slate-500">Hours logged today</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums text-white">{formatHours(data.todayHours)}h</p>
            </div>
          </div>
          <Link
            href="/dashboard/athlete/submissions"
            className="mt-5 block rounded-xl bg-brand-400 px-4 py-3 text-center text-sm font-semibold text-slate-950 hover:bg-brand-300"
          >
            Submit daily log
          </Link>
          <Link href="/dashboard/athlete/submissions" className="mt-3 block text-center text-sm text-slate-400 hover:text-white">
            Add backlogged log
          </Link>
        </section>

        <TimeZones />
      </div>

      <section>
        <h2 className="text-sm font-semibold text-white">Hours & earnings</h2>
        <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-5">
          <article className="card-tool rounded-2xl p-4">
            <p className="text-sm font-semibold text-white">Monthly capacity</p>
            <p className="mt-3 text-2xl font-semibold tabular-nums text-white">
              {formatHours(summary.monthHours)}
              <span className="text-base font-medium text-slate-400"> / {profile.monthlyHourCap}h</span>
            </p>
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10">
              <div className="h-full rounded-full bg-brand-400" style={{ width: `${capacityPct}%` }} />
            </div>
            <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
              <span>{capacityPct}%</span>
              <span>{formatHours(summary.hoursRemaining)}h remaining</span>
            </div>
            <p className="mt-2 text-xs text-slate-500">Overtime {formatHours(summary.monthOvertimeHours)}h</p>
          </article>

          <article className="card-tool rounded-2xl p-4">
            <div className="flex items-start justify-between gap-2">
              <p className="text-sm font-semibold text-white">Production support</p>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Est. this month</p>
            </div>
            <dl className="mt-3 space-y-1.5 text-sm">
              <div className="flex justify-between gap-3 text-slate-300">
                <dt>Fixed fee</dt>
                <dd className="tabular-nums">{zar(summary.baseEarningsZar)}</dd>
              </div>
              <div className="flex justify-between gap-3 text-slate-300">
                <dt>
                  Overtime · {formatHours(summary.monthOvertimeHours)}h × {zar(profile.overtimeRateZar)}
                </dt>
                <dd className="tabular-nums">{zar(summary.overtimeEarningsZar)}</dd>
              </div>
              <div className="flex justify-between gap-3 border-t border-white/[0.06] pt-2 font-semibold text-white">
                <dt>Total</dt>
                <dd className="tabular-nums">{zar(summary.totalEarningsZar)}</dd>
              </div>
            </dl>
            <p className="mt-3 text-[11px] text-slate-500">Overtime starts above {profile.monthlyHourCap}h</p>
          </article>

          <article className="card-tool rounded-2xl p-4">
            <div className="flex items-start justify-between gap-2">
              <p className="text-sm font-semibold text-white">Private work</p>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Est. this month</p>
            </div>
            <p className="mt-4 text-2xl font-semibold tabular-nums text-white">{zar(earnings.privateWorkMonthZar)}</p>
            <Link href="/dashboard/athlete/private/log" className="mt-4 inline-flex text-sm text-brand-300 hover:text-brand-200">
              Private work log
            </Link>
          </article>

          <article className="card-tool rounded-2xl p-4">
            <p className="text-sm font-semibold text-white">All-time earnings</p>
            <p className="mt-4 text-2xl font-semibold tabular-nums text-white">{zar(earnings.combinedLifetimeZar)}</p>
          </article>

          <article className="card-tool rounded-2xl p-4">
            <p className="text-sm font-semibold text-white">All-time hours</p>
            <p className="mt-4 text-2xl font-semibold tabular-nums text-white">{formatHours(summary.lifetimeHours)}h</p>
          </article>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(16rem,0.8fr)_17rem]">
        <section className="card-tool rounded-2xl p-5">
          <h2 className="text-sm font-semibold text-white">My production performance</h2>
          <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
            <div className="grid grid-cols-2 gap-3">
              <Stat label="Active projects" value={String(data.activeProjects)} />
              <Stat label="Completed projects" value={String(data.completedProjects)} tone="text-emerald-300" />
              <Stat label="Deadlines beaten" value={String(data.beatenDeadlines.count)} />
              <Stat label="Hours ahead" value={`${formatHours(data.beatenDeadlines.hoursAhead)}h`} />
            </div>
            <div className="rounded-xl bg-white/[0.03] p-4 ring-1 ring-white/[0.06]">
              <p className="text-sm font-semibold text-white">Daily log performance</p>
              <div className="mt-3 flex items-center justify-between gap-4">
                <dl className="space-y-2 text-sm text-slate-300">
                  <div className="flex gap-6">
                    <dt>Submitted logs</dt>
                    <dd className="tabular-nums text-white">{data.logPerformance.submitted}</dd>
                  </div>
                  <div className="flex gap-6">
                    <dt>Same day</dt>
                    <dd className="tabular-nums text-white">{data.logPerformance.sameDay}</dd>
                  </div>
                  <div className="flex gap-6">
                    <dt>Backlogged</dt>
                    <dd className="tabular-nums text-white">{data.logPerformance.backlogged}</dd>
                  </div>
                </dl>
                <ComplianceRing percent={data.logPerformance.compliance} />
              </div>
            </div>
          </div>
        </section>

        <section className="card-tool rounded-2xl p-5">
          <h2 className="text-sm font-semibold text-white">Recent submissions</h2>
          {data.recentSubmissions.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500">No submissions yet.</p>
          ) : (
            <table className="mt-3 w-full text-left text-sm">
              <thead className="text-[11px] uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="pb-2 font-medium">Date</th>
                  <th className="pb-2 text-right font-medium">Hours</th>
                </tr>
              </thead>
              <tbody>
                {data.recentSubmissions.map((row) => (
                  <tr key={row.submissionDate} className="border-t border-white/[0.05]">
                    <td className="py-2 text-slate-300">{formatLogDate(row.submissionDate)}</td>
                    <td className="py-2 text-right tabular-nums text-white">{formatHours(row.totalHours)}h</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className="card-tool rounded-2xl p-5">
          <h2 className="text-sm font-semibold text-white">Quick links</h2>
          <p className="mt-1 text-xs text-slate-500">Access important project resources.</p>
          {data.quickLinks.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500">No links on this profile yet.</p>
          ) : (
            <ul className="mt-4 space-y-2">
              {data.quickLinks.map((link) => (
                <li key={link.url}>
                  <a
                    href={link.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-3 rounded-xl bg-white/[0.03] px-3 py-2 ring-1 ring-white/[0.06] hover:bg-white/[0.06]"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#2D8CFF] text-white">
                      <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden>
                        <path fill="currentColor" d="M4.8 8.2c0-.7.6-1.3 1.3-1.3h7.1c.7 0 1.3.6 1.3 1.3v7.1c0 .7-.6 1.3-1.3 1.3H6.1c-.7 0-1.3-.6-1.3-1.3V8.2z" />
                        <path fill="currentColor" d="M16.1 10.2 19.4 8.2v7.6l-3.3-2v-3.6z" />
                      </svg>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-white">{link.label}</span>
                      <span className="block truncate text-[11px] uppercase tracking-wide text-slate-500">BLOCHARCH</span>
                    </span>
                    <svg className="h-3.5 w-3.5 text-slate-500" fill="none" viewBox="0 0 24 24" strokeWidth={1.6} stroke="currentColor" aria-hidden>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 6H5.25A2.25 2.25 0 003 8.25v10.5A2.25 2.25 0 005.25 21h10.5A2.25 2.25 0 0018 18.75V10.5M15 3h6m0 0v6m0-6L10.5 13.5" />
                    </svg>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
