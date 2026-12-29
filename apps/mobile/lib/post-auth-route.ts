import { getSessionUser } from "./auth-user";
import { isCoachAccount } from "./coach-account";

export type PostAuthHref = "/(coach)/dashboard" | "/(tabs)/home";

export async function getPostAuthHrefForCurrentUser(): Promise<PostAuthHref> {
  const user = await getSessionUser();
  if (!user) return "/(tabs)/home";
  const coach = await isCoachAccount(user.id);
  if (coach) return "/(coach)/dashboard";
  return "/(tabs)/home";
}
