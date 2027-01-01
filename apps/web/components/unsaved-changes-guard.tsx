"use client";

import { useEffect, useRef } from "react";
import {
  UNSAVED_CHANGES_MESSAGE,
  confirmUnsavedLeave,
  setGuardDirty,
} from "@/lib/unsaved-changes";

export function UnsavedChangesGuard({
  dirty,
  message = UNSAVED_CHANGES_MESSAGE,
}: {
  dirty: boolean;
  message?: string;
}) {
  const token = useRef({});

  useEffect(() => {
    const id = token.current;
    setGuardDirty(id, dirty);
    return () => setGuardDirty(id, false);
  }, [dirty]);

  useEffect(() => {
    if (!dirty) return;

    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };

    const onClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      const link = target?.closest("a");
      if (!link || link.target === "_blank") return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      const href = link.getAttribute("href");
      if (!href || href.startsWith("#") || href.startsWith("mailto:")) return;
      if (!confirmUnsavedLeave(message)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };

    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty, message]);

  return null;
}
