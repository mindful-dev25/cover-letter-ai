import type { Viewer } from "@/lib/auth/viewer";

/**
 * Route tests call handlers directly, without the proxy's cookies. Files that mock
 * `getViewer` with `currentViewer` pick who is asking with `actAs` (the owner by default).
 */
export const OWNER: Viewer = { kind: "owner" };
export const guest = (id: string = crypto.randomUUID()): Viewer => ({ kind: "guest", id });

let current: Viewer | null = OWNER;
export const actAs = (viewer: Viewer | null) => {
  current = viewer;
};
export const currentViewer = () => current;

/** Cookies set through `next/headers` by files that mock it with `cookieJar`. */
export const setCookies: Array<{ name: string; value: string; options: unknown }> = [];
export const cookieJar = {
  set: (name: string, value: string, options?: unknown) => {
    setCookies.push({ name, value, options });
  },
};
