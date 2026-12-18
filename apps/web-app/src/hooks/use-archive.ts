import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

const enabled = import.meta.env.VITE_ARCHIVE_READER === "1" && typeof BroadcastChannel !== "undefined";
const channelName = "fb-archive";
type Session = "off" | "guest" | "member" | "logout-failed";

function notify(message: string) {
  const channel = new BroadcastChannel(channelName);
  channel.postMessage(message);
  channel.close();
}

// A popup keeps the map, photograph, zoom and scroll position in the original tab.
// A message can only trigger a fresh server check, never grant access.
export function finishLogin() {
  if (!enabled || !["#archive-ready", "#archive-denied"].includes(location.hash)) return;
  const result = location.hash;
  history.replaceState(null, "", location.pathname);
  notify(result);
  window.close();
}

export function useArchive() {
  const [session, setSession] = useState<Session>("off");
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const pending = useRef<AbortController | null>(null);
  const expiry = useRef<number | undefined>(undefined);
  const signingOut = useRef(false);
  const cancel = useCallback(() => {
    pending.current?.abort();
    window.clearTimeout(expiry.current);
  }, []);

  const lock = useCallback(() => {
    cancel();
    // Do not leave even expired picture handles in the reader's performance timeline.
    if (performance.getEntriesByType("resource").some(r => r.name.startsWith(location.origin + "/archive/images/"))) {
      performance.clearResourceTimings();
    }
    setOpen(false);
    setSession("guest");
  }, [cancel]);

  const refresh = useCallback(async () => {
    if (!enabled || signingOut.current) return;
    cancel();
    const controller = new AbortController();
    pending.current = controller;
    const { signal } = controller;
    const started = performance.now();
    try {
      const response = await fetch("/archive/session", {
        signal, cache: "no-store", credentials: "same-origin", redirect: "error",
      });
      if (!response.ok) throw new Error();
      const { expires_in } = await response.json();
      if (signal.aborted) return;
      if (!Number.isInteger(expires_in) || expires_in < 0 || expires_in > 900) throw new Error();
      const remaining = expires_in * 1000 - (performance.now() - started);
      if (remaining <= 0) { lock(); return; }
      setSession("member");
      expiry.current = window.setTimeout(lock, remaining);
    } catch {
      if (!signal.aborted) {
        setOpen(false);
        setSession(previous => previous === "member" || previous === "logout-failed" ? "logout-failed" : "off");
      }
    }
  }, [cancel, lock]);

  useEffect(() => {
    if (!enabled) return;
    const channel = new BroadcastChannel(channelName);
    const recheck = () => { void refresh(); };
    const hide = () => flushSync(() => { setOpen(false); cancel(); });
    const visible = () => { if (document.hidden) hide(); else recheck(); };
    channel.onmessage = event => {
      if (event.data === "logout") { signingOut.current = false; lock(); return; }
      if (event.data === "signing-out" || event.data === "logout-failed") {
        signingOut.current = true;
        lock();
        setSession(event.data === "logout-failed" ? "logout-failed" : "off");
        return;
      }
      if (!["#archive-ready", "#archive-denied"].includes(event.data)) return;
      setOpen(false);
      setNotice(event.data === "#archive-denied" ? "Denne innloggingen ga ikke tilgang til arkivet." : "");
      recheck();
    };
    recheck();
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", recheck);
    document.addEventListener("visibilitychange", visible);
    return () => {
      channel.close();
      cancel();
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", recheck);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [cancel, refresh, lock]);

  function login() {
    setNotice("");
    window.open("/archive/login", "_blank", "noopener,noreferrer");
  }

  async function logout() {
    signingOut.current = true;
    lock();
    setSession("off");
    setNotice("");
    notify("signing-out");
    try {
      const response = await fetch("/archive/logout", {
        method: "POST", cache: "no-store", redirect: "error", credentials: "same-origin",
        signal: AbortSignal.timeout(10000),
        headers: { "X-Archive-Action": "logout" },
      });
      if (response.status !== 204) throw new Error();
      signingOut.current = false;
      setSession("guest");
      notify("logout");
    } catch {
      setSession("logout-failed");
      notify("logout-failed");
      setNotice("Arkivet er skjult. Prøv å logge ut på nytt for å avslutte økten.");
    }
  }

  return { session, login, logout, notice, setNotice, open: session === "member" && open, setOpen, lock, refresh };
}
