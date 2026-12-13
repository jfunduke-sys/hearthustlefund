import { NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";

export const dynamic = "force-dynamic";

function allowedUrl(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  const app = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "");
  if (app) {
    try {
      const origin = new URL(app).origin;
      if (u.origin === origin) return u.toString();
    } catch {
      /* ignore */
    }
  }
  if (u.hostname === "localhost" || u.hostname === "127.0.0.1") {
    return u.toString();
  }
  return null;
}

export async function GET(request: NextRequest) {
  const raw = request.nextUrl.searchParams.get("url") ?? "";
  const url = allowedUrl(raw);
  if (!url) {
    return NextResponse.json({ error: "Invalid url" }, { status: 400 });
  }
  const png = await QRCode.toBuffer(url, {
    type: "png",
    width: 480,
    margin: 2,
    errorCorrectionLevel: "M",
  });
  return new NextResponse(new Uint8Array(png), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
