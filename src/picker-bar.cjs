"use strict";
// Only the local toolbar has this preload. Catalog pages never get this IPC.
const { ipcRenderer } = require("electron");
window.addEventListener("DOMContentLoaded", () => {
  for (const button of document.querySelectorAll("nav button")) {
    button.addEventListener("click", () =>
      ipcRenderer.send("picker:action", button.id),
    );
  }
  ipcRenderer.on("picker:state", (_event, canSelect, canGoBack) => {
    document.getElementById("select").disabled = !canSelect;
    document.getElementById("back").disabled = !canGoBack;
  });
});
