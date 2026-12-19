import { renderAdminView } from "../render-admin-view";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function AdminPaymentsPage({
  searchParams,
}: {
  searchParams: { status?: string };
}) {
  const closed = searchParams.status === "closed";
  return renderAdminView(
    closed ? "payments-closed" : "payments-open",
    closed ? "/admin/payments?status=closed" : "/admin/payments?status=open"
  );
}
