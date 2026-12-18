const COMPLEXITY_TONE: Record<string, { background: string; border: string; color: string }> = {
  high: { background: "rgba(239, 68, 68, 0.18)", border: "rgba(248, 113, 113, 0.55)", color: "#fca5a5" },
  medium: { background: "rgba(245, 158, 11, 0.2)", border: "rgba(251, 191, 36, 0.55)", color: "#fbbf24" },
  low: { background: "rgba(34, 197, 94, 0.16)", border: "rgba(74, 222, 128, 0.5)", color: "#86efac" },
  all: { background: "rgba(148, 163, 184, 0.14)", border: "rgba(148, 163, 184, 0.4)", color: "#cbd5e1" },
};

export function ComplexityBadge({ value, label }: { value: string; label: string }) {
  const tone = COMPLEXITY_TONE[value] ?? COMPLEXITY_TONE.all;
  return (
    <span
      className="inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold"
      style={{ backgroundColor: tone.background, borderColor: tone.border, color: tone.color }}
    >
      {label}
    </span>
  );
}
