import fs from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";
import packageJson from "../../../../package.json";
import type { PublicHealthComponentDto, PublicHealthResponseDto } from "@/app/DTOs";
import { getAppEnvironment, hasConfiguredAppEnvironment } from "@lufa/database/appEnvironment";
import { getDatabaseProvider } from "@lufa/database";
import { withErrorLog } from "@/lib/errorLog";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const SERVICE_NAME = "lufa-api";
const EXPECTED_CRONS = [
  { path: "/api/cron/import-players", schedule: "0 6 * * *" },
  { path: "/api/cron/weekly-digest", schedule: "0 8 * * 1" },
];

function noStoreHeaders() {
  return {
    "Cache-Control": "no-store, max-age=0",
  };
}

function getEnvironment() {
  return getAppEnvironment();
}

function getConfigurationComponent(): PublicHealthComponentDto {
  const configured =
    hasConfiguredAppEnvironment() &&
    Boolean(process.env.JWT_SECRET) &&
    Boolean(process.env.INSTITUTIONAL_APP_URL || process.env.NEXT_PUBLIC_APP_URL);

  return {
    id: "configuration",
    status: configured ? "ok" : "degraded",
    detail: configured ? "Required configuration is present" : "Required configuration is incomplete",
  };
}

async function getDatabaseComponent(): Promise<PublicHealthComponentDto> {
  const provider = getDatabaseProvider();
  if (provider === "postgres" ? !process.env.DATABASE_URL : !process.env.MONGODB_URI) {
    return {
      id: "database",
      status: "degraded",
      detail: `Database is not configured (${provider})`,
    };
  }

  try {
    const { getReportingRepository } = await import("@lufa/database/repositories/reporting");
    await getReportingRepository().checkDatabaseHealth();

    return {
      id: "database",
      status: "ok",
      detail: `Database is reachable (${provider})`,
    };
  } catch (error) {
    console.error("[HEALTH] la base no responde", error);
    return {
      id: "database",
      status: "degraded",
      detail: `Database is not available (${provider})`,
    };
  }
}

async function readConfiguredCrons(): Promise<Array<{ path: string; schedule: string }>> {
  try {
    const raw = await fs.readFile(path.join(process.cwd(), "vercel.json"), "utf8");
    const parsed = JSON.parse(raw) as { crons?: Array<{ path?: string; schedule?: string }> };

    return (parsed.crons || [])
      .filter((cron) => cron.path && cron.schedule)
      .map((cron) => ({ path: cron.path!, schedule: cron.schedule! }));
  } catch {
    return [];
  }
}

async function getScheduledJobsComponent(): Promise<PublicHealthComponentDto> {
  const configuredCrons = await readConfiguredCrons();
  const configured = EXPECTED_CRONS.every((expected) =>
    configuredCrons.some((cron) => cron.path === expected.path && cron.schedule === expected.schedule),
  );

  return {
    id: "scheduled-jobs",
    status: configured ? "ok" : "degraded",
    detail: configured ? "Scheduled jobs are configured" : "Scheduled jobs need attention",
  };
}

async function handleGET() {
  const components: PublicHealthComponentDto[] = [
    {
      id: "app",
      status: "ok",
      detail: "Application is reachable",
    },
    getConfigurationComponent(),
    await getDatabaseComponent(),
    await getScheduledJobsComponent(),
  ];
  const status = components.every((component) => component.status === "ok") ? "ok" : "degraded";
  const body: PublicHealthResponseDto = {
    status,
    service: SERVICE_NAME,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    environment: getEnvironment(),
    version: packageJson.version,
    components,
  };

  return NextResponse.json(
    {
      success: status === "ok",
      data: body,
    },
    {
      status: status === "ok" ? 200 : 503,
      headers: noStoreHeaders(),
    },
  );
}

export const GET = withErrorLog(handleGET);
