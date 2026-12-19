import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.js";
import "./styles.css";
import { installScrollHints } from "./ui/scrollhint.js";

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
installScrollHints();
