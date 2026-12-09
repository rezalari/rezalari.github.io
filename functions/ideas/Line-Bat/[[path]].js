// Sends /ideas/Line-Bat/... to /ideas/line-bat/... Built by Line-Bat/publish_ideas.mjs.
export function onRequest(ctx) {
  const u = new URL(ctx.request.url);
  if (!u.pathname.startsWith("/ideas/Line-Bat")) return ctx.next();
  u.pathname = "/ideas/line-bat" + u.pathname.slice("/ideas/Line-Bat".length);
  return Response.redirect(u.toString(), 301);
}
