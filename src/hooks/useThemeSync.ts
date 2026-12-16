import { useEffect } from "react";
import type { ThemePref } from "@/types";

/**
 * Syncs `html.dark` / `html.light` and `color-scheme` with the user's
 * `theme` preference (`"system" | "dark" | "light"`).
 */
export function useThemeSync(theme: ThemePref) {
  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia("(prefers-color-scheme: dark)");

    const apply = () => {
      const resolved = theme === "system" ? (media.matches ? "dark" : "light") : theme;
      root.classList.toggle("dark", resolved === "dark");
      root.classList.toggle("light", resolved === "light");
      root.style.colorScheme = resolved;
    };

    apply();
    if (theme !== "system") return;
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [theme]);
}
