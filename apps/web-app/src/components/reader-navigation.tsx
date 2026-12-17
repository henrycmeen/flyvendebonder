import type { ReactNode } from "react";
import { Images, Layers3, Map as MapIcon, ScanLine } from "lucide-react";

import { MobileDock, Sidebar, SidebarContent, SidebarFooter, SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { useIsMobile } from "@/hooks/use-is-mobile";
import type { LibraryView } from "@/lib/library-view";
import { cn } from "@/lib/utils";

export type ReaderView = "map" | LibraryView;
interface MenuProps {
  view: ReaderView;
  onChange: (view: ReaderView) => void;
  onFilters: () => void;
  spinning: boolean;
  children?: ReactNode;
}

const entries = [
  { id: "map", label: "Kart", Icon: MapIcon },
  { id: "album", label: "Bibliotek", Icon: Images },
  { id: "orthophotos", label: "Ortofoto", Icon: Layers3, detail: "Åpne et kartlagt opptak" },
  { id: "analysis", label: "Analyser", Icon: ScanLine, detail: "Sammenlign bilder og målinger" },
] as const;

// Use the original interaction model without importing the owner's tools or farm model.
export function ReaderNavigation({ view, onChange, onFilters, spinning, children }: MenuProps) {
  const mobile = useIsMobile();
  return (
    <Sidebar mobileDock={<MobileDock activeView={view} onChangeView={onChange} onOpenMapFilters={onFilters} embedded />}>
      <SidebarHeader className="fb-sidebar-header px-5">
        <div className="flex items-center gap-2">
          <SidebarMenuButton closeOnClick onClick={() => onChange("map")}
            className="fb-sidebar-brand min-w-0 gap-3 py-1 pl-3 pr-1 text-fb-text-primary hover:bg-transparent"
            aria-label="Flyvendebønder – vis kart">
            <span className={cn("logo-hover-spin inline-flex h-9 w-9 shrink-0 items-center justify-center", spinning && "logo-loading")}>
              <img src={import.meta.env.BASE_URL + "flyvendebonder-logo.svg"} alt="" className="h-7 w-7" />
            </span>
            <span className="fb-sidebar-brand-text min-w-0 text-[15px] font-semibold leading-none tracking-[-0.01em]">
              Flyvendebønder
            </span>
          </SidebarMenuButton>
        </div>
      </SidebarHeader>
      <SidebarContent className="gap-6 px-5 py-6">
        <nav aria-label={mobile ? "Flere visninger" : "Hovednavigasjon"}>
          <SidebarMenu className={mobile ? "fb-mobile-actions" : "gap-1"}>
            {entries.map(item => {
              if (mobile && !("detail" in item)) return null;
              return (
                <SidebarMenuItem key={item.id}>
                  <SidebarMenuButton active={item.id === view} aria-label={item.label} closeOnClick onClick={() => onChange(item.id)}
                    className={mobile ? "fb-mobile-action" : "fb-sidebar-menu-button h-11 rounded-xl px-3.5 text-[14px] font-medium"}>
                    <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center text-fb-text-secondary">
                      <item.Icon className={mobile ? "h-5 w-5" : "h-4 w-4"} aria-hidden />
                    </span>
                    {mobile && "detail" in item ? (
                      <span><span className="fb-mobile-action__title">{item.label}</span>
                        <span className="fb-mobile-action__detail">{item.detail}</span></span>
                    ) : <span className="fb-sidebar-label">{item.label}</span>}
                  </SidebarMenuButton>
                </SidebarMenuItem>
              );
            })}
          </SidebarMenu>
        </nav>
      </SidebarContent>
      {children && <SidebarFooter className="fb-sidebar-footer space-y-3 px-5">{children}</SidebarFooter>}
    </Sidebar>
  );
}
