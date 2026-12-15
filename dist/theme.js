"use strict";

(() => {
  const key = "duitledger.theme.v1";
  const defaultTheme = "citrus";
  const backgrounds = {
    citrus: "#f4f5ef",
    mint: "#eff2fc",
    plum: "#f9f0e9",
    blue: "#f4f7fd"
  };
  const root = document.documentElement;
  const themeColor = document.querySelector('meta[name="theme-color"]');

  function applyTheme(requested) {
    const theme = Object.hasOwn(backgrounds, requested) ? requested : defaultTheme;
    root.dataset.theme = theme;
    themeColor?.setAttribute("content", backgrounds[theme]);
    const input = document.getElementById("theme-" + theme);
    if (input) input.checked = true;
    document.dispatchEvent(new Event("duitledger:themechange"));
  }

  try {
    applyTheme(localStorage.getItem(key));
  } catch {
    applyTheme(defaultTheme);
  }

  document.addEventListener("DOMContentLoaded", () => {
    const picker = document.getElementById("theme-picker");
    if (!picker) return;
    const summary = picker.querySelector("summary");
    applyTheme(root.dataset.theme);

    picker.addEventListener("change", event => {
      if (event.target.name !== "ledger-theme") return;
      const theme = event.target.value;
      applyTheme(theme);
      try {
        localStorage.setItem(key, theme);
      } catch {
        // The current theme still applies if the browser blocks storage.
      }
    });

    document.addEventListener("click", event => {
      if (picker.open && !picker.contains(event.target)) picker.open = false;
    });

    picker.addEventListener("keydown", event => {
      if (event.key !== "Escape" || !picker.open) return;
      event.preventDefault();
      picker.open = false;
      summary.focus();
    });
  });

  window.addEventListener("storage", event => {
    if (event.key === key || event.key === null) applyTheme(event.newValue);
  });
})();
