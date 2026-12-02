import type { OpsProjectComplexity, OpsProjectPhase, OpsProjectStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { findDoneColumnId } from "@/lib/planner-completed";
import {
  deriveClientPortalLaneNumber,
  isClientPortalActiveProject,
  isClientPortalCompletedProject,
  isHousekeepingClientProject,
} from "@/lib/client-portal-projects";
import { parseClientDeliverables, type ClientPortalDeliverable } from "@/lib/client-portal-deliverables";
import { ensureOpsProjectDueDates } from "@/lib/project-due-sources";
import { serializePublicPipelineRow } from "@/lib/ops-pipeline-serialize";
import { PROJECT_STATUS_LABELS, COMPLEXITY_LABELS, displayProjectStageLabel } from "@/lib/ops-constants";
import { getClientPortalHours, getClientPortalPhaseAverages, type ClientPortalHours, type ClientPortalPhaseAverage } from "@/lib/client-portal-hours";
import { hoursLoggedByProjectIds } from "@/lib/ops-project-hours";
import { listClientMeetingNotes, type ClientMeetingNote } from "@/lib/client-meeting-notes";

export type PublicClientPortalTask = {
  id: string;
  title: string;
  summary: string | null;
  columnTitle: string;
  dueAt: string | null;
  labels: Array<{ name: string; color: string }>;
};

export type PublicClientPortalProject = {
  id: string;
  name: string;
  projectNumber: string;
  address: string | null;
  currentStage: OpsProjectPhase;
  currentStageLabel: string;
  currentStatus: OpsProjectStatus;
  currentStatusLabel: string;
  statusBadge: { label: string; color: string };
  startDate: string | null;
  dueDate: string | null;
  dueAt: string | null;
  progressPercent: number;
  leadName: string | null;
  leadTitle: string | null;
  leadPhotoUrl: string | null;
  leadPhotoBgColor: string | null;
  leadPhotoTextTone: string | null;
  openTasks: PublicClientPortalTask[];
  deadlineBeatenDays: number | null;
  deadlineBeatenMinutes: number | null;
  laneNumber: number;
  assignedAthleteId: string | null;
  assignedAthleteName: string | null;
  completedAt: string | null;
  clientDescription: string | null;
  clientDeliverables: ClientPortalDeliverable[];
  complexity: OpsProjectComplexity;
  complexityLabel: string;
  /** Hours logged on this project from daily logs, excluding housekeeping. */
  hoursToDate: number;
  documents: Array<{ id: string; title: string; href: string }>;
};

export type PublicClientPortalPipelineProject = {
  id: string;
  name: string;
  address: string | null;
  description: string | null;
  expectedStageLabel: string | null;
  targetStartDate: string | null;
  targetDueDate: string | null;
  createdAt: string | null;
};

export type PublicClientPortalData = {
  client: {
    name: string;
    companyName: string | null;
    logoUrl: string | null;
    logoBgColor: string | null;
    logoTextTone: string | null;
    activeLaneCount: number;
    links: ClientPortalDeliverable[];
  };
  pipelineProjects: PublicClientPortalPipelineProject[];
  activeProjects: PublicClientPortalProject[];
  completedProjects: PublicClientPortalProject[];
  hours: ClientPortalHours;
  phaseAverages: ClientPortalPhaseAverage[];
  meetingNotes: ClientMeetingNote[];
};

function clientStatusBadge(
  status: OpsProjectStatus,
  progressPercent: number
): { label: string; color: string } {
  if (status === "completed" && progressPercent < 100) {
    return { label: "On track", color: "#22c55e" };
  }
  switch (status) {
    case "waiting_on_feedback":
      return { label: PROJECT_STATUS_LABELS.waiting_on_feedback, color: "#eab308" };
    case "zoom_required":
      return { label: "Zoom required", color: "#a855f7" };
    case "in_progress":
      return { label: "In progress", color: "#67e8f9" };
    case "not_started":
      return { label: "On track", color: "#22c55e" };
    case "blocked":
      return { label: "Blocked", color: "#ef4444" };
    case "completed":
      return { label: "Completed", color: "#22c55e" };
    case "handed_over":
      return { label: "Completed", color: "#22c55e" };
    default:
      return { label: PROJECT_STATUS_LABELS[status], color: "#64748b" };
  }
}

function isoDate(d: Date | null | undefined): string | null {
  return d ? d.toISOString().slice(0, 10) : null;
}

function mapProject(
  p: {
    id: string;
    name: string;
    projectNumber: string;
    address: string | null;
    projectLead: string | null;
    currentStage: OpsProjectPhase;
    currentStatus: OpsProjectStatus;
    startDate: Date | null;
    dueDate: Date | null;
    progressPercent: number | null;
    deadlineBeatenDays: number | null;
    deadlineBeatenMinutes: number | null;
    completedAt: Date | null;
    clientDescription: string | null;
    clientDeliverables: unknown;
    projectLeadContact: {
      name: string;
      title: string | null;
      email: string | null;
    } | null;
    projectLeadAthlete: {
      fullName: string;
      profilePhotoUrl: string | null;
      profilePhotoBgColor: string | null;
      profilePhotoTextTone: string | null;
    } | null;
    complexity: OpsProjectComplexity;
    assignedAthlete: { id: string; fullName: string } | null;
  },
  openTasks: PublicClientPortalTask[],
  laneNumber: number,
  documents: Array<{ id: string; title: string; href: string }> = [],
  hoursToDate = 0
): PublicClientPortalProject {
  const progressPercent = p.progressPercent ?? 0;
  const contact = p.projectLeadContact;
  const legacyAthlete = p.projectLeadAthlete;
  return {
    id: p.id,
    name: p.name,
    projectNumber: p.projectNumber,
    address: p.address,
    currentStage: p.currentStage,
    currentStageLabel: displayProjectStageLabel(p.currentStage),
    currentStatus: p.currentStatus,
    currentStatusLabel: PROJECT_STATUS_LABELS[p.currentStatus],
    statusBadge: clientStatusBadge(p.currentStatus, progressPercent),
    startDate: isoDate(p.startDate),
    dueDate: isoDate(p.dueDate),
    dueAt: p.dueDate?.toISOString() ?? null,
    progressPercent,
    leadName: contact?.name ?? legacyAthlete?.fullName ?? p.projectLead ?? null,
    leadTitle: contact?.title?.trim() || null,
    leadPhotoUrl: contact ? null : legacyAthlete?.profilePhotoUrl ?? null,
    leadPhotoBgColor: contact ? null : legacyAthlete?.profilePhotoBgColor ?? null,
    leadPhotoTextTone: contact ? null : legacyAthlete?.profilePhotoTextTone ?? null,
    openTasks,
    deadlineBeatenDays: p.deadlineBeatenDays,
    deadlineBeatenMinutes: p.deadlineBeatenMinutes,
    laneNumber,
    assignedAthleteId: p.assignedAthlete?.id ?? null,
    assignedAthleteName: p.assignedAthlete?.fullName ?? null,
    completedAt: p.completedAt?.toISOString() ?? null,
    clientDescription: p.clientDescription?.trim() || null,
    clientDeliverables: parseClientDeliverables(p.clientDeliverables),
    complexity: p.complexity,
    complexityLabel: COMPLEXITY_LABELS[p.complexity],
    hoursToDate,
    documents,
  };
}

export async function getPublicClientPortal(clientSlug: string): Promise<PublicClientPortalData | null> {
  const decoded = decodeURIComponent(clientSlug).trim().toLowerCase();
  const client = await prisma.opsClient.findFirst({
    where: {
      slug: decoded,
      publicPortalEnabled: true,
      status: "active",
    },
    include: {
      commercial: { select: { activeLaneCount: true, overtimeBillingGbp: true } },
    },
  });
  if (!client) return null;

  const projects = await prisma.opsProject.findMany({
    where: { clientId: client.id },
    orderBy: [{ dueDate: "asc" }, { name: "asc" }],
    include: {
      projectLeadContact: { select: { name: true, title: true, email: true } },
      projectLeadAthlete: {
        select: {
          fullName: true,
          profilePhotoUrl: true,
          profilePhotoBgColor: true,
          profilePhotoTextTone: true,
        },
      },
      assignedAthlete: { select: { id: true, fullName: true } },
    },
  });

  const pipelineRows = await prisma.opsPipelineProject.findMany({
    where: {
      clientId: client.id,
      convertedAt: null,
      visibleToClient: true,
    },
    orderBy: [{ targetDueDate: "asc" }, { sortOrder: "asc" }, { name: "asc" }],
  });

  const clientProjects = projects.filter((p) => !isHousekeepingClientProject(p));
  const activeLaneCount = client.commercial?.activeLaneCount ?? 1;

  const allProjectIds = clientProjects.map((p) => p.id);
  const visibleDocs = allProjectIds.length
    ? await prisma.opsProjectDocument.findMany({
        where: { projectId: { in: allProjectIds }, clientVisible: true },
        orderBy: { createdAt: "desc" },
        select: { id: true, projectId: true, title: true },
      })
    : [];
  const docsByProject = new Map<string, Array<{ id: string; title: string; href: string }>>();
  for (const doc of visibleDocs) {
    const list = docsByProject.get(doc.projectId) ?? [];
    list.push({
      id: doc.id,
      title: doc.title,
      href: `/api/clients/${encodeURIComponent(decoded)}/documents/${doc.id}`,
    });
    docsByProject.set(doc.projectId, list);
  }
  const boards = await prisma.plannerBoard.findMany({
    where: { kind: "project", opsProjectId: { in: allProjectIds } },
    include: {
      columns: { orderBy: { sortOrder: "asc" }, select: { id: true, title: true } },
    },
  });

  const tasksByProjectId = new Map<string, PublicClientPortalTask[]>();

  for (const board of boards) {
    if (!board.opsProjectId) continue;
    const doneColId = findDoneColumnId(board.columns);
    const tasks = await prisma.plannerTask.findMany({
      where: {
        column: { boardId: board.id },
        linkedFromTaskId: null,
        ...(doneColId ? { columnId: { not: doneColId } } : {}),
      },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        title: true,
        summary: true,
        dueAt: true,
        column: { select: { title: true } },
        labels: {
          include: { label: { select: { name: true, color: true } } },
        },
      },
    });

    tasksByProjectId.set(
      board.opsProjectId,
      tasks.map((t) => ({
        id: t.id,
        title: t.title,
        summary: t.summary,
        columnTitle: t.column.title,
        dueAt: t.dueAt?.toISOString() ?? null,
        labels: t.labels.map((l) => ({ name: l.label.name, color: l.label.color })),
      }))
    );
  }

  const [dueById, hoursByProject] = await Promise.all([
    ensureOpsProjectDueDates(clientProjects.map((p) => ({ id: p.id, dueDate: p.dueDate }))),
    hoursLoggedByProjectIds(allProjectIds),
  ]);
  const mapped = clientProjects.map((p) => {
    const dueDate = dueById.get(p.id) ?? p.dueDate;
    return mapProject(
      { ...p, dueDate },
      tasksByProjectId.get(p.id) ?? [],
      deriveClientPortalLaneNumber(p.projectNumber, activeLaneCount),
      docsByProject.get(p.id) ?? [],
      hoursByProject.get(p.id) ?? 0
    );
  });

  const completedProjects = mapped.filter(isClientPortalCompletedProject);
  const hours = await getClientPortalHours({
    clientId: client.id,
    activeLaneCount,
    overtimeRateGbp: Number(client.commercial?.overtimeBillingGbp ?? 20),
  });
  const phaseAverages = await getClientPortalPhaseAverages(completedProjects);
  const meetingNotes = await listClientMeetingNotes(client.id);

  return {
    client: {
      name: client.name,
      companyName: client.companyName,
      logoUrl: client.logoUrl,
      logoBgColor: client.logoBgColor,
      logoTextTone: client.logoTextTone,
      activeLaneCount,
      links: parseClientDeliverables(client.clientLinks),
    },
    pipelineProjects: pipelineRows.map(serializePublicPipelineRow),
    activeProjects: mapped.filter(isClientPortalActiveProject),
    completedProjects,
    hours,
    phaseAverages,
    meetingNotes,
  };
}
