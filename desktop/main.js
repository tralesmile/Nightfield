// Nightfield desktop app (Electron): a window that plays the game, for a Steam or itch.io build.
// The page and art come from desktop/www (made by `npm run build:desktop` in the repo root) and are served
// over a private app:// scheme, so ES modules, fetch and localStorage (the account token) work as on the web.
// The villages run on your hosted game server, named when the www folder is built.
const { app, BrowserWindow, Menu, protocol, shell } = require("electron");
const { readFile } = require("node:fs/promises");
const path = require("node:path");

const WWW = path.join(__dirname, "www");
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
};

// app:// behaves like an https site: secure context, fetch allowed, its own localStorage
protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);

/** Serves a file from the www folder for app://nightfield/<path>; never anything outside it. */
async function serve(request) {
  const url = new URL(request.url);
  const rel = decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname);
  const file = path.normalize(path.join(WWW, rel));
  if (!file.startsWith(WWW + path.sep)) return new Response("Forbidden", { status: 403 });
  try {
    const body = await readFile(file);
    return new Response(body, { headers: { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" } });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 760,
    minWidth: 800,
    minHeight: 500,
    backgroundColor: "#121826",
    title: "Nightfield",
    icon: path.join(WWW, "icons", "icon-512.png"),
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.loadURL("app://nightfield/index.html");

  // links the game opens (none today) go to the real browser, never inside the game window
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (!url.startsWith("app://")) e.preventDefault();
  });
  // F11 or Alt+Enter: full screen
  win.webContents.on("before-input-event", (e, input) => {
    if (input.type !== "keyDown") return;
    if (input.key === "F11" || (input.alt && input.key === "Enter")) {
      win.setFullScreen(!win.isFullScreen());
      e.preventDefault();
    }
  });
  return win;
}

app.whenReady().then(() => {
  protocol.handle("app", serve);
  Menu.setApplicationMenu(null);
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});
app.on("window-all-closed", () => {
  // closing the window leaves the village; the page sends "leave" so the server saves the farm
  if (process.platform !== "darwin") app.quit();
});

module.exports = { serve };
