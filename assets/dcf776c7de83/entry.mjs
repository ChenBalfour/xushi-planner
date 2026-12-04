import React from "./react.mjs";
import { createRoot } from "./react-dom.mjs";
import PlannerBoard from "./planner-board.mjs";
import { localDate } from "./planner.mjs";
const cloud = document.querySelector('meta[name="planner-cloud"]')?.content === "yes";
const publicDemo = document.querySelector('meta[name="planner-demo"]')?.content === "yes";
const root = document.getElementById("root");
const report = error => { console.error(error); root.dataset.error = error.message; root.textContent = "看板加载失败，请刷新重试。"; };
try { createRoot(root, { onUncaughtError: report }).render(React.createElement(PlannerBoard, { today: localDate(), cloud, publicDemo })); } catch (error) { report(error); }