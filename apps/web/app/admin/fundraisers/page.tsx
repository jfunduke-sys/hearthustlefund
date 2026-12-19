import { renderAdminView } from "../render-admin-view";
import type { AdminView } from "../admin-view";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function AdminFundraisersPage({
  searchParams,
}: {
  searchParams: { status?: string };
}) {
  const status = searchParams.status ?? "active";
  const view: AdminView =
    status === "closed"
      ? "fundraisers-closed"
      : status === "approved"
        ? "fundraisers-approved"
        : status === "support"
          ? "fundraisers-support"
          : "fundraisers-active";
  return renderAdminView(view, `/admin/fundraisers?status=${status}`);
}
