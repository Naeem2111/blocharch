/**
 * Replace all data on the Neon `demo` branch with sample data.
 *
 *   npm run db:reset:demo                 # show the target, change nothing
 *   npm run db:reset:demo -- --confirm    # wipe the demo branch and seed it
 *
 * Options
 *   --project-id <id>   Neon project id (default: the project named "blocharch")
 *   --org-id <id>       Neon organization to search for that project
 *   --local-url <url>   Use a localhost database instead of Neon (testing)
 *
 * Environment
 *   DEMO_ADMIN_USERNAME   default "demo-admin"
 *   DEMO_ADMIN_PASSWORD   generated when unset
 *   DEMO_ATHLETE_PASSWORD generated when unset
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import {
  assertConnectedBranch,
  isLocalDatabase,
  parseDatabaseUrl,
  resolveNeonDemoTarget,
} from "./demo-target.mjs";
import { runDemoSeed } from "../prisma/seed-demo.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function parseArgs(argv) {
  const args = { confirm: false };
  const valued = { "--project-id": "projectId", "--org-id": "orgId", "--local-url": "localUrl" };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--confirm") {
      args.confirm = true;
    } else if (valued[arg]) {
      const value = argv[++i];
      if (!value || value.startsWith("--")) throw new Error(`${arg} needs a value.`);
      args[valued[arg]] = value;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  return args;
}

function resolveTarget(args) {
  if (args.localUrl) {
    if (!isLocalDatabase(args.localUrl)) throw new Error("--local-url only accepts a localhost database.");
    const url = parseDatabaseUrl(args.localUrl);
    return { url: args.localUrl, host: url.host, label: `local database ${url.pathname.slice(1)}` };
  }
  const target = resolveNeonDemoTarget(args);
  return { ...target, label: `Neon branch ${target.branchName} (${target.branchId}) in project ${target.projectId}` };
}

function pushSchema(url) {
  const prismaCli = path.join(root, "node_modules", "prisma", "build", "index.js");
  const result = spawnSync(process.execPath, [prismaCli, "db", "push", "--skip-generate"], {
    cwd: root,
    env: { ...process.env, DATABASE_URL: url },
    stdio: ["ignore", "inherit", "inherit"],
  });
  if (result.status !== 0) throw new Error("Could not apply the schema to the demo database.");
}

async function wipe(prisma, branchId) {
  await prisma.$transaction(
    async (tx) => {
      if (branchId) await assertConnectedBranch(tx, branchId);
      const tables = await tx.$queryRaw`
        SELECT tablename FROM pg_tables
        WHERE schemaname = current_schema() AND tablename <> '_prisma_migrations'`;
      if (tables.length === 0) return;
      const list = tables.map((t) => `"${t.tablename.replace(/"/g, '""')}"`).join(", ");
      await tx.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
    },
    { timeout: 120_000 },
  );
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  for (const key of ["DEMO_ADMIN_PASSWORD", "DEMO_ATHLETE_PASSWORD"]) {
    const value = process.env[key]?.trim();
    if (value && value.length < 8) throw new Error(`${key} must be at least 8 characters.`);
  }
  const username = (process.env.DEMO_ADMIN_USERNAME || "demo-admin").trim().toLowerCase();
  if (!/^[a-z0-9_@.-]{2,64}$/.test(username) || username === "athlete01" || username === "athlete02") {
    throw new Error("DEMO_ADMIN_USERNAME must be 2–64 letters, digits, or _ @ . - and differ from the athlete logins.");
  }
  const target = resolveTarget(args);
  const prisma = new PrismaClient({ datasourceUrl: target.url });
  try {
    if (target.branchId) await assertConnectedBranch(prisma, target.branchId);
    console.log(`Target: ${target.label} at ${target.host}`);
    if (!args.confirm) {
      console.log("Nothing changed. Run again with --confirm to replace all data on this database with sample data.");
      return;
    }

    if (target.branchId) {
      console.log(`Restore point before reset: ${target.branchId}@${new Date().toISOString()}`);
    }
    pushSchema(target.url);
    await wipe(prisma, target.branchId);
    const result = await runDemoSeed(prisma);

    const admins = await prisma.user.count({ where: { role: "admin" } });
    if (admins !== 1) throw new Error(`Expected one admin account after reset, found ${admins}.`);
    console.log(JSON.stringify(result, null, 2));
    console.log("Save these logins now. Generated passwords are shown only once.");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("Demo reset failed:", err?.message ?? err);
  process.exit(1);
});
