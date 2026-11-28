import type { Handle } from "@sveltejs/kit";

/**
 * Optional password gate for the demo. Set DEMO_PASSWORD in Vercel's
 * environment variables and the browser will ask for it (any username).
 */
export const handle: Handle = async ({ event, resolve }) => {
  const pw = process.env.DEMO_PASSWORD;
  if (pw) {
    const auth = event.request.headers.get("authorization") ?? "";
    const given = auth.startsWith("Basic ") ? Buffer.from(auth.slice(6), "base64").toString().split(":").slice(1).join(":") : null;
    if (given !== pw) {
      return new Response("Password required", { status: 401, headers: { "WWW-Authenticate": 'Basic realm="Book debt appraisal demo"' } });
    }
  }
  return resolve(event);
};
