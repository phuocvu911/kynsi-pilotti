// How the app looks. It is a choice about the display, so each device keeps its own.
export const themes = [
  { id: "pinky", label: "Pinky" },
  { id: "aesthetic", label: "Aesthetic" },
] as const;

export type Theme = (typeof themes)[number]["id"];

const key = "theme";

// A browser that blocks storage throws, and then the theme is not kept.
export function savedTheme(): Theme {
  try {
    const saved = localStorage.getItem(key);
    return themes.find(({ id }) => id === saved)?.id ?? "pinky";
  } catch {
    return "pinky";
  }
}

export function saveTheme(theme: Theme) {
  try {
    localStorage.setItem(key, theme);
  } catch {
    // The theme still applies until the page is closed.
  }
}

export function applyTheme(theme: Theme) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  // The colour of the browser's own bars.
  const background = getComputedStyle(root).getPropertyValue("--background").trim();
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", background);
}
