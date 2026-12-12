import { NextResponse, type NextRequest } from "next/server";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const SAME_SITE_FETCH = new Set(["same-origin", "none"]);

function allowedHosts(): Set<string> {
  const app = new URL(process.env.APP_URL ?? "http://127.0.0.1:3000");
  return new Set([app.host, "127.0.0.1:" + app.port, "localhost:" + app.port]);
}

const refuse = (error: string, status: number) => NextResponse.json({ error }, { status });

export function proxy(request: NextRequest) {
  const hosts = allowedHosts();
  const host = request.headers.get("host") ?? new URL(request.url).host;
  if (!hosts.has(host)) return refuse("bad_host", 403);
  if (SAFE_METHODS.has(request.method) || !request.nextUrl.pathname.startsWith("/api/tickets")) {
    return NextResponse.next();
  }
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite !== null && !SAME_SITE_FETCH.has(fetchSite)) return refuse("cross_site", 403);
  const origin = request.headers.get("origin");
  if (origin !== null && !hosts.has(new URL(origin).host)) return refuse("cross_origin", 403);
  if (!request.headers.get("content-type")?.startsWith("application/json")) return refuse("json_required", 415);
  return NextResponse.next();
}

export const config = { matcher: "/((?!_next/static|_next/image|favicon.ico).*)" };
