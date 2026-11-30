import Link from "next/link";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import type { CampaignRow } from "@/lib/dal/marketing-campaigns";
import { formatDateTime } from "@/lib/format";
import { audienceLabel, CampaignStatusBadge } from "./status-badge";

/** Final counts once finished, live counts while in flight. */
function counts(c: CampaignRow): { sent: number; failed: number } {
  return c.status === "sent"
    ? { sent: c.sentCount, failed: c.failedCount }
    : { sent: c.liveSent, failed: c.liveFailed };
}

export function CampaignTable({ rows }: { rows: CampaignRow[] }) {
  if (rows.length === 0) {
    return (
      <EmptyState
        title="No campaigns yet"
        description="Draft a message, send yourself a test, then queue it for families who opted in."
      />
    );
  }
  return (
    <Table className="min-w-[860px]">
      <THead>
        <tr>
          <TH className="pl-2">Subject</TH>
          <TH>Audience</TH>
          <TH>Status</TH>
          <TH className="text-right">Recipients</TH>
          <TH className="text-right">Sent</TH>
          <TH className="text-right">Failed</TH>
          <TH>Created by</TH>
          <TH className="pr-2">Date</TH>
        </tr>
      </THead>
      <TBody>
        {rows.map((c) => {
          const { sent, failed } = counts(c);
          const queued = c.status !== "draft" && c.status !== "cancelled" || c.recipientCount > 0;
          return (
            <TR key={c.id} data-testid="campaign-row">
              <TD className="max-w-[280px] pl-2">
                <Link href={`/admin/marketing/${c.id}`} className="block truncate font-semibold text-charcoal hover:underline">
                  {c.subject}
                </Link>
              </TD>
              <TD className="text-stone-600">{audienceLabel(c.targetAreaName)}</TD>
              <TD>
                <CampaignStatusBadge status={c.status} />
              </TD>
              <TD className="text-right tabular-nums text-stone-600">{queued ? c.recipientCount : "-"}</TD>
              <TD className="text-right tabular-nums text-stone-600">{queued ? sent : "-"}</TD>
              <TD className="text-right tabular-nums text-stone-600">{queued ? failed : "-"}</TD>
              <TD className="text-stone-600">{c.createdByName ?? "-"}</TD>
              <TD className="pr-2 text-xs text-stone-500">
                {c.sentAt ? `Sent ${formatDateTime(c.sentAt)}` : c.queuedAt ? `Queued ${formatDateTime(c.queuedAt)}` : `Created ${formatDateTime(c.createdAt)}`}
              </TD>
            </TR>
          );
        })}
      </TBody>
    </Table>
  );
}
