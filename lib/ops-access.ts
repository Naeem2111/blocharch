import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import type { OpsAthlete, Prisma } from "@prisma/client";
import { getSessionFromRequest } from "@/lib/auth";
import type { SessionUser } from "@/lib/auth";
import { canAccessModule, canAccessOpsOverview } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { computeMonthlyHoursSummary, monthEndUtc, monthStartUtc } from "@/lib/ops-hours";
import { projectDisplayFields } from "@/lib/project-display";
import { serializeProjectDueAt } from "@/lib/project-deadline";
import { ensureLinkedAthleteProfile } from "@/lib/ops-athlete-profile";
import { isStaffAdmin } from "@/lib/admin-only-accounts";
import { whereAthleteProjectAccess } from "@/lib/ops-project-assignments";

/** Staff can manage every UK project file. An assigned athlete can read and upload files on their own project. */
export async function requireOpsDocumentAccess(
  request: NextRequest,
  projectId: string,
): Promise<{ user: SessionUser; staff: boolean } | NextResponse> {
  const session = await getSessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (canAccessModule(session.user.role, "ops", session.user.username)) {
    return { user: session.user, staff: true };
  }
  if (!canAccessModule(session.user.role, "athlete_portal", session.user.username)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  let athlete = await prisma.opsAthlete.findUnique({ where: { userId: session.user.id } });
  if (!athlete) athlete = await ensureLinkedAthleteProfile(session.user);
  if (!athlete || athlete.status !== "active") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const project = await prisma.opsProject.findFirst({
    where: whereAthleteProjectAccess(athlete.id, projectId),
    select: { id: true },
  });
  if (!project) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return { user: session.user, staff: false };
}

export async function requireOpsSession(
  request: NextRequest
): Promise<{ user: SessionUser } | NextResponse> {
  const session = await getSessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canAccessModule(session.user.role, "ops", session.user.username)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (isStaffAdmin(session.user)) {
    await ensureLinkedAthleteProfile(session.user);
  }
  return { user: session.user };
}

/** Admin full ops or manager ops overview only. */
export async function requireOpsOverviewSession(
  request: NextRequest
): Promise<{ user: SessionUser } | NextResponse> {
  const session = await getSessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canAccessOpsOverview(session.user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (isStaffAdmin(session.user)) {
    await ensureLinkedAthleteProfile(session.user);
  }
  return { user: session.user };
}

/** Pipeline CRUD + promote to project — admin or manager. */
export async function requireOpsPipelineSession(
  request: NextRequest
): Promise<{ user: SessionUser } | NextResponse> {
  return requireOpsOverviewSession(request);
}

export async function requireAthletePortalSession(
  request: NextRequest
): Promise<{ user: SessionUser; athlete: OpsAthlete } | NextResponse> {
  const session = await getSessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canAccessModule(session.user.role, "athlete_portal", session.user.username)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let athlete = await prisma.opsAthlete.findUnique({ where: { userId: session.user.id } });
  if (!athlete) {
    athlete = await ensureLinkedAthleteProfile(session.user);
  }
  if (!athlete) {
    return NextResponse.json({ error: "No athlete profile linked to this account" }, { status: 404 });
  }
  if (athlete.status !== "active") {
    return NextResponse.json({ error: "Athlete account is inactive" }, { status: 403 });
  }

  return { user: session.user, athlete };
}

export async function findAthleteForUser(userId: string) {
  return prisma.opsAthlete.findUnique({ where: { userId } });
}

export async function sumAthleteHoursInRange(athleteId: string, from: Date, to: Date) {
  const agg = await prisma.opsDailySubmission.aggregate({
    where: {
      athleteId,
      submissionDate: { gte: from, lte: to },
    },
    _sum: { totalHours: true },
  });
  return Number(agg._sum.totalHours ?? 0);
}

export async function athleteMonthlySummary(athlete: OpsAthlete, reference = new Date()) {
  const from = monthStartUtc(reference);
  const to = monthEndUtc(reference);
  const monthHours = await sumAthleteHoursInRange(athlete.id, from, to);
  const lifetimeAgg = await prisma.opsDailySubmission.aggregate({
    where: { athleteId: athlete.id },
    _sum: { totalHours: true },
  });
  const lifetimeHours = Number(lifetimeAgg._sum.totalHours ?? 0);

  return {
    lifetimeHours,
    ...computeMonthlyHoursSummary({
      monthHours,
      monthlyHourCap: athlete.monthlyHourCap,
      baseMonthlyPayZar: Number(athlete.baseMonthlyPayZar),
      overtimeRateZar: Number(athlete.overtimeRateZar),
    }),
  };
}

/**
 * Production-support pay for finished months the athlete actually logged hours in.
 * A month with no submissions does not pay the base salary, and the open month
 * stays on the "this month" estimate instead of being added here as well.
 */
export async function athleteProductionSupportLifetimeEarnings(athlete: OpsAthlete, reference = new Date()) {
  const submissions = await prisma.opsDailySubmission.findMany({
    where: { athleteId: athlete.id },
    select: { submissionDate: true, totalHours: true },
  });

  const hoursByMonth = new Map<string, number>();
  for (const row of submissions) {
    const key = `${row.submissionDate.getUTCFullYear()}-${row.submissionDate.getUTCMonth()}`;
    hoursByMonth.set(key, (hoursByMonth.get(key) ?? 0) + Number(row.totalHours));
  }

  let total = 0;
  let cursor = monthStartUtc(athlete.blocharchStartDate);
  const currentMonth = monthStartUtc(reference);

  while (cursor < currentMonth) {
    const key = `${cursor.getUTCFullYear()}-${cursor.getUTCMonth()}`;
    const monthHours = hoursByMonth.get(key) ?? 0;
    if (monthHours > 0) {
      total += computeMonthlyHoursSummary({
        monthHours,
        monthlyHourCap: athlete.monthlyHourCap,
        baseMonthlyPayZar: Number(athlete.baseMonthlyPayZar),
        overtimeRateZar: Number(athlete.overtimeRateZar),
      }).totalEarningsZar;
    }
    cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1));
  }

  return total;
}

export const athleteProjectSelect = {
  id: true,
  name: true,
  projectNumber: true,
  address: true,
  projectLead: true,
  complexity: true,
  startDate: true,
  dueDate: true,
  athleteDueDate: true,
  currentStage: true,
  customStageId: true,
  customStage: { select: { id: true, label: true } },
  currentStatus: true,
  progressPercent: true,
  notes: true,
  blockerFlag: true,
  checkInRequested: true,
  updatedAt: true,
  client: {
    select: {
      id: true,
      name: true,
      logoUrl: true,
      logoBgColor: true,
      logoTextTone: true,
    },
  },
} satisfies Prisma.OpsProjectSelect;

export function serializeProjectForAthlete(project: Prisma.OpsProjectGetPayload<{ select: typeof athleteProjectSelect }>) {
  const { displayTitle, stageLabel } = projectDisplayFields(project);
  // Calendar and progress still key off the athlete deadline (falls back to client due).
  const athleteDue = serializeProjectDueAt(project.athleteDueDate ?? project.dueDate);
  const clientDue = serializeProjectDueAt(project.dueDate);
  return {
    ...project,
    displayTitle,
    stageLabel,
    startDate: project.startDate?.toISOString().slice(0, 10) ?? null,
    dueDate: athleteDue.dueDate,
    dueAt: athleteDue.dueAt,
    athleteDueDate: athleteDue.dueDate,
    athleteDueAt: athleteDue.dueAt,
    clientDueDate: clientDue.dueDate,
    clientDueAt: clientDue.dueAt,
    dueLabel: "Athlete deadline",
    updatedAt: project.updatedAt.toISOString(),
  };
}
