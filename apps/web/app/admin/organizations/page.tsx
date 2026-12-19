import { renderAdminView } from "../render-admin-view";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function AdminOrganizationsPage({
  searchParams,
}: {
  searchParams: { status?: string };
}) {
  const closed = searchParams.status === "closed";
  return renderAdminView(
    closed ? "organizations-closed" : "organizations-active",
    closed
      ? "/admin/organizations?status=closed"
      : "/admin/organizations?status=active"
  );
}
