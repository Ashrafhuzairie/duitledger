import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

const palettes = {
  citrus: ["Teal & Citrus", "#f4f5ef"],
  mint: ["Indigo & Mint", "#eff2fc"],
  plum: ["Plum & Terracotta", "#f9f0e9"],
  blue: ["Blue & White", "#f4f7fd"],
  dark: ["Midnight", "#0a1120"],
} as const;
type Theme = keyof typeof palettes;
const key = "duitledger.theme.v1";
function readTheme(): Theme {
  try {
    const saved = localStorage.getItem(key);
    if (saved && Object.hasOwn(palettes, saved)) return saved as Theme;
  } catch {
    /* Browser storage can be disabled. */
  }
  return "citrus";
}
const preference = createContext<{
  theme: Theme;
  select: (theme: Theme) => void;
} | null>(null);
export function useTheme() {
  const context = useContext(preference);
  if (!context) throw new Error("Missing ThemeProvider");
  return context;
}
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState(readTheme);
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", palettes[theme][1]);
  }, [theme]);
  useEffect(() => {
    const sync = (e: StorageEvent) => {
      if (e.key === key || e.key === null) setTheme(readTheme());
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  function select(value: Theme) {
    setTheme(value);
    try {
      localStorage.setItem(key, value);
    } catch {
      /* Keep the in-memory choice. */
    }
  }
  return (
    <preference.Provider value={{ theme, select }}>
      {children}
    </preference.Provider>
  );
}
function Swatches() {
  return (
    <span className="theme-swatches" aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}
export function ThemePicker() {
  const { theme, select } = useTheme();
  const picker = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const outside = (event: MouseEvent) => {
      if (picker.current && !picker.current.contains(event.target as Node))
        picker.current.open = false;
    };
    document.addEventListener("click", outside);
    return () => document.removeEventListener("click", outside);
  }, []);
  return (
    <details
      className="theme-picker"
      id="theme-picker"
      ref={picker}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.currentTarget.open = false;
          e.currentTarget.querySelector("summary")?.focus();
        }
      }}
    >
      <summary
        className="button button-outline"
        aria-label={"Theme, " + palettes[theme][0]}
      >
        <Swatches />
        Theme
        <i className="icon theme-chevron" aria-hidden="true">
          &#xe136;
        </i>
      </summary>
      <fieldset className="theme-menu">
        <legend className="visually-hidden">Website theme</legend>
        {(Object.keys(palettes) as Theme[]).map((id) => (
          <label key={id} className={"theme-option theme-option-" + id}>
            <input
              type="radio"
              name="ledger-theme"
              id={"theme-" + id}
              value={id}
              checked={theme === id}
              onChange={() => select(id)}
            />
            <Swatches />
            <span>{palettes[id][0]}</span>
          </label>
        ))}
      </fieldset>
    </details>
  );
}
