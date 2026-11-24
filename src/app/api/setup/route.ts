import { NextResponse } from "next/server";
import { getSetupState, isValidSetupState, setSetupState } from "@/lib/setup";

export const dynamic = "force-dynamic";

/** GET → {state}; POST {state} → move setup to that state ("finished" ends it, "step1" re-does it). */
export async function GET() {
  return NextResponse.json({ state: await getSetupState() });
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { state?: unknown } | null;
  if (!body || !isValidSetupState(body.state)) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  return NextResponse.json({ state: await setSetupState(body.state) });
}
