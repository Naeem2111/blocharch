import Link from "next/link";

export type AthleteNavItem = {
  href: string;
  label: string;
};

export const ATHLETE_NAV: AthleteNavItem[] = [
  { href: "/dashboard/athlete", label: "My dashboard" },
  { href: "/dashboard/athlete/submissions", label: "Daily log" },
  { href: "/dashboard/athlete/projects", label: "My projects" },
  { href: "/dashboard/athlete/projects/completed", label: "Completed projects" },
  { href: "/dashboard/athlete/private", label: "Private work" },
  { href: "/dashboard/athlete/notifications", label: "My notifications" },
  { href: "/dashboard/planner?area=team&athlete=me&view=planner", label: "Project planner" },
];

export function AthleteSubNav({ pathname }: { pathname: string }) {
  return (
    <nav
      className="mb-4 flex gap-1.5 overflow-x-auto [-ms-overflow-style:none] [scrollbar-width:none] md:flex-wrap md:overflow-visible [&::-webkit-scrollbar]:hidden"
      aria-label="Athlete workspace"
    >
      {ATHLETE_NAV.map((item) => {
        const active =
          item.href === "/dashboard/athlete"
            ? pathname === "/dashboard/athlete"
            : item.href === "/dashboard/athlete/private"
              ? pathname === "/dashboard/athlete/private" ||
                pathname.startsWith("/dashboard/athlete/private/")
              : item.href === "/dashboard/athlete/projects"
                ? pathname === "/dashboard/athlete/projects"
              : item.href.startsWith("/dashboard/planner")
                ? pathname.startsWith("/dashboard/planner")
                : pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
              active
                ? "bg-white/15 text-white"
                : "text-slate-400 hover:bg-white/[0.06] hover:text-slate-200"
            }`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
