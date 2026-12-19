import { unstable_noStore as noStore } from "next/cache";
import AdminDashboard from "./admin-dashboard";
import { loadAdminDashboardData } from "@/lib/admin-dashboard-data";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function AdminPage() {
  noStore();
  const data = await loadAdminDashboardData();
  return <AdminDashboard {...data} view="home" currentPath="/admin" />;
}
