import { ThemeProvider } from "./Theme";
import { createRoot } from "react-dom/client";
import App from "./App";
createRoot(document.getElementById("root")!).render(
  <ThemeProvider>
    <App />
  </ThemeProvider>,
);

// Reload from current session storage instead of restoring a cached dashboard
// after another page in this tab signed out or switched accounts.
window.addEventListener("pagehide", (event) => {
  if (event.persisted) document.getElementById("root")!.hidden = true;
});
window.addEventListener("pageshow", (event) => {
  if (event.persisted) location.reload();
});
