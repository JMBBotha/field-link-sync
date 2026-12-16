import { useCallback, useEffect, useState } from "react";
import { PINS_EVENT, PINS_KEY, isPinned, readPins, togglePin, writePins, type Pin, type PinKind } from "@/lib/pins";

/** Pins shared by every star and the sidebar's Pinned group, kept in step across tabs. */
export function usePins() {
  const [pins, setPins] = useState<Pin[]>(() => readPins());
  useEffect(() => {
    const sync = () => setPins(readPins());
    const onStorage = (e: StorageEvent) => { if (e.key === PINS_KEY) sync(); };
    window.addEventListener(PINS_EVENT, sync);
    window.addEventListener("storage", onStorage);
    return () => { window.removeEventListener(PINS_EVENT, sync); window.removeEventListener("storage", onStorage); };
  }, []);
  const toggle = useCallback((kind: PinKind, id: string) => { const next = togglePin(readPins(), kind, id); writePins(next); setPins(next); }, []);
  const has = useCallback((kind: PinKind, id: string) => isPinned(pins, kind, id), [pins]);
  return { pins, toggle, has };
}
