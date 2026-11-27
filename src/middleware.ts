import { NextResponse, type NextRequest } from "next/server";

/** Optional shared-password HTTP Basic auth. Disabled when LOGHOG_PASSWORD is empty. */
export function middleware(req: NextRequest) {
  const password = process.env.LOGHOG_PASSWORD;
  if (!password) return NextResponse.next();
  const header = req.headers.get("authorization") ?? "";
  if (header.startsWith("Basic ")) {
    const decoded = atob(header.slice(6));
    const given = decoded.slice(decoded.indexOf(":") + 1);
    if (given === password) return NextResponse.next();
  }
  return new NextResponse("Authentication required", { status: 401, headers: { "WWW-Authenticate": 'Basic realm="Log-Hog Next"' } });
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
