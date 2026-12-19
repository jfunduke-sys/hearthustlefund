import { renderAdminView } from "../../render-admin-view";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function AdminInboxPaymentsPage() {
  return renderAdminView("inbox-payments", "/admin/inbox/payments");
}
