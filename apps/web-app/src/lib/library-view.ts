export type LibraryView = "album" | "orthophotos" | "analysis";

export function isLibraryView(view: string | null): view is LibraryView {
  return view === "album" || view === "orthophotos" || view === "analysis";
}
