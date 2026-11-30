import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/card";
import { CampaignEditor } from "@/components/marketing/campaign-editor";
import { CampaignProgress } from "@/components/marketing/campaign-progress";
import { audienceLabel, CampaignStatusBadge } from "@/components/marketing/status-badge";
import { DalError, requireSession } from "@/lib/dal/context";
import { getCampaign, previewRecipientCount } from "@/lib/dal/marketing-campaigns";
import { canSendMarketing } from "@/lib/dal/permissions";
import { listServiceAreas } from "@/lib/dal/service-areas";
import { getMailingAddress } from "@/lib/dal/settings";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Email campaign" };
export const dynamic = "force-dynamic";

export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireSession(`/admin/marketing/${id}`);
  if (!canSendMarketing(ctx)) notFound();

  let campaign;
  try {
    campaign = await getCampaign(ctx, id);
  } catch (err) {
    if (err instanceof DalError && err.code === "NOT_FOUND") notFound();
    throw err;
  }

  const isDraft = campaign.status === "draft";
  const [areas, mailingAddress, initialPreview] = await Promise.all([
    isDraft ? listServiceAreas(ctx, { includeInactive: true }) : Promise.resolve([]),
    isDraft ? getMailingAddress(ctx) : Promise.resolve(null),
    isDraft ? previewRecipientCount(ctx, campaign.targetAreaId) : Promise.resolve(null),
  ]);
  const selectable = areas.filter((a) => a.isActive || a.id === campaign.targetAreaId);

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6">
      <div>
        <Link href="/admin/marketing" className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-500 hover:text-charcoal">
          <ArrowLeft className="h-3.5 w-3.5" /> All campaigns
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="min-w-0 break-words text-2xl font-bold tracking-tight sm:text-3xl">{campaign.subject}</h1>
          <CampaignStatusBadge status={campaign.status} />
        </div>
        <p className="mt-1 text-sm text-stone-500">
          Audience: {audienceLabel(campaign.targetAreaName)}
          {campaign.createdByName ? ` · created by ${campaign.createdByName}` : ""} · {formatDateTime(campaign.createdAt)}
          {campaign.queuedAt ? ` · queued ${formatDateTime(campaign.queuedAt)}` : ""}
          {campaign.sentAt ? ` · finished ${formatDateTime(campaign.sentAt)}` : ""}
        </p>
      </div>

      {isDraft ? (
        <Card>
          <CardHeader title="Draft" description="Edit, check the audience, send yourself a test, then queue it for sending" />
          <CampaignEditor
            campaign={campaign}
            areas={selectable}
            mailingAddressSet={!!mailingAddress}
            initialPreview={initialPreview}
          />
        </Card>
      ) : (
        <>
          {campaign.status !== "cancelled" || campaign.recipientCount > 0 ? (
            <Card>
              <CardHeader title="Delivery" description="Live counts of real recipients (test sends are not included)" />
              <CampaignProgress campaign={campaign} />
            </Card>
          ) : null}
          <Card>
            <CardHeader title="Message" description="Sent exactly as written, plus an unsubscribe link and mailing address footer" />
            <pre
              className="whitespace-pre-wrap break-words rounded-2xl border border-line bg-alabaster p-4 font-sans text-sm text-charcoal"
              data-testid="campaign-body"
            >
              {campaign.bodyText}
            </pre>
          </Card>
        </>
      )}
    </div>
  );
}
