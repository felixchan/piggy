import { createContext, type ReactNode, useContext, useEffect, useState } from "react";

/** Light, dark, or whatever the system says. Kept per browser. */
export const themes = ["system", "light", "dark"] as const;
export type Theme = (typeof themes)[number];

/** The key `index.html`'s first script reads too, so the page never flashes the wrong mode. */
export const THEME_KEY = "piggy.theme";

const darkQuery = "(prefers-color-scheme: dark)";

const isDark: Record<Theme, () => boolean> = {
  system: () => window.matchMedia(darkQuery).matches,
  light: () => false,
  dark: () => true,
};

const stored = (): Theme => {
  const value = localStorage.getItem(THEME_KEY);
  return themes.find((theme) => theme === value) ?? "system";
};

const ThemeContext = createContext<{ theme: Theme; setTheme: (theme: Theme) => void } | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(stored);

  useEffect(() => {
    const apply = () => document.documentElement.classList.toggle("dark", isDark[theme]());
    apply();
    localStorage.setItem(THEME_KEY, theme);
    const media = window.matchMedia(darkQuery);
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [theme]);

  return <ThemeContext value={{ theme, setTheme }}>{children}</ThemeContext>;
}

export const useTheme = () => {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("useTheme needs a ThemeProvider");
  return context;
};
