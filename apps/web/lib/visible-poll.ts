/** How long an open ticket waits before checking again. */
export function ticketPollDelay(waitingForCheckIn: boolean, openForMs: number): number {
  if (!waitingForCheckIn) return 15000;
  return openForMs < 3 * 60 * 1000 ? 4000 : 10000;
}

/** Polls only while the page is visible, one request at a time. Returns a stop function. */
export function startVisiblePoll(load: () => Promise<void>, delay: (openForMs: number) => number): () => void {
  let stopped = false;
  let running = false;
  let since = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const schedule = () => {
    clearTimeout(timer);
    if (!stopped) timer = setTimeout(tick, delay(Date.now() - since));
  };
  const tick = async () => {
    if (stopped || running || document.visibilityState === "hidden") return;
    running = true;
    try {
      await load();
    } finally {
      running = false;
      schedule();
    }
  };
  const onVisible = () => {
    if (document.visibilityState !== "visible") return;
    since = Date.now();
    clearTimeout(timer);
    void tick();
  };
  schedule();
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    stopped = true;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", onVisible);
  };
}
