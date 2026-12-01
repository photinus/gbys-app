import { Badge, type BadgeTone } from "@/components/ui/badge";
import type { CampaignStatus } from "@/lib/dal/marketing-campaigns";

const TONE: Record<CampaignStatus, BadgeTone> = {
  draft: "neutral",
  queued: "info",
  sending: "warning",
  sent: "success",
  cancelled: "danger",
};
const LABEL: Record<CampaignStatus, string> = {
  draft: "Draft",
  queued: "Queued",
  sending: "Sending",
  sent: "Sent",
  cancelled: "Cancelled",
};

export function CampaignStatusBadge({ status }: { status: CampaignStatus }) {
  return <Badge tone={TONE[status]}>{LABEL[status]}</Badge>;
}

export const audienceLabel = (areaName: string | null) => areaName ?? "Everyone opted in";
