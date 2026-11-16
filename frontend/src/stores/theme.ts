import { create } from "zustand";

const KEY = "sanket.theme";

function initialDark(): boolean {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved) return saved === "dark";
  } catch { /* storage blocked: use the page's current class */ }
  return typeof document !== "undefined" && document.documentElement.classList.contains("dark");
}

/** Writes the theme to the page. The top bar calls this whenever `dark` changes. */
export function applyTheme(dark: boolean) {
  document.documentElement.classList.toggle("dark", dark);
  try { localStorage.setItem(KEY, dark ? "dark" : "light"); } catch { /* storage blocked: the class still applies */ }
}

interface ThemeState { dark: boolean; setDark: (dark: boolean) => void; toggle: () => void }

/** Shared by the top bar's profile menu and quick actions, so either can switch the theme. */
export const useTheme = create<ThemeState>()((set, get) => ({
  dark: initialDark(),
  setDark: (dark) => set({ dark }),
  toggle: () => set({ dark: !get().dark }),
}));
