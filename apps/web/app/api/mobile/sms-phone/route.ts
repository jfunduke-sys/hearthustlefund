import { NextResponse } from "next/server";

/** Older app versions still show the retired reminder-text opt-in. Nothing is stored. */
export async function POST() {
  return NextResponse.json(
    { error: "Automated reminder texts are no longer offered." },
    { status: 410 }
  );
}
