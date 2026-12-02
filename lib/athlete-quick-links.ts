export type AthleteQuickLink = {
  label: string;
  url: string;
};

export const ATHLETE_QUICK_LINK_SLOTS = ["Founder Zoom", "Athlete Manager Zoom"] as const;

export function emptyAthleteQuickLinkSlots(): AthleteQuickLink[] {
  return ATHLETE_QUICK_LINK_SLOTS.map((label) => ({ label, url: "" }));
}

function httpUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  return url.toString().slice(0, 2048);
}

export function athleteQuickLinkSlots(raw: unknown): AthleteQuickLink[] {
  const items = Array.isArray(raw) ? raw : [];
  return ATHLETE_QUICK_LINK_SLOTS.map((fallback, index) => {
    const item = items[index];
    const label =
      item && typeof item === "object" && "label" in item ? String(item.label ?? "").trim().slice(0, 80) : "";
    const urlRaw = item && typeof item === "object" && "url" in item ? String(item.url ?? "") : "";
    return { label: label || fallback, url: httpUrl(urlRaw) ?? "" };
  });
}

export function parseAthleteQuickLinks(raw: unknown): AthleteQuickLink[] {
  return athleteQuickLinkSlots(raw).filter((link) => link.url);
}

export function normalizeAthleteQuickLinks(raw: unknown): { links: AthleteQuickLink[] } | { error: string } {
  if (raw == null) return { links: emptyAthleteQuickLinkSlots() };
  if (!Array.isArray(raw)) return { error: "Quick links must be a list" };
  if (raw.length > 2) return { error: "An athlete can have two quick links" };
  const links = ATHLETE_QUICK_LINK_SLOTS.map((fallback, index) => {
    const item = raw[index];
    const label =
      item && typeof item === "object" && "label" in item ? String(item.label ?? "").trim().slice(0, 80) : "";
    const urlRaw = item && typeof item === "object" && "url" in item ? String(item.url ?? "").trim() : "";
    return { label: label || fallback, urlRaw };
  });
  const saved: AthleteQuickLink[] = [];
  for (const link of links) {
    if (!link.urlRaw) {
      saved.push({ label: link.label, url: "" });
      continue;
    }
    const url = httpUrl(link.urlRaw);
    if (!url) return { error: "Each quick link needs a full http or https address" };
    saved.push({ label: link.label, url });
  }
  return { links: saved };
}
