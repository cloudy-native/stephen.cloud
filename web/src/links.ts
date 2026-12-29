import { SITE_URL } from "../../site";

/** Docs and help are on the public website (website/), written once. The app only links there. */
export const DOCS_URL = `${SITE_URL}/docs/`;
export const RELEASES_URL = `${SITE_URL}/releases/`;
/** What Stephen stores, and how to delete it. */
export const PRIVACY_URL = `${SITE_URL}/privacy/`;
export const HELP_LINKS = [
  { icon: "book", label: "Docs", href: DOCS_URL },
  { icon: "lifebuoy", label: "Support", href: `${SITE_URL}/support/` },
] as const;
