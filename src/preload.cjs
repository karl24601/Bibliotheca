const { contextBridge, ipcRenderer } = require("electron");
const sync = (k) => (value) => {
  const res = ipcRenderer.sendSync(k, value);
  if (res.error) throw Error(res.error);
  return res.value;
};
const call = (k) => (value) => ipcRenderer.invoke(k, value);
const listen = (event) => (callback) => {
  const handler = (_event, value) => callback(value);
  ipcRenderer.on(event, handler);
  return () => {
    ipcRenderer.removeListener(event, handler);
  };
};
contextBridge.exposeInMainWorld("desktop", {
  mcp: call("mcp"),
  mcpCommit: sync("mcpCommit"),
  onMcpWrite: listen("mcpWrite"),
  researchThinking: sync("researchThinking"),
  onAnalysisProgress: listen("analysisProgress"),
  aiProfiles: call("aiProfiles"),
  researchOnline: sync("researchOnline"),
  aiPrompts: sync("aiPrompts"),
  state: sync("state"),
  save: sync("save"),
  recent: sync("recent"),
  resetExample: sync("resetExample"),
  ocrDefault: sync("ocrDefault"),
  mineru: call("mineru"),
  recognition: call("recognition"),
  smart: call("smart"),
  viewOptions: sync("viewOptions"),
  zoteroKey: call("zoteroKey"),
  revealZoteroKey: call("revealZoteroKey"),
  nameRules: sync("nameRules"),
  roleFormats: sync("roleFormats"),
  rssRules: sync("rssRules"),
  editionFormats: sync("editionFormats"),
  citationRules: sync("citationRules"),
  cloudBackup: call("cloudBackup"),
  exportBackup: call("exportBackup"),
  backupSchedule: sync("backupSchedule"),
  fileOptions: sync("fileOptions"),
  fontList: call("fontList"),
  fontSettings: sync("fontSettings"),
  matchMinimum: sync("matchMinimum"),
  results: call("results"),
  libraries: sync("libraries"),
  openLibrary: call("openLibrary"),
  deleteLibrary: call("deleteLibrary"),
  swap: sync("swap"),
  directory: call("directory"),
  exportFile: call("export"),
  books: call("books"),
  subfolders: call("subfolders"),
  match: call("match"),
  rename: call("rename"),
  open: call("open"),
  pickBook: call("pickBook"),
  service: call("service"),
});
