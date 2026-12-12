import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { proxy } from "../proxy";

const ticketsUrl = "http://127.0.0.1:3000/api/tickets";
const request = (method: string, headers: Record<string, string>) =>
  new NextRequest(ticketsUrl, { method, headers: { host: "127.0.0.1:3000", ...headers } });
const passes = (response: Response) => response.headers.get("x-middleware-next") === "1";

describe("the ticket API refuses requests another site could forge", () => {
  it("lets the canvas page create a ticket", () => {
    const response = proxy(
      request("POST", {
        "content-type": "application/json",
        origin: "http://127.0.0.1:3000",
        "sec-fetch-site": "same-origin",
      }),
    );
    expect(passes(response)).toBe(true);
  });

  it("refuses a POST that a browser marks as cross-site, so a web page cannot queue work for Claude", () => {
    const response = proxy(request("POST", { "content-type": "application/json", "sec-fetch-site": "cross-site" }));
    expect(response.status).toBe(403);
  });

  it("refuses a POST whose Origin is another host", () => {
    const response = proxy(request("POST", { "content-type": "application/json", origin: "http://evil.example" }));
    expect(response.status).toBe(403);
  });

  it("refuses a form post, because only JSON needs a CORS preflight", () => {
    const response = proxy(request("DELETE", { "content-type": "application/x-www-form-urlencoded" }));
    expect(response.status).toBe(415);
  });

  it("refuses any API call whose Host is not the app, so DNS rebinding cannot reach it", () => {
    const rebound = new NextRequest(ticketsUrl, {
      method: "POST",
      headers: { host: "evil.example:3000", origin: "http://evil.example:3000", "content-type": "application/json" },
    });
    expect(proxy(rebound).status).toBe(403);
    const read = new NextRequest(ticketsUrl, { headers: { host: "evil.example:3000" } });
    expect(proxy(read).status).toBe(403);
    const page = new NextRequest("http://127.0.0.1:3000/", { headers: { host: "evil.example:3000" } });
    expect(proxy(page).status).toBe(403);
  });

  it("lets reads through", () => {
    expect(passes(proxy(request("GET", { "sec-fetch-site": "cross-site" })))).toBe(true);
  });
});
