export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NEXT_PHASE === "phase-production-build") return;
  const { ready } = await import("./lib/boot");
  // Don't block server start on boot work (key checks); API routes await ready() themselves.
  ready().catch((err) => console.error("[boot] failed:", err));
}
