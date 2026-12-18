import type { CampaignVariety } from "@/server/db/schema";
import type { CampaignStatus, ItemState, Progress } from "@/server/campaigns/constants";
import type { Results } from "@/server/campaigns/results";

export type { Progress, Results, CampaignVariety };

/** Run sheet row as the client sees it (dates as ISO strings). */
export type RunItemDTO = {
  id: string;
  position: number;
  state: ItemState;
  included: boolean;
  accountId: string;
  accountName: string;
  contactId: string | null;
  contactName: string | null;
  contactTitle: string | null;
  contactEmail: string | null;
  contactReason: string | null;
  country: string | null;
  whyNow: string;
  exclusion: string | null;
  exclusionNote: string | null;
  draftId: string | null;
  subject: string | null;
  variety: CampaignVariety | null;
  sentAt: string | null;
};

export type CampaignDTO = {
  id: string;
  name: string;
  angle: string | null;
  steer: string | null;
  status: CampaignStatus;
  followUpDays: number | null;
  driverId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type SheetDTO = {
  campaign: CampaignDTO;
  driver: { id: string; name: string; date: string | null; countries: string[] } | null;
  items: RunItemDTO[];
  progress: Progress;
  results: Results;
};
