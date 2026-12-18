import { createRoot } from "react-dom/client";
import "@fontsource/geist/400.css";
import "@fontsource/geist/500.css";
import "@fontsource/geist/600.css";
import "@/index.css";
import { finishLogin } from "@/hooks/use-archive";
import { Reader } from "@/components/reader";
import { TooltipProvider } from "@/components/ui/tooltip";

finishLogin();
createRoot(document.getElementById("root")!).render(
  <TooltipProvider delayDuration={150}><Reader /></TooltipProvider>,
);
