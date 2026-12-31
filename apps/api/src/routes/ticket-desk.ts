import { Hono } from "hono";
import type { AppEnv } from "../app.js";
import { errorResponse } from "../http.js";

/** The part of ticket-platform's `ProjectConsole` used here. */
export interface TicketDesk {
  serve(
    request: Request,
    visit: { base: string; operator: { id: string }; home: string },
  ): Promise<Response>;
}

/** As the browser sees it: the admin's Worker takes `/api` off before it calls this one. */
const BASE = "/api/v1/admin/ticket-desk";

/**
 * The ticket platform's own console, inside this admin: hand-over, what to do
 * when it happens again, earlier cases, incidents. The binding's `props` limit
 * it to this site's tickets; mail is still read and answered on the inquiry
 * screen. For the person signed in through Access only, so the shared admin
 * token and the MCP servers have no way through here.
 */
export function ticketDeskRoutes() {
  const routes = new Hono<AppEnv>();
  routes.all("*", async (c) => {
    const { actorType, actorSubject } = c.get("auditContext");
    if (actorType !== "access-user" || !actorSubject)
      return errorResponse(c, "API_FORBIDDEN", "管理画面にログインした本人だけが使えます。", 403);
    // The Access cookie rides along with any page's request; only our own page
    // may change something with it.
    const url = new URL(c.req.url);
    if (!["GET", "HEAD"].includes(c.req.method) && c.req.header("origin") !== url.origin)
      return errorResponse(c, "API_FORBIDDEN", "この操作は許可されていません。", 403);
    if (!c.env.TICKET_DESK)
      return errorResponse(c, "API_INTERNAL", "チケット基盤につながっていません。", 503);
    url.pathname = `/api${url.pathname}`;
    const shown = await c.env.TICKET_DESK.serve(new Request(url, c.req.raw), {
      base: BASE,
      operator: { id: actorSubject },
      home: "/#/inquiries",
    });
    return new Response(shown.body, shown);
  });
  return routes;
}
