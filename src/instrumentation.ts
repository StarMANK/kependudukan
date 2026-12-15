export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "edge") return;
  const { registerNode } = require("./register.node");
  await registerNode();
}