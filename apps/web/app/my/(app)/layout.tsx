import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { MyAppShell } from "./shell";

export const dynamic = "force-dynamic";

export default async function MyAppLayout({ children }: { children: React.ReactNode }) {
  const {
    data: { user },
  } = await createClient().auth.getUser();
  if (!user) redirect("/my/sign-in");
  return <MyAppShell>{children}</MyAppShell>;
}
