import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import {
  buildAthletePerformance,
  previousPeriod,
  summarizeTeam,
} from "@/lib/athlete-performance";
import { requireOpsOverviewSession } from "@/lib/ops-access";

export async function GET(request: NextRequest) {
  const gate = await requireOpsOverviewSession(request);
  if (gate instanceof NextResponse) return gate;

  const params = request.nextUrl.searchParams;
  const filters = {
    clientId: params.get("clientId"),
    stage: params.get("stage"),
    complexity: params.get("complexity"),
    from: params.get("from"),
    to: params.get("to"),
  };
  const report = await buildAthletePerformance(filters);
  const from = report.filters.from;
  const to = report.filters.to;
  const previous = from && to ? previousPeriod(from, to) : null;
  const previousReport = previous
    ? await buildAthletePerformance({ ...filters, from: previous.from, to: previous.to })
    : null;
  return NextResponse.json({
    ...report,
    team: summarizeTeam(report.athletes),
    previousTeam: previousReport ? summarizeTeam(previousReport.athletes) : null,
    previousRange: previous,
  });
}
