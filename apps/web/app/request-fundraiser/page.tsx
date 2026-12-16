import {
  getFundraiserRequestPrefill,
} from "@/app/actions/request-fundraiser";
import RequestFundraiserClient from "./request-fundraiser-client";

export default async function RequestFundraiserPage() {
  const prefill = await getFundraiserRequestPrefill();
  return <RequestFundraiserClient prefill={prefill} />;
}
