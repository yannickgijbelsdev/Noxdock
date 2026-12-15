import React from "react";
import ReactDOM from "react-dom/client";
import "@/index.css";
import "@/styles/theme-dark.css";
import "@/styles/theme-dark-vdc.css";
import "@/styles/notifications.css";
import { startThemeClock } from "@/lib/theme";
import App from "@/App";

// Light / dark / auto (follows sunrise & sunset) — same engine as Clara.
startThemeClock();

const root = ReactDOM.createRoot(document.getElementById("root"));
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
