function flagOn(value: string | undefined): boolean {
  const normalized = (value || "").trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes";
}

/**
 * True when this deployment is the isolated demo environment (demo.blocharch.com).
 * Demo mode shows the demo banner and turns off integrations that reach live
 * services (Google Calendar, Drive, Sheets, n8n).
 */
export function isDemoMode(): boolean {
  return flagOn(process.env.NEXT_PUBLIC_BLOCHARCH_DEMO_MODE) || flagOn(process.env.BLOCHARCH_DEMO_MODE);
}
