export const SIDEBAR_COOKIE = "sidebar";

export type SidebarState = "open" | "collapsed";

export function parseSidebarState(value: string | undefined): SidebarState {
  return value === "collapsed" ? "collapsed" : "open";
}
