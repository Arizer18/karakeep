import { useCallback, useEffect, useState } from "react";

export const LIBRARY_DEFAULT_WIDTH = 360;
export const LIBRARY_MIN_WIDTH = 260;
export const LIBRARY_MAX_WIDTH = 720;

const STORAGE_KEY = "karakeep.canvasLibrary";

export interface LibraryPrefs {
  open: boolean;
  width: number;
  showDescriptions: boolean;
}

const DEFAULTS: LibraryPrefs = {
  open: true,
  width: LIBRARY_DEFAULT_WIDTH,
  showDescriptions: false,
};

/** Keeps the width usable on this screen and inside the allowed range. */
export function clampLibraryWidth(width: number, viewportWidth?: number) {
  const max = Math.min(
    LIBRARY_MAX_WIDTH,
    viewportWidth ? Math.max(LIBRARY_MIN_WIDTH, viewportWidth * 0.6) : Infinity,
  );
  return Math.round(Math.min(max, Math.max(LIBRARY_MIN_WIDTH, width)));
}

function read(): LibraryPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULTS;
    const v = JSON.parse(raw) as Partial<LibraryPrefs>;
    return {
      open: typeof v.open === "boolean" ? v.open : DEFAULTS.open,
      width:
        typeof v.width === "number" && Number.isFinite(v.width)
          ? clampLibraryWidth(v.width)
          : DEFAULTS.width,
      showDescriptions:
        typeof v.showDescriptions === "boolean"
          ? v.showDescriptions
          : DEFAULTS.showDescriptions,
    };
  } catch {
    return DEFAULTS;
  }
}

/**
 * Panel preferences in localStorage. The first render uses the defaults so
 * it matches the server; stored values apply right after mount.
 */
export function useLibraryPrefs() {
  const [state, setState] = useState({ prefs: DEFAULTS, loaded: false });

  useEffect(() => {
    // Reading localStorage after mount keeps the first render like the server's.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setState({ prefs: read(), loaded: true });
  }, []);

  const update = useCallback((patch: Partial<LibraryPrefs>) => {
    setState((prev) => {
      const next = { ...prev.prefs, ...patch };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Storage full or blocked: the preference just doesn't stick.
      }
      return { prefs: next, loaded: true };
    });
  }, []);

  return { prefs: state.prefs, loaded: state.loaded, update };
}
