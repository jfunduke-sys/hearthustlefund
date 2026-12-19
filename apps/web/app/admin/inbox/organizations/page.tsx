import { renderAdminView } from "../../render-admin-view";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function AdminInboxOrganizationsPage() {
  return renderAdminView(
    "inbox-organizations",
    "/admin/inbox/organizations"
  );
}
