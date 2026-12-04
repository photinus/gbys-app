import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  CreditCard,
  HeartHandshake,
  MailX,
  RotateCcw,
  ShieldCheck,
  UserRoundCheck,
} from "lucide-react";
import { Row, chip } from "@/components/admin/attention-row";
import { Badge } from "@/components/ui/badge";
import { buttonStyles } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { KpiCard } from "@/components/ui/kpi-card";
import type { StaffActivity, StaffSeasonActivity, TaskItem } from "@/lib/dal/staff-activity";
import { formatDate } from "@/lib/format";
import { limitChips } from "@/lib/staff-activity";

const MAX_SEASONS = 6;

function Chips({ items }: { items: TaskItem[] }) {
  const { shown, more } = limitChips(items);
  return (
    <>
      {shown.map((i) => (
        <Link key={i.href + i.label} href={i.href} className={chip}>
          {i.label} · {i.count}
        </Link>
      ))}
      {more > 0 ? <span className="px-1 py-1 text-[11px] font-semibold text-stone-500">+{more} more</span> : null}
    </>
  );
}

/**
 * Staff band on the dashboard (board and program admins only; the page decides who gets one).
 * Staff-facing wording: "scholarship" is fine here, families never see these rows.
 */
export function StaffActivitySection({ a }: { a: StaffActivity }) {
  const t = a.tasks;
  const b = a.board;
  const programTotal = t.requests.total + t.unpaid.total + t.refundedLive.total + t.disputes.total + t.roleSignups.total;
  const boardTotal = b ? b.pendingCredentials + b.expiringCredentials + b.pendingHours + b.bouncedEmails : 0;
  const total = programTotal + boardTotal;
  const first = (items: TaskItem[], fallback: string) => items[0]?.href ?? fallback;

  return (
    <section aria-labelledby="program-activity" className="space-y-4" data-testid="staff-activity">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="program-activity" className="text-sm font-bold uppercase tracking-wider text-stone-400">
          Program activity
        </h2>
        <Badge tone="neutral">
          {a.scope === "board" ? "Board" : "Program admin"} · {a.programCount === 1 ? "1 program" : `${a.programCount} programs`}
        </Badge>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4" data-testid="staff-totals">
        <KpiCard label="Registered" value={a.totals.registered} hint="in open seasons" tone="periwinkle" icon={<UserRoundCheck className="h-5 w-5" />} />
        <KpiCard label="Paid" value={a.totals.paid} hint="incl. waived" tone="sage" icon={<CheckCircle2 className="h-5 w-5" />} />
        <KpiCard label="Still owing" value={a.totals.owing} hint="unpaid or pending" tone="amber" icon={<Clock className="h-5 w-5" />} />
        <KpiCard label="Fee help requests" value={a.totals.requests} hint="waiting for a decision" tone="coral" icon={<HeartHandshake className="h-5 w-5" />} />
      </div>

      <div className="grid grid-cols-1 items-start gap-4 sm:gap-6 lg:grid-cols-2">
        <Card data-testid="staff-attention">
          <CardHeader
            title="Pending tasks"
            description={total === 0 ? "Nothing is waiting on you right now" : "What needs a decision or follow-up"}
            action={<Badge tone={total === 0 ? "success" : "warning"}>{total === 0 ? "All clear" : `${total.toLocaleString("en-US")} open`}</Badge>}
          />
          {total === 0 ? (
            <p className="flex items-center gap-2 text-sm text-stone-600">
              <CheckCircle2 className="h-4 w-4 text-emerald-700" aria-hidden /> No pending tasks. All caught up.
            </p>
          ) : (
            <ul className="space-y-2.5">
              {t.requests.total > 0 ? (
                <Row
                  href={first(t.requests.items, "/programs")}
                  icon={<HeartHandshake className="h-4 w-4" />}
                  title="Scholarship requests"
                  detail="Families asking for help with the fee"
                  count={t.requests.total}
                  tone="warning"
                >
                  <Chips items={t.requests.items} />
                </Row>
              ) : null}
              {t.unpaid.total > 0 ? (
                <Row
                  href={first(t.unpaid.items, "/programs")}
                  icon={<CreditCard className="h-4 w-4" />}
                  title="Unpaid in open seasons"
                  detail="Registered athletes who have not paid yet"
                  count={t.unpaid.total}
                  tone="warning"
                >
                  <Chips items={t.unpaid.items} />
                </Row>
              ) : null}
              {t.refundedLive.total > 0 ? (
                <Row
                  href={first(t.refundedLive.items, "/programs")}
                  icon={<RotateCcw className="h-4 w-4" />}
                  title="Refunded, still on roster"
                  detail="Fully refunded but not cancelled yet"
                  count={t.refundedLive.total}
                  tone="warning"
                >
                  <Chips items={t.refundedLive.items} />
                </Row>
              ) : null}
              {t.disputes.total > 0 ? (
                <Row
                  href={first(t.disputes.items, "/programs")}
                  icon={<AlertTriangle className="h-4 w-4" />}
                  title="Card disputes"
                  detail="A family disputed a card payment"
                  count={t.disputes.total}
                  tone="danger"
                >
                  <Chips items={t.disputes.items} />
                </Row>
              ) : null}
              {t.roleSignups.total > 0 ? (
                <Row
                  href={first(t.roleSignups.items, "/admin/volunteer-roles")}
                  icon={<UserRoundCheck className="h-4 w-4" />}
                  title="Volunteer role sign-ups"
                  detail="Volunteers waiting for you to approve their role"
                  count={t.roleSignups.total}
                  tone="warning"
                >
                  <Chips items={t.roleSignups.items} />
                </Row>
              ) : null}
              {b && b.pendingCredentials > 0 ? (
                <Row href="/admin/compliance" icon={<ShieldCheck className="h-4 w-4" />} title="Credentials pending review" detail="Submitted proofs waiting for a board decision" count={b.pendingCredentials} tone="warning" />
              ) : null}
              {b && b.expiringCredentials > 0 ? (
                <Row href="/admin/compliance" icon={<Clock className="h-4 w-4" />} title="Credentials expiring within 30 days" detail="Verified credentials that will need renewal" count={b.expiringCredentials} tone="warning" />
              ) : null}
              {b && b.pendingHours > 0 ? (
                <Row href="/admin/hours" icon={<Clock className="h-4 w-4" />} title="Self-reported hours pending" detail="Entries waiting for approval before they count toward grants" count={b.pendingHours} tone="warning" />
              ) : null}
              {b && b.bouncedEmails > 0 ? (
                <Row href="/admin/users?bounced=1" icon={<MailX className="h-4 w-4" />} title="Users with bounced email" detail="Notifications to these addresses are failing" count={b.bouncedEmails} tone="danger" />
              ) : null}
            </ul>
          )}
          {a.scope === "board" ? (
            <div className="mt-4">
              <Link href="/admin" className={buttonStyles({ variant: "secondary", size: "sm" })}>
                Full admin overview <ArrowUpRight className="h-4 w-4" aria-hidden />
              </Link>
            </div>
          ) : null}
        </Card>

        <Card data-testid="staff-open-seasons">
          <CardHeader
            title="Open for registration"
            description={a.open.length === 0 ? "Nothing is open right now" : "Soonest to close first"}
            action={<Badge tone="info">{a.open.length}</Badge>}
          />
          {a.open.length === 0 ? (
            <EmptyState
              title="No seasons are open for registration"
              description="Open a season from a program to start taking registrations."
              action={
                <Link href="/programs" className={buttonStyles({ variant: "secondary", size: "sm" })}>
                  Go to programs
                </Link>
              }
            />
          ) : (
            <ul className="space-y-2.5">
              {a.open.slice(0, MAX_SEASONS).map((s) => (
                <SeasonRow key={s.seasonId} s={s} />
              ))}
            </ul>
          )}
          {a.open.length > MAX_SEASONS ? (
            <p className="mt-3 text-xs text-stone-500">
              +{a.open.length - MAX_SEASONS} more open seasons.{" "}
              <Link href="/programs" className="font-semibold underline underline-offset-2">
                See all programs
              </Link>
            </p>
          ) : null}
          {a.opensSoon.length > 0 ? (
            <div className="mt-4 border-t border-line-soft pt-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-400">Opens soon</p>
              <ul className="mt-1.5 space-y-1 text-xs text-stone-600">
                {a.opensSoon.slice(0, 3).map((s) => (
                  <li key={s.seasonId} className="flex flex-wrap justify-between gap-x-3">
                    <span className="min-w-0 break-words">
                      {s.programName} · {s.seasonName}
                    </span>
                    <span className="text-stone-500">opens {formatDate(s.opensAt)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </Card>
      </div>
    </section>
  );
}

function SeasonRow({ s }: { s: StaffSeasonActivity }) {
  return (
    <li>
      <Link
        href={`/programs/${s.programSlug}/seasons/${s.seasonId}/registrations`}
        className="block rounded-2xl bg-alabaster p-3 transition-colors hover:bg-stone-100 sm:p-3.5"
        data-testid="staff-open-season"
      >
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-0.5">
          <p className="min-w-0 break-words text-sm font-semibold text-charcoal">
            {s.programName} · {s.seasonName}
          </p>
          <p className="text-xs text-stone-500">{s.closesAt ? `Closes ${formatDate(s.closesAt)}` : "No close date"}</p>
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <Badge tone="neutral">{s.registered} registered</Badge>
          <Badge tone={s.paid > 0 ? "success" : "neutral"}>{s.paid} paid</Badge>
          {s.owing > 0 ? <Badge tone="warning">{s.owing} owing</Badge> : null}
          {s.requests > 0 ? <Badge tone="info">{s.requests} {s.requests === 1 ? "request" : "requests"}</Badge> : null}
        </div>
      </Link>
    </li>
  );
}
