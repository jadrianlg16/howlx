import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { installDemoNetwork } from "./net";
import { DemoApp } from "./DemoApp";
import "./styles.css";

// Before React mounts: every request the workspace makes has to be answered
// from fixtures, including the ones fired on first render.
installDemoNetwork();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <DemoApp />
  </StrictMode>,
);
