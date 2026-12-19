import { renderAdminView } from "../render-admin-view";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function AdminAgreementPage() {
  return renderAdminView("agreement", "/admin/agreement");
}
