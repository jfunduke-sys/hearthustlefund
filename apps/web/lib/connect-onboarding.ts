export type ConnectOnboardingResult = { url: string } | { error: string };

export async function redirectToStripeConnect(
  start: () => Promise<ConnectOnboardingResult>
): Promise<string> {
  const res = await start();
  if ("error" in res) {
    throw new Error(res.error);
  }
  if (!res.url) {
    throw new Error("Stripe did not return a setup link.");
  }
  window.location.assign(res.url);
  return "Redirecting to Stripe…";
}
