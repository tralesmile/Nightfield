// Shared helpers for the end-to-end test scripts: simulated players over WebSocket.

export const URL_BASE = process.env.URL_BASE ?? "ws://localhost:3000";
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const log = (...a) => console.log(new Date().toISOString().slice(14, 19), ...a);
let failed = false;
export const check = (ok, what) => { console.log(ok ? "  PASS" : "  FAIL", what); if (!ok) failed = true; };
export function finish(clients) {
  for (const c of clients) c.ws.close();
  console.log(failed ? "\nSOME CHECKS FAILED" : "\nALL CHECKS PASSED");
  process.exit(failed ? 1 : 0);
}

export function client(name, ROOM, token) {
  const c = { name, id: "", token: "", state: null, events: [], fx: [], rejected: "" };
  c.ws = new WebSocket(`${URL_BASE}/ws?room=${ROOM}`);
  c.send = (m) => c.ws.send(JSON.stringify(m));
  c.ready = new Promise((res) => {
    c.ws.onopen = () => c.send({ t: "join", name, ...(token ? { token } : {}) });
    c.ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.t === "welcome") { c.id = m.id; c.token = m.token; res(); }
      if (m.t === "reject") c.rejected = m.reason;
      if (m.t === "state") c.state = m;
      if (m.t === "event") { c.events.push(m.text); }
      if (m.t === "fx") { c.fx.push(m); }
    };
  });
  c.me = () => c.state?.players.find((p) => p.id === c.id);
  c.moveTo = async (x, y, tol = 8, maxMs = 15000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < maxMs) {
      const me = c.me();
      if (me) {
        const dx = x - me.x, dy = y - me.y, d = Math.hypot(dx, dy);
        if (d < tol) { c.send({ t: "input", dx: 0, dy: 0 }); return true; }
        const k = Math.min(1, d / 40); // slow down near the target so we do not overshoot
        c.send({ t: "input", dx: (dx / d) * k, dy: (dy / d) * k });
      }
      await sleep(60);
    }
    c.send({ t: "input", dx: 0, dy: 0 });
    return false;
  };
  return c;
}

export async function waitFor(fn, ms, what) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (fn()) return true; await sleep(100); }
  log("timeout waiting for", what);
  return false;
}

