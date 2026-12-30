import { forget } from "../data/push";

/** Says so once on the sign-in screen, which comes after the page has started over. */
const KEY = "stephen.deleted";

let leaving = false;

/** The account was deleted, here or on another device: forget the sign-in. App starts the page over when it hears of it. */
export async function signedOutByDeletion(): Promise<void> {
  if (leaving) return;
  leaving = true;
  sessionStorage.setItem(KEY, "1");
  // Here, not at the top: Settings uses this, and the app without sign-in never loads Amplify.
  const { signOut } = await import("aws-amplify/auth");
  // Signing out can leave the page at once.
  await forget().catch(() => {});
  await signOut();
}

/** Whether that just happened. True once. */
export function justDeleted(): boolean {
  const was = sessionStorage.getItem(KEY) !== null;
  sessionStorage.removeItem(KEY);
  return was;
}
