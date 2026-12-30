import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.js";
import "./styles.css";
import { Safety } from "./ui/Safety.js";
import { installScrollHints } from "./ui/scrollhint.js";

createRoot(document.getElementById("root")!).render(<StrictMode><Safety><App /></Safety></StrictMode>);
installScrollHints();
