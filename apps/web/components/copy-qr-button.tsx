"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

export async function copyQrCodeImage(qrSrc: string): Promise<void> {
  const res = await fetch(qrSrc);
  if (!res.ok) throw new Error("Could not load the QR code.");
  const blob = await res.blob();
  const png =
    blob.type === "image/png" ? blob : new Blob([blob], { type: "image/png" });
  if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) {
    throw new Error("This browser cannot copy images. Copy the link instead.");
  }
  await navigator.clipboard.write([
    new ClipboardItem({ "image/png": png }),
  ]);
}

export function CopyQrButton({
  qrSrc,
  label = "Copy QR Code",
}: {
  qrSrc: string;
  label?: string;
}) {
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  return (
    <div className="space-y-1">
      <Button
        type="button"
        variant="secondary"
        onClick={() => {
          setErr(null);
          void copyQrCodeImage(qrSrc)
            .then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            })
            .catch((e: unknown) => {
              setErr(e instanceof Error ? e.message : "Could not copy the QR code.");
            });
        }}
      >
        {copied ? "QR Code copied" : label}
      </Button>
      {err ? <p className="text-xs text-red-600">{err}</p> : null}
    </div>
  );
}
