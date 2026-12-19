import { unstable_noStore as noStore } from "next/cache";
import AdminDashboard from "./admin-dashboard";
import { loadAdminDashboardData } from "@/lib/admin-dashboard-data";
import type { AdminView } from "./admin-view";

export async function renderAdminView(view: AdminView, currentPath: string) {
  noStore();
  const data = await loadAdminDashboardData();
  return <AdminDashboard {...data} view={view} currentPath={currentPath} />;
}
