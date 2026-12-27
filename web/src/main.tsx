import { render } from "@solidjs/web";
import "./styles.css";
import { initTheme } from "./theme";

initTheme();

/**
 * Local mode (no Cognito env in dev, or VITE_AUTH=off): skip sign-in and
 * never load Amplify. Otherwise boot the real auth flow.
 */
const env = import.meta.env;
const local = env.VITE_AUTH === "off" || (env.DEV && !env.VITE_USER_POOL_ID);
const root = document.getElementById("root")!;

if (location.pathname === "/shared") {
  // Someone with a share link: no account, no sign-in, nothing of the workspace.
  const { Shared } = await import("./app/Shared");
  root.classList.add("app");
  render(() => <Shared />, root);
} else if (local) {
  const { Workspace } = await import("./app/Workspace");
  root.classList.add("app");
  render(() => <Workspace />, root);
} else {
  const { boot } = await import("./boot");
  await boot(root);
}
