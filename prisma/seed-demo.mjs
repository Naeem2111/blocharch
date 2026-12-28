/**
 * Demo sample-data seed (idempotent, additive).
 *
 * To replace everything on the Neon `demo` branch with sample data, use
 * `npm run db:reset:demo -- --confirm` (see docs/DEMO_DATABASE.md).
 *
 * This command only adds missing sample rows. It runs against a local
 * database, or against a remote DATABASE_URL that Neon confirms is the
 * `demo` branch.
 *
 * Portals
 *   /clients/harbour-studio
 *   /clients/wright-cole
 *   /private/kloof-house
 */
import { PrismaClient } from "@prisma/client";
import crypto from "node:crypto";
import { randomBytes, scryptSync } from "node:crypto";
import { pathToFileURL } from "node:url";

let prisma;

const MARKER_KEY = "demo_tour_seed";
const HARBOUR_SLUG = "harbour-studio";
const WRIGHT_SLUG = "wright-cole";
const KLOOF_SLUG = "kloof-house";
const LOG_DAYS = 20;

const PLANNER_COLUMNS = [
  { title: "General", color: "#64748b", sortOrder: 0, linkedLabelName: null },
  { title: "This Week", color: "#3b82f6", sortOrder: 1, linkedLabelName: "This Week" },
  { title: "Tomorrow", color: "#0ea5e9", sortOrder: 2, linkedLabelName: "Tomorrow" },
  { title: "Urgent", color: "#f97316", sortOrder: 3, linkedLabelName: "Urgent" },
  { title: "Urgent Today", color: "#ef4444", sortOrder: 4, linkedLabelName: "Urgent Today" },
  { title: "Waiting", color: "#64748b", sortOrder: 5, linkedLabelName: "Waiting" },
  { title: "Done", color: "#22c55e", sortOrder: 6, linkedLabelName: null },
];

const PLANNER_LABELS = PLANNER_COLUMNS.filter((c) => c.linkedLabelName).map((c) => ({
  name: c.linkedLabelName,
  color: c.color,
}));

function hashPasswordScrypt(plain) {
  const salt = randomBytes(16);
  const hash = scryptSync(plain, salt, 32, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString("base64")}$${hash.toString("base64")}`;
}

// Sample dates were written around 19 Sep 2026. Shift them so that day is today.
const SAMPLE_ANCHOR = Date.UTC(2026, 8, 19);
const NOW = new Date();
const TODAY = new Date(Date.UTC(NOW.getUTCFullYear(), NOW.getUTCMonth(), NOW.getUTCDate()));
const DATE_SHIFT_MS = TODAY.getTime() - SAMPLE_ANCHOR;

function utcDate(y, m, d) {
  return new Date(Date.UTC(y, m - 1, d) + DATE_SHIFT_MS);
}

function atHour(date, hour) {
  const next = new Date(date);
  next.setUTCHours(hour, 0, 0, 0);
  return next;
}

function generatePassword() {
  return randomBytes(12).toString("base64url");
}

function addDays(date, days) {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function dateOnly(date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function recentWeekdays(count, from = new Date()) {
  const dates = [];
  const cursor = dateOnly(from);
  while (dates.length < count) {
    const day = cursor.getUTCDay();
    if (day !== 0 && day !== 6) dates.push(new Date(cursor));
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return dates.reverse();
}

async function ensureUser(username, password, role) {
  const existing = await prisma.user.findUnique({ where: { username } });
  if (existing) {
    if (existing.disabled || existing.role !== role) {
      return prisma.user.update({
        where: { id: existing.id },
        data: { disabled: false, role },
      });
    }
    return existing;
  }
  return prisma.user.create({
    data: {
      id: crypto.randomUUID(),
      username,
      passwordHash: hashPasswordScrypt(password),
      role,
      disabled: false,
    },
  });
}

async function ensureAthlete(user, { fullName, athleteCode, email }) {
  const existing = await prisma.opsAthlete.findUnique({ where: { userId: user.id } });
  if (existing) return existing;
  const byCode = await prisma.opsAthlete.findUnique({ where: { athleteCode } });
  if (byCode) return byCode;
  return prisma.opsAthlete.create({
    data: {
      userId: user.id,
      fullName,
      athleteCode,
      email,
      blocharchStartDate: recentWeekdays(LOG_DAYS, addDays(TODAY, -1))[0],
      baseMonthlyPayZar: 22000,
      monthlyHourCap: 160,
      overtimeRateZar: 200,
      privateWeeklyCapHours: 8,
      status: "active",
      profilePhotoBgColor: athleteCode === "ATH-D1" ? "#0ea5e9" : "#8b5cf6",
      profilePhotoTextTone: "light",
    },
  });
}

async function ensureBoard({ title, scope, kind, ownerId, athleteId, opsProjectId, isSystem, color }) {
  const existing = await prisma.plannerBoard.findFirst({
    where: {
      kind,
      ownerId,
      athleteId: athleteId ?? null,
      opsProjectId: opsProjectId ?? null,
      ...(kind === "custom" || kind === "project" ? { title } : {}),
    },
  });
  if (existing) {
    await ensureBoardScaffold(existing.id);
    return existing;
  }
  const board = await prisma.plannerBoard.create({
    data: {
      title,
      scope,
      kind,
      color: color ?? "#6366f1",
      ownerId,
      athleteId: athleteId ?? null,
      opsProjectId: opsProjectId ?? null,
      isSystem: Boolean(isSystem),
    },
  });
  await ensureBoardScaffold(board.id);
  return board;
}

async function ensureBoardScaffold(boardId) {
  const columns = await prisma.plannerColumn.findMany({ where: { boardId } });
  if (columns.length === 0) {
    await prisma.plannerColumn.createMany({
      data: PLANNER_COLUMNS.map((c) => ({ boardId, ...c })),
    });
  }
  const labels = await prisma.plannerLabel.findMany({ where: { boardId } });
  const have = new Set(labels.map((l) => l.name));
  for (const label of PLANNER_LABELS) {
    if (!have.has(label.name)) {
      await prisma.plannerLabel.create({ data: { boardId, ...label } });
    }
  }
}

async function columnByTitle(boardId, title) {
  return prisma.plannerColumn.findFirst({
    where: { boardId, title },
    select: { id: true },
  });
}

async function ensureTask(boardId, columnTitle, data) {
  const column = await columnByTitle(boardId, columnTitle);
  if (!column) return null;
  const existing = await prisma.plannerTask.findFirst({
    where: { column: { boardId }, title: data.title },
  });
  if (existing) return existing;
  const max = await prisma.plannerTask.aggregate({
    where: { columnId: column.id },
    _max: { sortOrder: true },
  });
  return prisma.plannerTask.create({
    data: {
      columnId: column.id,
      title: data.title,
      summary: data.summary ?? null,
      dueAt: data.dueAt ?? null,
      assigneeId: data.assigneeId ?? null,
      sortOrder: (max._max.sortOrder ?? -1) + 1,
    },
  });
}

async function ensureAssignment(projectId, athleteId, isPrimary) {
  await prisma.opsProjectAthleteAssignment.upsert({
    where: { projectId_athleteId: { projectId, athleteId } },
    update: { isPrimary, removedAt: null },
    create: { projectId, athleteId, isPrimary },
  });
}

async function seedUsersAndAthletes({ adminUsername, adminPassword, athletePassword }) {
  const logins = [];
  const create = async (username, password, role) => {
    const existing = await prisma.user.findUnique({ where: { username } });
    const user = await ensureUser(username, password, role);
    logins.push({ role, username, password: existing ? "(unchanged)" : password });
    return user;
  };

  const admin = await create(adminUsername, adminPassword, "admin");
  const athleteUser1 = await create("athlete01", athletePassword, "user");
  const athleteUser2 = await create("athlete02", athletePassword, "user");

  const maya = await ensureAthlete(athleteUser1, {
    fullName: "Maya Reed",
    athleteCode: "ATH-D1",
    email: "maya.reed@example.com",
  });
  const liam = await ensureAthlete(athleteUser2, {
    fullName: "Liam Nkosi",
    athleteCode: "ATH-D2",
    email: "liam.nkosi@example.com",
  });

  // The admin's own athlete profile, so My dashboard has sample work too.
  const lead = await ensureAthlete(admin, {
    fullName: "Demo Admin",
    athleteCode: "ATH-D0",
    email: "demo.admin@example.com",
  });

  return { admin, maya, liam, lead, logins };
}

async function seedOpsClients(athletes) {
  const harbour =
    (await prisma.opsClient.findUnique({ where: { slug: HARBOUR_SLUG } })) ??
    (await prisma.opsClient.create({
      data: {
        name: "Harbour Studio",
        companyName: "Harbour Studio Ltd",
        software: "Revit, AutoCAD",
        country: "UK",
        phone: "+44 20 7946 0018",
        slug: HARBOUR_SLUG,
        publicPortalEnabled: true,
        logoBgColor: "#0f766e",
        logoTextTone: "light",
        notes: "Demo UK production-lane client for portal walkthroughs.",
        contacts: {
          create: [
            { name: "Elena Harbour", email: "elena@harbourstudio.example", sortOrder: 0 },
            { name: "Tom Graves", email: "tom@harbourstudio.example", sortOrder: 1 },
          ],
        },
        commercial: {
          create: {
            pricingTier: "tier_30",
            tierPercent: 30,
            laneCostGbp: 2041,
            overtimeBillingGbp: 20,
            activeLaneCount: 1,
            notes: "One lane so monthly hours can show overtime in the portal.",
          },
        },
      },
    }));

  if (!harbour.publicPortalEnabled || harbour.slug !== HARBOUR_SLUG) {
    await prisma.opsClient.update({
      where: { id: harbour.id },
      data: { publicPortalEnabled: true, slug: HARBOUR_SLUG },
    });
  }
  if (!(await prisma.opsClientCommercialProfile.findUnique({ where: { clientId: harbour.id } }))) {
    await prisma.opsClientCommercialProfile.create({
      data: {
        clientId: harbour.id,
        pricingTier: "tier_30",
        tierPercent: 30,
        laneCostGbp: 2041,
        overtimeBillingGbp: 20,
        activeLaneCount: 1,
      },
    });
  }
  await prisma.opsClientCommercialProfile.update({
    where: { clientId: harbour.id },
    data: { activeLaneCount: 1 },
  });

  const wright =
    (await prisma.opsClient.findUnique({ where: { slug: WRIGHT_SLUG } })) ??
    (await prisma.opsClient.create({
      data: {
        name: "Wright & Cole",
        companyName: "Wright & Cole Architects",
        software: "Archicad",
        country: "UK",
        slug: WRIGHT_SLUG,
        publicPortalEnabled: true,
        logoBgColor: "#1d4ed8",
        logoTextTone: "light",
        notes: "Second demo client so ops filters are not a single-client view.",
        contacts: {
          create: [{ name: "Priya Cole", email: "priya@wrightcole.example", sortOrder: 0 }],
        },
        commercial: {
          create: {
            pricingTier: "tier_25",
            tierPercent: 25,
            laneCostGbp: 2187,
            overtimeBillingGbp: 20,
            activeLaneCount: 1,
          },
        },
      },
    }));

  const harbourContacts = await prisma.opsClientContact.findMany({
    where: { clientId: harbour.id },
    orderBy: { sortOrder: "asc" },
  });
  const wrightContacts = await prisma.opsClientContact.findMany({
    where: { clientId: wright.id },
    orderBy: { sortOrder: "asc" },
  });

  const projects = await seedOpsProjects({
    harbour,
    wright,
    harbourLead: harbourContacts[0] ?? null,
    wrightLead: wrightContacts[0] ?? null,
    maya: athletes.maya,
    liam: athletes.liam,
    lead: athletes.lead,
  });

  await seedPipeline(harbour.id);
  await seedSubmissions({ harbour, wright, projects, maya: athletes.maya, liam: athletes.liam, lead: athletes.lead });
  await seedCheckInsAndNotifications({ projects, maya: athletes.maya, liam: athletes.liam });

  return { harbour, wright, projects };
}

async function seedOpsProjects({ harbour, wright, harbourLead, wrightLead, maya, liam, lead }) {
  const specs = [
    {
      clientId: harbour.id,
      athlete: maya,
      lead: harbourLead,
      name: "14 Narrow Street warehouse",
      projectNumber: "DEMO-1401",
      address: "14 Narrow Street, London E14 8BP",
      stage: "proposed_drawings",
      status: "in_progress",
      complexity: "high",
      start: utcDate(2026, 8, 4),
      due: utcDate(2026, 9, 25),
      progress: 62,
      quoted: 80,
      description: "Existing warehouse conversion to live/work. Proposed drawings in review.",
      deliverables: [
        { label: "Existing GA pack", url: "https://www.blocharch.com/" },
        { label: "Proposed elevations (WIP)", url: null },
      ],
    },
    {
      clientId: harbour.id,
      athlete: liam,
      lead: harbourLead,
      name: "9 Cable Street loft",
      projectNumber: "DEMO-1402",
      address: "9 Cable Street, London E1 8EZ",
      stage: "tender_construction_pack",
      status: "waiting_on_feedback",
      complexity: "medium",
      start: utcDate(2026, 7, 14),
      due: utcDate(2026, 9, 30),
      progress: 88,
      quoted: 64,
      description: "Tender pack paused pending client joinery decisions.",
      deliverables: [{ label: "Tender issue v2", url: "https://www.blocharch.com/" }],
    },
    {
      clientId: harbour.id,
      athlete: maya,
      lead: harbourLead,
      name: "22 Wapping High Street",
      projectNumber: "DEMO-1390",
      address: "22 Wapping High Street, London E1W 1NG",
      stage: "survey_conversion",
      status: "completed",
      complexity: "low",
      start: utcDate(2026, 8, 24),
      due: utcDate(2026, 9, 12),
      completed: utcDate(2026, 9, 9),
      progress: 100,
      quoted: 40,
      beatenDays: 3,
      beatenMinutes: 3 * 24 * 60,
      description: "Survey conversion completed three days early.",
      deliverables: [{ label: "Issued survey pack", url: "https://www.blocharch.com/" }],
    },
    {
      clientId: wright.id,
      athlete: liam,
      lead: wrightLead,
      name: "The Coach House, Richmond",
      projectNumber: "DEMO-2201",
      address: "The Coach House, Richmond TW9 1AA",
      stage: "survey_conversion",
      status: "in_progress",
      complexity: "medium",
      start: utcDate(2026, 9, 1),
      due: utcDate(2026, 10, 10),
      progress: 28,
      quoted: 48,
      description: "New Wright & Cole pack — survey conversion underway.",
      deliverables: [{ label: "Point-cloud register", url: null }],
    },
    {
      clientId: wright.id,
      athlete: maya,
      lead: wrightLead,
      name: "5 Kew Green mews",
      projectNumber: "DEMO-2190",
      address: "5 Kew Green, Richmond TW9 3AA",
      stage: "existing_drawings",
      status: "completed",
      complexity: "medium",
      start: utcDate(2026, 8, 24),
      due: utcDate(2026, 9, 15),
      completed: utcDate(2026, 9, 14),
      progress: 100,
      quoted: 36,
      beatenDays: 1,
      beatenMinutes: 24 * 60,
      description: "Existing drawings issued a day ahead of the deadline.",
      deliverables: [{ label: "Existing drawings", url: "https://www.blocharch.com/" }],
    },
    {
      clientId: wright.id,
      athlete: liam,
      lead: wrightLead,
      name: "18 Ham Common cottage",
      projectNumber: "DEMO-2185",
      address: "18 Ham Common, Richmond TW10 7HS",
      stage: "planning_submission",
      status: "completed",
      complexity: "medium",
      start: utcDate(2026, 8, 24),
      due: utcDate(2026, 9, 8),
      completed: utcDate(2026, 9, 10),
      progress: 100,
      quoted: 30,
      description: "Planning submission completed after a late client revision.",
      deliverables: [{ label: "Planning pack", url: "https://www.blocharch.com/" }],
    },
    {
      clientId: harbour.id,
      athlete: lead,
      lead: harbourLead,
      name: "3 Millwall Dock office",
      projectNumber: "DEMO-1410",
      address: "3 Millwall Dock, London E14 9TS",
      stage: "existing_drawings",
      status: "in_progress",
      complexity: "medium",
      start: utcDate(2026, 8, 31),
      due: utcDate(2026, 9, 29),
      progress: 45,
      quoted: 40,
      description: "Existing drawings for a dockside office refit.",
      deliverables: [{ label: "Existing plans (WIP)", url: null }],
    },
    {
      clientId: wright.id,
      athlete: lead,
      lead: wrightLead,
      name: "12 Petersham Road house",
      projectNumber: "DEMO-2195",
      address: "12 Petersham Road, Richmond TW10 6UX",
      stage: "proposed_drawings",
      status: "completed",
      complexity: "low",
      start: utcDate(2026, 8, 24),
      due: utcDate(2026, 9, 11),
      completed: utcDate(2026, 9, 9),
      progress: 100,
      quoted: 24,
      beatenDays: 2,
      beatenMinutes: 2 * 24 * 60,
      description: "Proposed drawings delivered two days early.",
      deliverables: [{ label: "Proposed drawings", url: "https://www.blocharch.com/" }],
    },
  ];

  const created = {};
  for (const spec of specs) {
    let project = await prisma.opsProject.findFirst({
      where: { clientId: spec.clientId, projectNumber: spec.projectNumber },
    });
    const data = {
      clientId: spec.clientId,
      assignedAthleteId: spec.athlete.id,
      projectLeadContactId: spec.lead?.id ?? null,
      projectLead: spec.lead?.name ?? "Elena Harbour",
      name: spec.name,
      projectNumber: spec.projectNumber,
      address: spec.address,
      complexity: spec.complexity,
      currentStage: spec.stage,
      currentStatus: spec.status,
      startDate: spec.start,
      dueDate: atHour(spec.due, 15),
      athleteDueDate: atHour(spec.due, 15),
      progressPercent: spec.progress,
      quotedHours: spec.quoted,
      completedAt: spec.completed ? atHour(spec.completed, 15) : null,
      deadlineBeatenDays: spec.beatenDays ?? null,
      deadlineBeatenMinutes: spec.beatenMinutes ?? null,
      clientDescription: spec.description,
      clientDeliverables: spec.deliverables,
    };
    if (!project) {
      project = await prisma.opsProject.create({ data });
    } else if (!project.clientDescription) {
      project = await prisma.opsProject.update({
        where: { id: project.id },
        data: {
          clientDescription: spec.description,
          clientDeliverables: spec.deliverables,
          quotedHours: spec.quoted,
          progressPercent: spec.progress,
        },
      });
    }
    await ensureAssignment(project.id, spec.athlete.id, true);
    created[spec.projectNumber] = project;
  }
  return created;
}

async function seedPipeline(harbourId) {
  const rows = [
    {
      name: "36 Rotherhithe Street",
      address: "36 Rotherhithe Street, London SE16 5PP",
      description: "Survey conversion after the next coordination meeting.",
      expectedStage: "survey_conversion",
      targetStartDate: utcDate(2026, 10, 6),
      targetDueDate: utcDate(2026, 10, 24),
      sortOrder: 0,
    },
    {
      name: "1 Shad Thames penthouse",
      address: "1 Shad Thames, London SE1 2AT",
      description: "Proposed drawings once planning sketches are signed off.",
      expectedStage: "proposed_drawings",
      targetStartDate: utcDate(2026, 10, 13),
      targetDueDate: utcDate(2026, 11, 14),
      sortOrder: 1,
    },
    {
      name: "Limehouse Basin studio",
      address: "Limehouse Basin, London E14 8BT",
      description: "Dates to be confirmed — holding slot for next month.",
      expectedStage: "survey_conversion",
      targetStartDate: null,
      targetDueDate: null,
      sortOrder: 2,
    },
  ];
  for (const row of rows) {
    const existing = await prisma.opsPipelineProject.findFirst({
      where: { clientId: harbourId, name: row.name, convertedAt: null },
    });
    if (!existing) {
      await prisma.opsPipelineProject.create({
        data: { clientId: harbourId, visibleToClient: true, ...row },
      });
    }
  }
}

async function seedSubmissions({ harbour, wright, projects, maya, liam, lead }) {
  const days = recentWeekdays(LOG_DAYS, addDays(TODAY, -1));
  const harbourActive = projects["DEMO-1401"];
  const harbourTender = projects["DEMO-1402"];
  const wrightActive = projects["DEMO-2201"];
  if (!harbourActive || !harbourTender || !wrightActive) return;

  const finished = (number) => projects[number];
  const openOn = (project, day) => project && project.completedAt && day <= dateOnly(project.completedAt);

  const plans = [
    {
      athlete: maya,
      hours: 8,
      note: "Narrow Street warehouse drawings.",
      pick: (day, i) => {
        if (openOn(finished("DEMO-1390"), day) && i % 2 === 0) return finished("DEMO-1390");
        if (openOn(finished("DEMO-2190"), day) && i % 2 === 1) return finished("DEMO-2190");
        return harbourActive;
      },
      backlogged: [6],
    },
    {
      athlete: liam,
      hours: 6.5,
      note: "Tender pack and survey conversion.",
      pick: (day, i) => {
        if (openOn(finished("DEMO-2185"), day) && i % 2 === 0) return finished("DEMO-2185");
        return i % 3 === 0 ? wrightActive : harbourTender;
      },
      backlogged: [3, 11, 15],
    },
    {
      athlete: lead,
      hours: 5,
      note: "Review and coordination on sample packs.",
      pick: (day) => (openOn(finished("DEMO-2195"), day) ? finished("DEMO-2195") : finished("DEMO-1410")),
      backlogged: [9],
    },
  ];

  const taskFor = {
    survey_conversion: "plans",
    existing_drawings: "sections",
    proposed_drawings: "elevations",
    planning_submission: "review_qa",
    tender_construction_pack: "joinery_drawings",
  };

  for (let i = 0; i < days.length; i++) {
    const day = days[i];
    for (const plan of plans) {
      const project = plan.pick(day, i);
      if (!project) continue;
      const late = plan.backlogged.includes(i);
      const createdAt = atHour(late ? addDays(day, 1) : day, 16);
      const sub = await prisma.opsDailySubmission.upsert({
        where: { athleteId_submissionDate: { athleteId: plan.athlete.id, submissionDate: day } },
        update: {},
        create: {
          athleteId: plan.athlete.id,
          submissionDate: day,
          totalHours: plan.hours,
          dailyNote: plan.note,
          isBackloggedSession: late,
          lockedAt: addDays(day, 2),
          createdAt,
        },
      });
      const existing = await prisma.opsSubmissionLineItem.count({ where: { submissionId: sub.id } });
      if (existing > 0) continue;
      const task = taskFor[project.currentStage] ?? "plans";
      const target = project.progressPercent ?? 50;
      await prisma.opsSubmissionLineItem.create({
        data: {
          submissionId: sub.id,
          clientId: project.clientId === wright.id ? wright.id : harbour.id,
          projectId: project.id,
          projectPhase: project.currentStage,
          taskType: task,
          taskTypes: [task],
          hoursWorked: plan.hours,
          completionPercent: Math.min(target, Math.max(10, Math.round((target * (i + 1)) / days.length))),
          urgencyStatus: project.id === harbourActive.id && i === days.length - 1 ? "critical" : "normal",
          completedSummary: `Progress on ${project.name}.`,
          createdAt,
        },
      });
    }
  }

  // Keep quotes close to the logged hours so pack performance reads realistically.
  const quoteFactor = {
    "DEMO-1390": 1.15,
    "DEMO-2190": 1.1,
    "DEMO-2185": 0.9,
    "DEMO-2195": 1.2,
    "DEMO-1401": 1.6,
    "DEMO-1402": 1.15,
    "DEMO-2201": 3,
    "DEMO-1410": 2.2,
  };
  for (const [number, factor] of Object.entries(quoteFactor)) {
    const project = projects[number];
    if (!project) continue;
    const logged = await prisma.opsSubmissionLineItem.aggregate({
      where: { projectId: project.id },
      _sum: { hoursWorked: true },
    });
    const hours = Number(logged._sum.hoursWorked ?? 0);
    if (hours <= 0) continue;
    await prisma.opsProject.update({
      where: { id: project.id },
      data: { quotedHours: Math.round(hours * factor) },
    });
  }
}

async function seedCheckInsAndNotifications({ projects, maya, liam }) {
  const harbourActive = projects["DEMO-1401"];
  if (!harbourActive) return;

  const pendingStart = utcDate(2026, 9, 22);
  pendingStart.setUTCHours(10, 0, 0, 0);
  const existingPending = await prisma.opsCheckInRequest.findFirst({
    where: { athleteId: maya.id, reason: "Joinery set-out clash on Narrow Street" },
  });
  if (!existingPending) {
    await prisma.opsCheckInRequest.create({
      data: {
        source: "book_a_call",
        athleteId: maya.id,
        projectId: harbourActive.id,
        reason: "Joinery set-out clash on Narrow Street",
        contextNotes: "Need 20 minutes with Elena before issuing proposed elevations.",
        requestedStartAt: pendingStart,
        requestedEndAt: new Date(pendingStart.getTime() + 30 * 60 * 1000),
        status: "pending",
      },
    });
  }

  const confirmedStart = utcDate(2026, 9, 17);
  confirmedStart.setUTCHours(15, 0, 0, 0);
  const existingConfirmed = await prisma.opsCheckInRequest.findFirst({
    where: { athleteId: liam.id, reason: "Weekly production check-in" },
  });
  if (!existingConfirmed) {
    await prisma.opsCheckInRequest.create({
      data: {
        source: "daily_log",
        athleteId: liam.id,
        projectId: projects["DEMO-1402"]?.id ?? null,
        reason: "Weekly production check-in",
        contextNotes: "Tender pack waiting on client joinery sign-off.",
        requestedStartAt: confirmedStart,
        requestedEndAt: new Date(confirmedStart.getTime() + 30 * 60 * 1000),
        status: "confirmed",
        zoomLink: "https://zoom.us/j/0000000000",
        resolvedAt: utcDate(2026, 9, 16),
      },
    });
  }

  const notifs = [
    {
      athleteId: maya.id,
      projectId: harbourActive.id,
      type: "check_in_request",
      title: "Check-in requested — Narrow Street",
      message: "Maya asked for a 30-minute call on the joinery clash.",
      actionRequired: "Schedule or decline in Check-in requests.",
    },
    {
      athleteId: liam.id,
      projectId: projects["DEMO-1402"]?.id ?? null,
      type: "review_request",
      title: "Tender pack waiting on feedback",
      message: "9 Cable Street loft is paused at 88% pending joinery decisions.",
    },
  ];
  for (const n of notifs) {
    const exists = await prisma.opsNotification.findFirst({ where: { title: n.title } });
    if (!exists) await prisma.opsNotification.create({ data: n });
  }

  const athleteNotifs = [
    {
      athleteId: maya.id,
      type: "admin_message",
      title: "Welcome to the demo workspace",
      message: "Log hours on Narrow Street and open the Harbour Studio portal to see progress.",
      linkPath: "/dashboard/athlete/projects",
    },
    {
      athleteId: liam.id,
      type: "task_assigned",
      title: "Coach House survey assigned",
      message: "Wright & Cole — The Coach House is on your board for this week.",
      linkPath: "/dashboard/athlete/projects",
    },
  ];
  for (const n of athleteNotifs) {
    const exists = await prisma.opsAthleteNotification.findFirst({
      where: { athleteId: n.athleteId, title: n.title },
    });
    if (!exists) await prisma.opsAthleteNotification.create({ data: n });
  }
}

async function seedPlanner({ admin, maya, liam, projects }) {
  await ensureBoard({
    title: "Blocharch Outbox",
    scope: "team",
    kind: "blocharch_outbox",
    ownerId: admin.id,
    isSystem: true,
    color: "#f59e0b",
  });

  const mayaPersonal = await ensureBoard({
    title: "Personal",
    scope: "personal",
    kind: "custom",
    ownerId: maya.userId,
    athleteId: maya.id,
    color: "#64748b",
  });
  const liamPersonal = await ensureBoard({
    title: "Personal",
    scope: "personal",
    kind: "custom",
    ownerId: liam.userId,
    athleteId: liam.id,
    color: "#64748b",
  });

  const harbourActive = projects["DEMO-1401"];
  if (harbourActive) {
    const projectBoard = await ensureBoard({
      title: "14 Narrow Street warehouse",
      scope: "team",
      kind: "project",
      ownerId: admin.id,
      athleteId: maya.id,
      opsProjectId: harbourActive.id,
      color: "#06b6d4",
    });
    await ensureTask(projectBoard.id, "This Week", {
      title: "Issue proposed south elevation",
      summary: "Client-facing sheet for Harbour Studio portal.",
      dueAt: utcDate(2026, 9, 23),
      assigneeId: maya.userId,
    });
    await ensureTask(projectBoard.id, "Waiting", {
      title: "Confirm glazing spec with Elena",
      summary: "Blocked until Friday call.",
      dueAt: utcDate(2026, 9, 22),
      assigneeId: maya.userId,
    });
    await ensureTask(projectBoard.id, "Done", {
      title: "Existing GA pack issued",
      summary: "Uploaded as a portal deliverable.",
      assigneeId: maya.userId,
    });
  }

  await ensureTask(mayaPersonal.id, "Urgent Today", {
    title: "Upload Narrow Street WIP elevations",
    summary: "Before the 10:00 check-in.",
    dueAt: utcDate(2026, 9, 19),
    assigneeId: maya.userId,
  });
  await ensureTask(liamPersonal.id, "This Week", {
    title: "Trace Coach House existing walls",
    summary: "Wright & Cole survey conversion.",
    dueAt: utcDate(2026, 9, 24),
    assigneeId: liam.userId,
  });
}

async function seedPrivate({ maya }) {
  let client = await prisma.privateClient.findUnique({ where: { slug: KLOOF_SLUG } });
  if (!client) {
    client = await prisma.privateClient.create({
      data: {
        name: "Daniel & Ruth Whitfield",
        contactEmail: "daniel.whitfield@example.com",
        contactPhone: "+27 82 000 0100",
        slug: KLOOF_SLUG,
        portalEnabled: true,
        notes: "Demo Cape Town private-project portal.",
      },
    });
  } else if (!client.portalEnabled) {
    client = await prisma.privateClient.update({
      where: { id: client.id },
      data: { portalEnabled: true },
    });
  }

  let project = await prisma.privateProject.findFirst({
    where: { clientId: client.id, name: "47A Kloof Road, Fresnaye" },
  });
  if (!project) {
    project = await prisma.privateProject.create({
      data: {
        clientId: client.id,
        assignedAthleteId: maya.id,
        name: "47A Kloof Road, Fresnaye",
        address: "47A Kloof Road, Fresnaye, Cape Town",
        projectType: "residential_extension",
        designStage: "design_review",
        status: "active",
        feeZar: 420000,
        costZar: 168000,
        clientDescription: "First-floor extension and kitchen remodel. Design review with the family this week.",
        briefReceivedAt: utcDate(2026, 7, 8),
        stageStartedAt: utcDate(2026, 9, 13),
        dueDate: utcDate(2026, 11, 20),
        stageNotes: "Client reviewing glazing options before design development.",
        manualProgressPercent: 48,
      },
    });
  } else if (!project.clientDescription) {
    project = await prisma.privateProject.update({
      where: { id: project.id },
      data: {
        clientDescription:
          "First-floor extension and kitchen remodel. Design review with the family this week.",
      },
    });
  }

  await prisma.privateProjectAthleteAssignment.upsert({
    where: { projectId_athleteId: { projectId: project.id, athleteId: maya.id } },
    update: { isPrimary: true, removedAt: null },
    create: { projectId: project.id, athleteId: maya.id, isPrimary: true },
  });

  const updates = [
    { title: "Site measure-up complete", body: "Full existing fabric recorded.", occurredAt: utcDate(2026, 7, 12) },
    { title: "Concept issued", body: "Two massing options shared with the family.", occurredAt: utcDate(2026, 8, 4) },
    {
      title: "Design review in progress",
      body: "Refining the street elevation after last week's comments.",
      occurredAt: utcDate(2026, 9, 13),
    },
  ];
  for (const u of updates) {
    const exists = await prisma.privateProjectUpdate.findFirst({
      where: { projectId: project.id, title: u.title },
    });
    if (!exists) {
      await prisma.privateProjectUpdate.create({
        data: { projectId: project.id, clientVisible: true, ...u },
      });
    } else if (!exists.clientVisible) {
      await prisma.privateProjectUpdate.update({
        where: { id: exists.id },
        data: { clientVisible: true },
      });
    }
  }

  const openAction = await prisma.privateActionItem.findFirst({
    where: { projectId: project.id, title: { contains: "glazing" } },
  });
  if (!openAction) {
    await prisma.privateActionItem.create({
      data: {
        projectId: project.id,
        title: "Confirm glazing budget before we freeze the street elevation.",
        clientFacing: true,
      },
    });
  } else if (openAction.completedAt) {
    await prisma.privateActionItem.update({
      where: { id: openAction.id },
      data: { completedAt: null, clientFacing: true },
    });
  }

  const doneAction = await prisma.privateActionItem.findFirst({
    where: { projectId: project.id, title: "Share title deed" },
  });
  if (!doneAction) {
    await prisma.privateActionItem.create({
      data: {
        projectId: project.id,
        title: "Share title deed",
        clientFacing: true,
        completedAt: utcDate(2026, 9, 11),
      },
    });
  }

  const doc = await prisma.privateProjectDocument.findFirst({
    where: { projectId: project.id, title: "Concept pack" },
  });
  if (!doc) {
    await prisma.privateProjectDocument.create({
      data: {
        projectId: project.id,
        title: "Concept pack",
        originalName: "kloof-concept-pack.pdf",
        fileUrl: "https://www.blocharch.com/",
        mimeType: "application/pdf",
        clientVisible: true,
      },
    });
  }

  const hourDays = [utcDate(2026, 9, 8), utcDate(2026, 9, 10), utcDate(2026, 9, 15)];
  for (const workDate of hourDays) {
    const exists = await prisma.privateHourLog.findFirst({
      where: { projectId: project.id, athleteId: maya.id, workDate },
    });
    if (!exists) {
      await prisma.privateHourLog.create({
        data: {
          projectId: project.id,
          athleteId: maya.id,
          workDate,
          hours: 3.5,
          notes: "Design review drawings.",
        },
      });
    }
  }

  const expense = await prisma.privateProjectExpense.findFirst({
    where: { projectId: project.id, description: "Land surveyor" },
  });
  if (!expense) {
    await prisma.privateProjectExpense.create({
      data: {
        projectId: project.id,
        description: "Land surveyor",
        amountZar: 12500,
        expenseDate: utcDate(2026, 7, 20),
        kind: "third_party",
        designStage: "site_measure_up",
      },
    });
  }
}

const SAMPLE_PRACTICES = [
  ["Northbank Architects", "architecture_firm", "Amelia Hart", "12 Bankside, London SE1 9TG", 51.5075, -0.0985],
  ["Linden Row Studio", "architecture_firm", "Oliver Grant", "40 Linden Gardens, London W2 4EU", 51.5112, -0.1998],
  ["Fenwick & Moss", "architecture_firm", "Clara Fenwick", "8 Clerkenwell Green, London EC1R 0DP", 51.5229, -0.1058],
  ["Quayside Design Office", "architecture_firm", "Jonah Price", "21 Wapping Wall, London E1W 3SG", 51.5066, -0.0497],
  ["Ashgrove Practice", "architecture_firm", "Nadia Shah", "5 Ashgrove Road, London NW2 3AD", 51.5512, -0.2101],
  ["Holloway Atelier", "architecture_firm", "Ben Carter", "110 Holloway Road, London N7 8JE", 51.5478, -0.1052],
  ["Meridian Works", "architecture_firm", "Isla Moore", "3 Greenwich Church Street, London SE10 9BJ", 51.4816, -0.0106],
  ["Copperleaf Architects", "architecture_firm", "Samir Patel", "17 Battersea Park Road, London SW11 4NG", 51.4781, -0.1502],
  ["Elmstead Studio", "architecture_firm", "Grace Ellis", "9 Richmond Hill, Richmond TW10 6QX", 51.4551, -0.2985],
  ["Bramble & Finch", "architecture_firm", "Leo Finch", "22 Camden High Street, London NW1 0JH", 51.5355, -0.1398],
  ["Westgate Form", "architecture_firm", "Hana Kim", "60 Fulham Road, London SW3 6HH", 51.4912, -0.1712],
  ["Stonebridge Partners", "architecture_firm", "Marcus Reid", "14 Borough High Street, London SE1 9QQ", 51.5045, -0.0905],
  ["Kestrel Architecture", "architecture_firm", "Freya Lund", "31 Kingsland Road, London E2 8AA", 51.5285, -0.0778],
  ["Alder & Vane", "architecture_firm", "Theo Vane", "7 Putney High Street, London SW15 1RT", 51.4655, -0.2155],
  ["Marlow Interiors", "interior_design", "Sophie Marlow", "25 Marylebone High Street, London W1U 4QB", 51.5205, -0.1518],
  ["Juniper Interiors", "interior_design", "Aisha Bello", "11 Islington Green, London N1 2XH", 51.5368, -0.1028],
  ["Velvet Oak Studio", "interior_design", "Chloe Adams", "48 King's Road, London SW3 4UD", 51.4898, -0.1648],
  ["Hearth & Loom", "interior_design", "Ruby Clarke", "19 Bermondsey Street, London SE1 3XF", 51.5021, -0.0812],
  ["Riverline Developments", "development", "James Holt", "2 Canada Square, London E14 5AB", 51.5052, -0.0198],
  ["Parkside Homes", "development", "Emma Walsh", "30 Clapham Common South Side, London SW4 9BL", 51.4618, -0.1388],
  ["Thamesgate Living", "development", "Daniel Okoro", "6 Wandsworth High Street, London SW18 4LA", 51.4568, -0.1918],
  ["Oakfield Residential", "development", "Lucy Bennett", "15 Hampstead High Street, London NW3 1QA", 51.5558, -0.1768],
];

/** Fictional practices for the directory, map, and lead nurturing. */
async function seedDirectory() {
  for (const [name, practiceType, contact, address, latitude, longitude] of SAMPLE_PRACTICES) {
    const slug = name.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const url = `manual://blocarch/practice/${slug}`;
    const domain = `${slug}.example.com`;
    await prisma.architect.upsert({
      where: { url },
      update: {},
      create: {
        url,
        name,
        practiceType,
        website: `https://${domain}`,
        socials: [],
        email: `${contact.split(" ")[0].toLowerCase()}@${domain}`,
        address,
        contact,
        phone: "+44 20 7946 0000",
        description: `${name} is a fictional sample practice for the demo workspace.`,
        yearsActive: "8",
        staff: "12",
        awards: [],
        latitude,
        longitude,
        geocodedAt: TODAY,
      },
    });
    await prisma.lead.upsert({
      where: { architectUrl: url },
      update: {},
      create: { architectUrl: url, stage: "cold", rating: 0 },
    });
  }
  return SAMPLE_PRACTICES.length;
}

const SAMPLE_APPLICANTS = [
  ["Thandi Mokoena", "Cape Town, South Africa", ["Revit", "AutoCAD"], "from_5_under_10", 6, "full_time", "to_review", 1],
  ["Ruan van Wyk", "Stellenbosch, South Africa", ["Archicad", "SketchUp"], "from_3_under_5", 4, "part_time", "potential", 3],
  ["Ayesha Khan", "Johannesburg, South Africa", ["Revit", "Enscape"], "ten_plus", 11, "full_time", "shortlisted", 5],
  ["Sipho Dlamini", "Durban, South Africa", ["AutoCAD", "Rhino"], "under_3", 2, "after_hours", "to_review", 6],
  ["Megan Fourie", "Pretoria, South Africa", ["Revit", "Navisworks"], "from_5_under_10", 8, "full_time", "on_bench", 12],
  ["Kabelo Ndlovu", "Cape Town, South Africa", ["Vectorworks", "AutoCAD"], "from_3_under_5", 3.5, "needs_confirmation", "onboarding", 9],
];

async function seedRecruitment() {
  for (const [i, row] of SAMPLE_APPLICANTS.entries()) {
    const [fullName, location, software, experience, years, availability, status, daysAgo] = row;
    const sourceApplicationId = `DEMO-APP-${String(i + 1).padStart(3, "0")}`;
    const email = `${fullName.toLowerCase().replace(/[^a-z]+/g, ".")}@example.com`;
    const phone = `+27 82 000 01${String(10 + i)}`;
    const availabilitySubmitted = availability === "needs_confirmation" ? "Flexible" : availability.replace(/_/g, " ");
    const services = "Production drawings and BIM modelling";
    await prisma.recruitmentApplication.upsert({
      where: { sourceApplicationId },
      update: {},
      create: {
        sourceApplicationId,
        status,
        fullName,
        email,
        phoneRaw: phone,
        phoneE164: phone.replace(/\s/g, ""),
        location,
        software,
        softwareRaw: software.join(", "),
        experience,
        experienceRaw: `${years} years`,
        experienceYears: years,
        availabilitySubmitted,
        confirmedAvailability: availability,
        services,
        answers: [
          { question: "Full name", answer: fullName },
          { question: "Email", answer: email },
          { question: "Location", answer: location },
          { question: "Software", answer: software.join(", ") },
          { question: "Years of experience", answer: `${years} years` },
          { question: "Availability", answer: availabilitySubmitted },
          { question: "Services", answer: services },
        ],
        documents: [],
        submittedAt: atHour(addDays(TODAY, -daysAgo), 9),
      },
    });
  }
  return SAMPLE_APPLICANTS.length;
}

async function seedLeadNurture() {
  const alreadyDemo = await prisma.lead.count({
    where: { notes: "Demo tour sample outreach." },
  });
  if (alreadyDemo >= 8) return { updated: alreadyDemo };

  const cold = await prisma.lead.findMany({
    where: {
      stage: "cold",
      touchCount: 0,
      architectUrl: { startsWith: "manual://blocarch/practice/" },
      architect: { deletedAt: null, email: { endsWith: ".example.com" } },
    },
    orderBy: { architectUrl: "asc" },
    take: 18,
    include: { architect: { select: { name: true, email: true, contact: true, url: true } } },
  });
  if (cold.length < 8) return { updated: 0 };

  const today = utcDate(2026, 9, 19);
  const scenarios = [
    { stage: "first_email_sent", type: "first_email", daysAgo: 12, followUpIn: 5, rating: 3 },
    { stage: "follow_up_sent", type: "follow_up_email", daysAgo: 4, followUpIn: 3, rating: 4 },
    { stage: "follow_up_due", type: "first_email", daysAgo: 8, followUpIn: 0, rating: 3 },
    { stage: "follow_up_due", type: "follow_up_email", daysAgo: 10, followUpIn: -2, rating: 2 },
    { stage: "positive_reply", type: "inbound_reply", daysAgo: 2, followUpIn: 7, rating: 5, inbound: true },
    { stage: "interested", type: "call", daysAgo: 1, followUpIn: 4, rating: 5 },
    { stage: "targeted", type: "note", daysAgo: 0, followUpIn: 14, rating: 4 },
    { stage: "negative_reply", type: "inbound_reply", daysAgo: 6, followUpIn: null, rating: 1, inbound: true },
  ];

  let updated = 0;
  for (let i = 0; i < scenarios.length; i++) {
    const lead = cold[i];
    const s = scenarios[i];
    const contactDate = addDays(today, -s.daysAgo);
    const followUpDueAt = s.followUpIn == null ? null : addDays(today, s.followUpIn);
    const already = await prisma.leadOutreachLog.count({ where: { leadId: lead.id } });
    if (already > 0) continue;

    await prisma.leadOutreachLog.create({
      data: {
        leadId: lead.id,
        stageAtLog: s.stage === "follow_up_due" ? "first_email_sent" : s.stage,
        communicationType: s.type,
        direction: s.inbound ? "inbound" : "outbound",
        contactPerson: lead.architect.contact,
        emailAddress: lead.architect.email,
        subject: s.inbound ? "Re: Blocharch introduction" : "Introduction — Blocharch production support",
        messageBody: s.inbound
          ? "Thanks — happy to look at this in more detail next week."
          : "Demo outreach log for the lead-nurturing walkthrough.",
        contactDate,
        followUpDueAt,
        nextAction: s.followUpIn == null ? null : "Follow up from Lead nurturing",
      },
    });
    await prisma.lead.update({
      where: { id: lead.id },
      data: {
        stage: s.stage,
        rating: s.rating,
        lastContactedAt: contactDate,
        lastEmailedAt: s.inbound ? lead.lastEmailedAt : contactDate,
        lastCommunicationType: s.type,
        touchCount: s.inbound ? 1 : 1,
        followUpDueAt,
        nextAction: s.followUpIn == null ? null : "Follow up",
        notes: "Demo tour sample outreach.",
      },
    });
    updated += 1;
  }
  return { updated };
}

async function seedCatalogAndFx() {
  const customPhase = await prisma.opsCatalogPhase.findFirst({
    where: { label: "BIM coordination pack" },
  });
  if (!customPhase) {
    await prisma.opsCatalogPhase.create({
      data: { label: "BIM coordination pack", sortOrder: 80 },
    });
  }
  const customType = await prisma.opsCatalogWorkType.findFirst({
    where: { label: "Clash detection" },
  });
  if (!customType) {
    await prisma.opsCatalogWorkType.create({
      data: { label: "Clash detection", sortOrder: 80 },
    });
  }

  const month = new Date(Date.UTC(TODAY.getUTCFullYear(), TODAY.getUTCMonth(), 1));
  const fx = await prisma.opsExchangeRate.findFirst({
    where: { effectiveMonth: month, rateType: "reporting", activeFlag: true },
  });
  if (!fx) {
    await prisma.opsExchangeRate.create({
      data: {
        effectiveMonth: month,
        gbpToZarRate: 23.45,
        rateType: "reporting",
        activeFlag: true,
      },
    });
  }
}

/** Seed sample data into the database behind `client`. */
export async function runDemoSeed(client, options = {}) {
  prisma = client;
  const adminUsername = (options.adminUsername || process.env.DEMO_ADMIN_USERNAME || "demo-admin")
    .trim()
    .toLowerCase();
  const adminPassword = (options.adminPassword || process.env.DEMO_ADMIN_PASSWORD || "").trim() || generatePassword();
  const athletePassword = (options.athletePassword || process.env.DEMO_ATHLETE_PASSWORD || "").trim() || generatePassword();

  const people = await seedUsersAndAthletes({ adminUsername, adminPassword, athletePassword });
  const ops = await seedOpsClients(people);
  await seedPlanner({ admin: people.admin, maya: people.maya, liam: people.liam, projects: ops.projects });
  await seedPrivate({ maya: people.maya });
  const practices = await seedDirectory();
  const leads = await seedLeadNurture();
  const applicants = await seedRecruitment();
  await seedCatalogAndFx();

  await prisma.opsAppSetting.upsert({
    where: { key: MARKER_KEY },
    update: { value: new Date().toISOString() },
    create: { key: MARKER_KEY, value: new Date().toISOString() },
  });

  return {
    ok: true,
    logins: people.logins,
    portals: {
      ops: [`/clients/${HARBOUR_SLUG}`, `/clients/${WRIGHT_SLUG}`],
      private: [`/private/${KLOOF_SLUG}`],
    },
    practices,
    leadsUpdated: leads.updated,
    applicants,
  };
}

async function main() {
  const { assertSafeSeedTarget } = await import("../scripts/demo-target.mjs");
  const url = await assertSafeSeedTarget(process.env.DATABASE_URL);
  const client = new PrismaClient({ datasourceUrl: url });
  try {
    console.log(JSON.stringify(await runDemoSeed(client), null, 2));
  } finally {
    await client.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error("Demo seed failed:", err?.message ?? err);
    process.exit(1);
  });
}
