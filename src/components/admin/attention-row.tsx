import Link from "next/link";
import { ArrowUpRight, CheckCircle2 } from "lucide-react";
import type { ReactNode } from "react";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/** One "needs attention" line: icon, title, count badge, link, optional chips. Shared by /admin and the dashboard. */
export function Row({
  href,
  icon,
  title,
  detail,
  count,
  tone,
  children,
}: {
  href: string;
  icon: ReactNode;
  title: string;
  detail: string;
  count: number;
  tone: BadgeTone;
  children?: ReactNode;
}) {
  const clear = count === 0;
  return (
    <li className="rounded-2xl bg-alabaster p-3 sm:p-3.5">
      <div className="flex items-center gap-3">
        <div
          className={cn(
            "flex h-9 w-9 shrink-0 items-center justify-center rounded-full",
            clear ? "bg-sage/35 text-emerald-800" : tone === "danger" ? "bg-coral/35 text-rose-800" : "bg-amber-soft/40 text-amber-800",
          )}
        >
          {clear ? <CheckCircle2 className="h-4 w-4" /> : icon}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-charcoal">{title}</p>
          <p className="text-xs text-stone-500">{detail}</p>
        </div>
        <Badge tone={clear ? "success" : tone} className="shrink-0 tabular-nums">
          {count.toLocaleString("en-US")}
        </Badge>
        <Link
          href={href}
          aria-label={`Open: ${title}`}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-charcoal border border-line hover:bg-stone-50"
        >
          <ArrowUpRight className="h-4 w-4" />
        </Link>
      </div>
      {children ? <div className="mt-2.5 flex flex-wrap gap-1.5 pl-12">{children}</div> : null}
    </li>
  );
}

export const chip =
  "inline-flex items-center rounded-full border border-line bg-white px-2.5 py-1 text-[11px] font-semibold text-stone-700 hover:bg-stone-50";

