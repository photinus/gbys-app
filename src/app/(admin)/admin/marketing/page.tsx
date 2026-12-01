import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Card, CardHeader } from "@/components/ui/card";
import { CampaignTable } from "@/components/marketing/campaign-table";
import { NewCampaignButton } from "@/components/marketing/new-campaign-modal";
import { requireSession } from "@/lib/dal/context";
import { listCampaigns } from "@/lib/dal/marketing-campaigns";
import { canSendMarketing } from "@/lib/dal/permissions";
import { listServiceAreas } from "@/lib/dal/service-areas";

export const metadata: Metadata = { title: "Email campaigns" };
export const dynamic = "force-dynamic";

export default async function MarketingPage() {
  const ctx = await requireSession("/admin/marketing");
  if (!canSendMarketing(ctx)) notFound();

  const [rows, areas] = await Promise.all([listCampaigns(ctx), listServiceAreas(ctx)]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Email campaigns</h1>
        <p className="mt-1 text-sm text-stone-500">
          Marketing email goes only to people who opted in, and every message carries an unsubscribe link. Service
          emails (registrations, receipts) are separate and unaffected.
        </p>
      </div>
      <Card>
        <CardHeader
          title="All campaigns"
          description="Drafts can be edited; queued campaigns are sent in batches by the background worker"
          action={<NewCampaignButton areas={areas} />}
        />
        <CampaignTable rows={rows} />
      </Card>
    </div>
  );
}
