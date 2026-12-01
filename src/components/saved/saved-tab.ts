/**
 * Plain module (no 'use client') so the server page can parse `?tab=` and the
 * client tabs component can share the same type. Calling a function exported
 * from a 'use client' file on the server is a runtime error in Next 16.
 */
export type SavedTab = "applications" | "saved";

export function parseSavedTab(value: string | undefined): SavedTab {
  if (value === "saved") return "saved";
  // The old "Interested" tab now lives inside Applications, so `?tab=interested`
  // links (notifications, bookmarks) still land in the right place.
  return "applications";
}
