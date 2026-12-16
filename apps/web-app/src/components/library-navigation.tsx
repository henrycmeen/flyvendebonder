import type { LibraryView } from "@/lib/library-view";
import { Button } from "@/components/ui/button";

export function LibraryNavigation({ active, onChange }: {
  active: LibraryView;
  onChange: (view: LibraryView) => void;
}) {
  return (
    <nav aria-label="Bibliotekinnhold" className="flex gap-1 border-b border-fb-border-subtle pb-2">
      {([{ view: "album", label: "Bilder" }, { view: "orthophotos", label: "Ortofoto" }, { view: "analysis", label: "Analyser" }] as const).map(({ view, label }) => (
        <Button key={view} variant="ghost" aria-current={active === view ? "page" : undefined}
          className={active === view ? "rounded-lg px-3 bg-fb-surface-ghost text-fb-text-primary" : "rounded-lg px-3 text-fb-text-secondary"}
          onClick={() => onChange(view)}>{label}</Button>
      ))}
    </nav>
  );
}
