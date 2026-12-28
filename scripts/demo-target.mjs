/**
 * Resolves and verifies the database a demo seed or reset may write to.
 *
 * Remote targets are always looked up through the Neon CLI and must be the
 * non-default `demo` branch. Local targets must be on localhost.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export const DEMO_PROJECT_NAME = "blocharch";
export const DEMO_BRANCH_NAME = "demo";
export const DEMO_DATABASE_NAME = "neondb";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export function parseDatabaseUrl(raw) {
  let url;
  try {
    url = new URL(String(raw || "").trim());
  } catch {
    throw new Error("The database URL is missing or invalid.");
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new Error("The database URL must be a postgres:// or postgresql:// URL.");
  }
  return url;
}

export function isLocalDatabase(raw) {
  const url = parseDatabaseUrl(raw);
  // A `host` query parameter can redirect the connection elsewhere.
  if (url.searchParams.has("host") || url.searchParams.has("hostaddr")) return false;
  return LOCAL_HOSTS.has(url.hostname.toLowerCase());
}

/** Neon endpoint id, ignoring the -pooler suffix. */
function endpointId(host) {
  return String(host || "").toLowerCase().split(".")[0].replace(/-pooler$/, "");
}

export function readEnvFileValue(file, key) {
  const full = path.resolve(process.cwd(), file);
  if (!fs.existsSync(full)) return "";
  for (const line of fs.readFileSync(full, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (match && match[1] === key) return match[2].trim().replace(/^(['"])(.*)\1$/, "$2");
  }
  return "";
}

let neonCommand;

function run(command, args) {
  const windows = process.platform === "win32";
  return spawnSync(command, windows ? args.map((a) => (/[\s&|<>^]/.test(a) ? `"${a}"` : a)) : args, {
    encoding: "utf8",
    shell: windows,
    env: { ...process.env, NO_COLOR: "1" },
    maxBuffer: 20 * 1024 * 1024,
  });
}

function resolveNeonCommand() {
  if (neonCommand) return neonCommand;
  for (const candidate of ["neon", "neonctl"]) {
    const probe = run(candidate, ["--version"]);
    if (!probe.error && probe.status === 0) {
      neonCommand = { command: candidate, prefix: [] };
      return neonCommand;
    }
  }
  neonCommand = { command: "npx", prefix: ["--yes", "neonctl@9"] };
  return neonCommand;
}

function neon(args, globals = []) {
  const { command, prefix } = resolveNeonCommand();
  const result = run(command, [...prefix, "--no-color", ...globals, ...args]);
  if (result.error || result.status !== 0) {
    const detail = (result.stderr || result.stdout || result.error?.message || "").trim();
    throw new Error(`Neon CLI failed (${args.slice(0, 2).join(" ")}):\n${detail}`);
  }
  return result.stdout.trim();
}

function neonJson(args) {
  const out = neon(args, ["-o", "json"]);
  try {
    return JSON.parse(out);
  } catch {
    throw new Error(`Neon CLI returned unexpected output for ${args.slice(0, 2).join(" ")}.`);
  }
}

function listProjects(orgId) {
  const data = neonJson(["projects", "list", ...(orgId ? ["--org-id", orgId] : [])]);
  if (Array.isArray(data)) return data;
  return Object.values(data ?? {}).filter(Array.isArray).flat();
}

function resolveProjectId({ projectId, orgId }) {
  if (projectId) return projectId;
  const matches = listProjects(orgId).filter((p) => p?.name === DEMO_PROJECT_NAME);
  if (matches.length === 1) return matches[0].id;
  if (matches.length === 0) {
    throw new Error(`No Neon project named "${DEMO_PROJECT_NAME}" was found. Pass --project-id <id>.`);
  }
  throw new Error(`More than one Neon project is named "${DEMO_PROJECT_NAME}". Pass --project-id <id>.`);
}

/** Look up the Neon demo branch and return its connection details. */
export function resolveNeonDemoTarget({ projectId, orgId } = {}) {
  const project = resolveProjectId({ projectId, orgId });
  const { branches = [] } = neonJson(["api", `/projects/${project}/branches`, "--query=limit=1000"]);
  const { endpoints = [] } = neonJson(["api", `/projects/${project}/endpoints`]);

  const demo = branches.find((b) => b.name === DEMO_BRANCH_NAME);
  if (!demo) throw new Error(`Neon project ${project} has no "${DEMO_BRANCH_NAME}" branch.`);
  if (demo.default || demo.primary) {
    throw new Error(`Refusing: the "${DEMO_BRANCH_NAME}" branch is the project's default branch.`);
  }
  if (demo.protected) throw new Error(`Refusing: the "${DEMO_BRANCH_NAME}" branch is protected.`);
  if (!demo.parent_id && demo.init_source !== "schema-only") {
    throw new Error(`Refusing: the "${DEMO_BRANCH_NAME}" branch is a root branch.`);
  }

  const production = branches.filter((b) => b.id !== demo.id && (b.default || b.primary || b.name === "production"));
  if (production.length === 0) throw new Error("Refusing: could not identify the production branch to compare against.");

  const demoEndpoints = endpoints.filter((e) => e.branch_id === demo.id && e.type === "read_write");
  if (demoEndpoints.length === 0) throw new Error(`The "${DEMO_BRANCH_NAME}" branch has no read-write compute.`);
  const otherEndpointIds = new Set(endpoints.filter((e) => e.branch_id !== demo.id).map((e) => e.id));

  const url = neon([
    "connection-string",
    demo.id,
    "--project-id",
    project,
    "--database-name",
    DEMO_DATABASE_NAME,
    "--endpoint-type",
    "read_write",
    "--prisma",
  ]);
  const parsed = parseDatabaseUrl(url);
  const id = endpointId(parsed.hostname);
  if (!demoEndpoints.some((e) => e.id === id) || otherEndpointIds.has(id)) {
    throw new Error("Refusing: the connection string does not point at the demo branch.");
  }

  return { url, projectId: project, branchId: demo.id, branchName: demo.name, host: parsed.hostname };
}

/** Confirm the open connection really is the expected Neon branch. */
export async function assertConnectedBranch(prisma, branchId) {
  const rows = await prisma.$queryRaw`SELECT current_setting('neon.branch_id', true) AS branch`;
  const connected = rows[0]?.branch;
  if (connected !== branchId) {
    throw new Error(`Refusing: connected to Neon branch ${connected || "unknown"} instead of ${branchId}.`);
  }
}

/** Guard for the additive demo seed. */
export async function assertSafeSeedTarget(rawUrl) {
  const url = (rawUrl || readEnvFileValue(".env", "DATABASE_URL")).trim();
  if (!url) throw new Error("DATABASE_URL is not set.");
  if (isLocalDatabase(url)) return url;

  const host = parseDatabaseUrl(url).hostname;
  if (!host.endsWith(".neon.tech")) {
    throw new Error(`Refusing to seed ${host}: only localhost or the Neon "${DEMO_BRANCH_NAME}" branch is allowed.`);
  }
  const target = resolveNeonDemoTarget({ projectId: process.env.NEON_PROJECT_ID || undefined });
  if (endpointId(host) !== endpointId(target.host)) {
    throw new Error(`Refusing to seed ${host}: it is not the Neon "${DEMO_BRANCH_NAME}" branch.`);
  }
  return target.url;
}
