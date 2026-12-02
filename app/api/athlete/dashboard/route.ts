import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { athleteMonthlySummary, requireAthletePortalSession, athleteProductionSupportLifetimeEarnings } from "@/lib/ops-access";
import { prisma } from "@/lib/prisma";
import { whereAthleteActiveProjects } from "@/lib/ops-project-assignments";
import {
  buildBlockerAlert,
  buildCheckInAlert,
  buildDailyHourAlerts,
  buildMonthlyCapAlert,
  type OpsAlertSeverity,
} from "@/lib/ops-alerts";
import { COMPLEXITY_LABELS, PROJECT_STATUS_LABELS } from "@/lib/ops-constants";
import { dateOnlyUtc } from "@/lib/ops-hours";
import { projectStageDisplayLabel } from "@/lib/project-display";
import { parseAthleteQuickLinks } from "@/lib/athlete-quick-links";
import { athletePrivateWorkEarnings } from "@/lib/private-athlete-earnings";

const WALL_OFFSET_MS = 2 * 60 * 60 * 1000;

function wallDay(date: Date): string {
  return new Date(date.getTime() + WALL_OFFSET_MS).toISOString().slice(0, 10);
}

function submissionGap(recorded: Date, createdAt: Date, markedBacklogged: boolean): number {
  const recordedDay = recorded.toISOString().slice(0, 10);
  const submittedDay = wallDay(createdAt);
  const gap = Math.round(
    (Date.parse(`${submittedDay}T00:00:00Z`) - Date.parse(`${recordedDay}T00:00:00Z`)) / 86400000,
  );
  if (gap > 0) return gap;
  return markedBacklogged ? 1 : 0;
}

export async function GET(request: NextRequest) {
  const gate = await requireAthletePortalSession(request);
  if (gate instanceof NextResponse) return gate;
  const { athlete } = gate;

  const summary = await athleteMonthlySummary(athlete);
  const privateWork = await athletePrivateWorkEarnings(athlete.id, athlete);
  const productionSupportLifetimeZar = await athleteProductionSupportLifetimeEarnings(athlete);
  const earnings = {
    productionSupportMonthZar: summary.totalEarningsZar,
    productionSupportLifetimeZar,
    privateWorkMonthZar: privateWork.monthEarningsZar,
    privateWorkLifetimeZar: privateWork.lifetimeEarningsZar,
    combinedLifetimeZar: productionSupportLifetimeZar + privateWork.lifetimeEarningsZar,
  };
  const athleteProjectsWhere = whereAthleteActiveProjects(athlete.id);
  const activeProjects = await prisma.opsProject.count({
    where: {
      ...athleteProjectsWhere,
      currentStatus: { notIn: ["completed", "handed_over"] },
    },
  });
  const completedProjects = await prisma.opsProject.count({
    where: {
      ...athleteProjectsWhere,
      currentStatus: { in: ["completed", "handed_over"] },
    },
  });
  const openBlockers = await prisma.opsProject.count({
    where: { ...athleteProjectsWhere, blockerFlag: true },
  });
  const checkInRequests = await prisma.opsCheckInRequest.count({
    where: { athleteId: athlete.id, status: { in: ["pending", "counter_proposed"] } },
  });

  const unreadNotifications = await prisma.opsAthleteNotification.findMany({
    where: { athleteId: athlete.id, readAt: null },
    orderBy: { createdAt: "desc" },
    take: 8,
  });

  const today = dateOnlyUtc(new Date());
  const todaySubmission = await prisma.opsDailySubmission.findUnique({
    where: {
      athleteId_submissionDate: { athleteId: athlete.id, submissionDate: today },
    },
    select: { totalHours: true },
  });
  const todayHours = Number(todaySubmission?.totalHours ?? 0);

  const alerts = [
    ...buildDailyHourAlerts(todayHours),
    buildMonthlyCapAlert(summary.monthHours, athlete.monthlyHourCap),
    buildBlockerAlert(openBlockers),
    buildCheckInAlert(checkInRequests),
    ...unreadNotifications.map((n) => ({
      code: `notification_${n.id}`,
      severity: (n.type === "task_assigned" ? "warning" : "info") as OpsAlertSeverity,
      message: n.message ? `${n.title} — ${n.message}` : n.title,
      linkPath: n.linkPath ?? "/dashboard/athlete/notifications",
    })),
  ].filter(Boolean);

  const recentSubmissions = await prisma.opsDailySubmission.findMany({
    where: { athleteId: athlete.id },
    orderBy: { submissionDate: "desc" },
    take: 5,
    select: {
      id: true,
      submissionDate: true,
      totalHours: true,
      checkInRequested: true,
      lockedAt: true,
    },
  });

  const beatenWhere = {
    AND: [
      athleteProjectsWhere,
      { OR: [{ deadlineBeatenMinutes: { gt: 0 } }, { deadlineBeatenDays: { gt: 0 } }] },
    ],
  };

  const [beatenCount, beatenDeadlineProjects] = await Promise.all([
    prisma.opsProject.count({ where: beatenWhere }),
    prisma.opsProject.findMany({
      where: beatenWhere,
      orderBy: [{ completedAt: "desc" }, { updatedAt: "desc" }],
      take: 10,
      select: {
        id: true,
        name: true,
        dueDate: true,
        completedAt: true,
        deadlineBeatenDays: true,
        deadlineBeatenMinutes: true,
        client: { select: { name: true } },
      },
    }),
  ]);

  const totalMinutesAgg = await prisma.opsProject.aggregate({
    where: beatenWhere,
    _sum: { deadlineBeatenMinutes: true, deadlineBeatenDays: true },
  });

  const totalMinutesBeaten =
    Number(totalMinutesAgg._sum?.deadlineBeatenMinutes ?? 0) ||
    Number(totalMinutesAgg._sum?.deadlineBeatenDays ?? 0) * 1440;

  const openProjects = await prisma.opsProject.findMany({
    where: {
      ...athleteProjectsWhere,
      currentStatus: { notIn: ["completed", "handed_over"] },
    },
    select: {
      id: true,
      name: true,
      projectNumber: true,
      address: true,
      complexity: true,
      currentStage: true,
      currentStatus: true,
      dueDate: true,
      athleteDueDate: true,
      customStage: { select: { label: true } },
      client: {
        select: { name: true, logoUrl: true, logoBgColor: true, logoTextTone: true },
      },
    },
  });
  const dueInstant = (project: (typeof openProjects)[number]) => project.athleteDueDate ?? project.dueDate;
  const rankedPacks = [...openProjects].sort((a, b) => {
    const aDue = dueInstant(a)?.getTime() ?? Number.POSITIVE_INFINITY;
    const bDue = dueInstant(b)?.getTime() ?? Number.POSITIVE_INFINITY;
    return aDue - bDue;
  });
  const now = Date.now();
  const pack =
    rankedPacks.find((project) => {
      const due = dueInstant(project)?.getTime();
      return due != null && due >= now;
    }) ??
    rankedPacks[0] ??
    null;

  const logRows = await prisma.opsDailySubmission.findMany({
    where: { athleteId: athlete.id },
    select: { submissionDate: true, createdAt: true, isBackloggedSession: true },
  });
  let sameDayLogs = 0;
  let backloggedLogs = 0;
  for (const row of logRows) {
    if (submissionGap(row.submissionDate, row.createdAt, row.isBackloggedSession) > 0) backloggedLogs += 1;
    else sameDayLogs += 1;
  }
  const submittedLogs = logRows.length;

  const beatenDeadlines = {
    count: beatenCount,
    totalDaysBeaten: Math.floor(totalMinutesBeaten / 1440),
    totalMinutesBeaten,
    hoursAhead: Math.round((totalMinutesBeaten / 60) * 10) / 10,
    recent: beatenDeadlineProjects.map((p) => ({
      id: p.id,
      name: p.name,
      clientName: p.client.name,
      dueDate: p.dueDate?.toISOString().slice(0, 10) ?? null,
      dueAt: p.dueDate?.toISOString() ?? null,
      completedAt: p.completedAt?.toISOString() ?? null,
      minutesBeaten:
        p.deadlineBeatenMinutes ??
        (p.deadlineBeatenDays != null && p.deadlineBeatenDays > 0
          ? p.deadlineBeatenDays * 1440
          : 0),
      daysBeaten: p.deadlineBeatenDays ?? 0,
    })),
  };

  return NextResponse.json({
    profile: {
      fullName: athlete.fullName,
      athleteCode: athlete.athleteCode,
      profilePhotoUrl: athlete.profilePhotoUrl,
      profilePhotoBgColor: athlete.profilePhotoBgColor,
      profilePhotoTextTone: athlete.profilePhotoTextTone,
      blocharchStartDate: athlete.blocharchStartDate.toISOString().slice(0, 10),
      status: athlete.status,
      monthlyHourCap: athlete.monthlyHourCap,
      baseMonthlyPayZar: Number(athlete.baseMonthlyPayZar),
      overtimeRateZar: Number(athlete.overtimeRateZar),
    },
    quickLinks: parseAthleteQuickLinks(athlete.quickLinks),
    activePack: pack
      ? {
          id: pack.id,
          name: pack.name,
          projectNumber: pack.projectNumber,
          address: pack.address,
          stageLabel: projectStageDisplayLabel(pack.currentStage, pack.customStage?.label),
          status: pack.currentStatus,
          statusLabel: PROJECT_STATUS_LABELS[pack.currentStatus],
          complexity: pack.complexity,
          complexityLabel: COMPLEXITY_LABELS[pack.complexity],
          dueAt: (pack.athleteDueDate ?? pack.dueDate)?.toISOString() ?? null,
          clientName: pack.client.name,
          clientLogoUrl: pack.client.logoUrl,
          clientLogoBgColor: pack.client.logoBgColor,
          clientLogoTextTone: pack.client.logoTextTone,
        }
      : null,
    logPerformance: {
      submitted: submittedLogs,
      sameDay: sameDayLogs,
      backlogged: backloggedLogs,
      compliance: submittedLogs > 0 ? Math.round((sameDayLogs / submittedLogs) * 100) : null,
    },
    todaySubmitted: Boolean(todaySubmission),
    summary,
    earnings,
    privateWork,
    activeProjects,
    completedProjects,
    openBlockers,
    checkInRequests,
    unreadNotificationCount: unreadNotifications.length,
    todayHours,
    alerts,
    recentSubmissions: recentSubmissions.map((s) => ({
      id: s.id,
      submissionDate: s.submissionDate.toISOString().slice(0, 10),
      totalHours: Number(s.totalHours),
      checkInRequested: s.checkInRequested,
      lockedAt: s.lockedAt?.toISOString() ?? null,
    })),
    beatenDeadlines,
  });
}
