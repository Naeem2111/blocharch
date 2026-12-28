import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { verifySessionToken, type SessionRole } from "@/lib/session-token";
import { isDemoMode } from "@/lib/demo-mode";
import {
  canAccessModule,
  canAccessOpsApiPath,
  canAccessOpsDashboardPath,
  defaultDashboardPath,
  isAdminApiPath,
  isAdminDashboardPath,
  isAthleteApiPath,
  isAthleteDashboardPath,
  isMarketingApiPath,
  isMarketingDashboardPath,
  isOpsApiPath,
  isOpsDashboardPath,
  isPlannerApiPath,
  isPlannerDashboardPath,
  isContentGeneratorDashboardPath,
  isPrivateApiPath,
  isPrivateDashboardPath,
  isPrivatePublicApiPath,
} from "@/lib/permissions";

const AUTH_COOKIE = "blocarch_session";

function roleFromPayload(payload: { role: SessionRole } | null): SessionRole | null {
  return payload?.role ?? null;
}

export async function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const isApi = path.startsWith("/api/");
  const cookie = request.cookies.get(AUTH_COOKIE)?.value;
  const payload = cookie ? await verifySessionToken(cookie) : null;
  const isAuthenticated = payload !== null;
  const role = roleFromPayload(payload);
  const username = payload?.uname ?? null;

  // /login: never redirect authenticated users here — RSC flight requests break on 302.
  // Server `app/login/page.tsx` calls redirect() when a session exists instead.
  if (path === "/login") {
    return NextResponse.next();
  }

  const isN8nPath = path.startsWith("/api/n8n/");
  const apiKey = request.headers.get("x-api-key") || request.nextUrl.searchParams.get("apiKey");
  const n8nAuthorized =
    isN8nPath &&
    !isDemoMode() &&
    process.env.N8N_API_KEY &&
    apiKey &&
    apiKey === process.env.N8N_API_KEY;

  if ((isAdminDashboardPath(path) || isAdminApiPath(path)) && !n8nAuthorized) {
    if (!role || !canAccessModule(role, "admin", username)) {
      if (isApi) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      return NextResponse.redirect(new URL(defaultDashboardPath(role ?? "user", username), request.url));
    }
  }

  if ((isMarketingDashboardPath(path) || isMarketingApiPath(path)) && !n8nAuthorized) {
    if (!role || !canAccessModule(role, "marketing", username)) {
      if (isApi) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      return NextResponse.redirect(new URL(defaultDashboardPath(role ?? "user", username), request.url));
    }
  }

  if ((isPlannerDashboardPath(path) || isPlannerApiPath(path)) && !n8nAuthorized) {
    if (!role || !canAccessModule(role, "planner", username)) {
      if (isApi) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      return NextResponse.redirect(new URL(defaultDashboardPath(role ?? "user", username), request.url));
    }
  }

  if ((isOpsDashboardPath(path) || isOpsApiPath(path)) && !n8nAuthorized) {
    const allowed = isOpsApiPath(path)
      ? role != null && canAccessOpsApiPath(role, path)
      : role != null && canAccessOpsDashboardPath(role, path);
    if (!allowed) {
      if (isApi) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      return NextResponse.redirect(new URL(defaultDashboardPath(role ?? "user", username), request.url));
    }
  }

  if ((isAthleteDashboardPath(path) || isAthleteApiPath(path)) && !n8nAuthorized) {
    if (!role || !canAccessModule(role, "athlete_portal", username)) {
      if (isApi) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      return NextResponse.redirect(new URL(defaultDashboardPath(role ?? "user", username), request.url));
    }
  }

  if (isContentGeneratorDashboardPath(path) && role && !canAccessModule(role, "content", username)) {
    return NextResponse.redirect(new URL(defaultDashboardPath(role, username), request.url));
  }

  const publicPrivatePortalApi = isPrivatePublicApiPath(path);

  if ((isPrivateDashboardPath(path) || isPrivateApiPath(path)) && !n8nAuthorized && !publicPrivatePortalApi) {
    const athleteProjectFiles =
      /^\/api\/private\/projects\/[^/]+\/documents(\/[^/]+)?$/.test(path) &&
      role != null &&
      canAccessModule(role, "athlete_portal", username);
    if (!athleteProjectFiles && (!role || !canAccessModule(role, "private_work", username))) {
      if (isApi) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      return NextResponse.redirect(new URL(defaultDashboardPath(role ?? "user", username), request.url));
    }
  }

  const isProtected = path.startsWith("/dashboard") || path.startsWith("/api/") || path === "/";
  if (isProtected && !isAuthenticated && !n8nAuthorized && !publicPrivatePortalApi) {
    if (isApi) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const login = new URL("/login", request.url);
    if (path !== "/") login.searchParams.set("from", path);
    return NextResponse.redirect(login);
  }

  if (path === "/") {
    return NextResponse.redirect(new URL(defaultDashboardPath(role ?? "user", username), request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/",
    "/login",
    "/dashboard/:path*",
    "/api/practices/:path*",
    "/api/stats",
    "/api/leads/:path*",
    "/api/workflow/:path*",
    "/api/templates",
    "/api/n8n/:path*",
    "/api/geocode/:path*",
    "/api/marketing/:path*",
    "/api/recruitment/:path*",
    "/api/me",
    "/api/me/preferences",
    "/api/admin/:path*",
    "/api/planner/:path*",
    "/api/ops/:path*",
    "/api/athlete/:path*",
    "/api/private/:path*",
    "/api/google/:path*",
  ],
};
