import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/gfs-didot/greek-400.css";
import "@fontsource/gfs-didot/latin-400.css";
import "@fontsource-variable/commissioner/wght.css";
import "./styles/index.css";
import { App } from "./App";
import { AppStateProvider } from "./state";

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("Missing #root element");
}

createRoot(rootEl).render(
  <StrictMode>
    <AppStateProvider>
      <App />
    </AppStateProvider>
  </StrictMode>,
);
