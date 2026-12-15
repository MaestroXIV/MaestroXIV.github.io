"use strict";
/* Sync spike: proves sign-in, per-file Drive access, sharing and token renewal
   from an installed PWA. Throwaway code, not the app. */

const SCOPE = "https://www.googleapis.com/auth/drive.file";
const DRIVE = "https://www.googleapis.com/drive/v3/files";
const SHEETS = "https://sheets.googleapis.com/v4/spreadsheets";
const KEY = "trackerSpike.";
const $ = (id) => document.getElementById(id);

const store = {
  get(k, d = null) { try { return JSON.parse(localStorage.getItem(KEY + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(KEY + k, JSON.stringify(v)); } catch {} },
};

const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
let log = store.get("log", []);
let token = store.get("token"); // {value, at, exp}
let tokenClient = null;
let pending = null;

const clientId = () => (window.SPIKE_CONFIG && SPIKE_CONFIG.clientId) || store.get("clientId", "");
// The OAuth client ID starts with the Cloud project number, which is what the Picker calls the app ID.
const projectNumber = () => clientId().split("-")[0];
const valid = () => !!token && Date.now() < token.exp - 30000;

/* ---------- output ---------- */
function scrub(s) {
  return String(s)
    .replace(/[^\s@"']+@[^\s@"']+\.[a-z]+/gi, "<email>")
    .replace(/ya29\.[\w.-]+/g, "<token>")
    .replace(/\b[\w-]{40,}\b/g, "<id>");
}
function note(step, result, detail = "") {
  log.push({ t: new Date().toISOString(), step, result, detail: scrub(detail), installed: standalone });
  log = log.slice(-200);
  store.set("log", log);
  drawLog();
}
function drawLog() {
  $("log").textContent = log.map((l) =>
    `${l.t.slice(0, 19).replace("T", " ")}Z  ${l.installed ? "app" : "tab"}  ${l.step}: ${l.result}${l.detail ? " (" + l.detail + ")" : ""}`).join("\n");
}
function say(id, text, ok) {
  const el = $(id);
  el.textContent = text;
  el.className = "out" + (ok === true ? " ok" : ok === false ? " bad" : "");
}
function refresh() {
  const on = valid();
  const mins = token ? Math.round((token.exp - Date.now()) / 60000) : 0;
  $("tok").textContent = !clientId() ? "Waiting for a client ID."
    : !token ? "Not connected."
    : on ? `Connected. Access lasts another ${mins} min.`
    : `Access expired ${-mins} min ago. Tap Renew now.`;
  $("s-config").hidden = !!clientId();
  $("b-connect").disabled = !tokenClient || !!pending;
  $("b-renew").disabled = !tokenClient || !store.get("account") || !!pending;
  for (const b of ["b-create", "b-share", "b-pick", "b-check"]) $(b).disabled = !on;
}

/* ---------- sign-in ---------- */
window.spikeGisFailed = () => { note("google script", "failed to load"); say("o-connect", "Google's sign-in script did not load. Check the connection and reload.", false); };
window.spikeGisReady = () => {
  if (!clientId()) return refresh();
  tokenClient = google.accounts.oauth2.initTokenClient({
    client_id: clientId(),
    scope: SCOPE,
    callback: onToken,
    error_callback: (e) => finish(false, e.type || "unknown error"),
  });
  refresh();
  // Expired since last visit: try once with no tap at all, to see whether Chrome allows it.
  if (token && !valid() && store.get("account")) ask("renew on open, no tap", { prompt: "none" });
};

// Must run synchronously inside the tap handler, or the browser blocks the popup.
function ask(kind, opts) {
  if (pending) return;
  const age = token ? Math.round((Date.now() - token.at) / 60000) : null;
  pending = { kind, start: performance.now(), age };
  pending.timer = setTimeout(() => finish(false, "no answer in 90 s"), 90000);
  $("seen").hidden = true;
  say("o-connect", "Waiting for Google…");
  // "Connect" always offers the account chooser (two people may share a computer); renewals go straight to the known account.
  const hint = opts.prompt === "select_account" ? null : store.get("account");
  try { tokenClient.requestAccessToken(hint ? { ...opts, login_hint: hint } : opts); }
  catch (e) { finish(false, e.message); }
  refresh();
}
function finish(ok, detail) {
  if (!pending) return;
  clearTimeout(pending.timer);
  const ms = Math.round(performance.now() - pending.start);
  const age = pending.age === null ? "" : `, previous token ${pending.age} min old`;
  note(pending.kind, ok ? "ok" : "FAILED", `${ms} ms${age}${detail ? ", " + detail : ""}`);
  say("o-connect", ok ? `Connected in ${(ms / 1000).toFixed(1)} s.` : `Google did not give access: ${detail}.`, ok);
  $("seen").hidden = !ok;
  pending = null;
  refresh();
}
async function onToken(r) {
  if (r.error) return finish(false, r.error);
  if (!google.accounts.oauth2.hasGrantedAllScopes(r, SCOPE)) return finish(false, "the Drive box was left unticked");
  token = { value: r.access_token, at: Date.now(), exp: Date.now() + Number(r.expires_in) * 1000 };
  store.set("token", token);
  finish(true, `lasts ${Math.round(r.expires_in / 60)} min`);
  try {
    const me = await api("https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)");
    store.set("account", me.user.emailAddress);
  } catch (e) { note("read account", "FAILED", e.message); }
  refresh();
}

/* ---------- Google APIs ---------- */
async function api(url, { method = "GET", body } = {}) {
  const r = await fetch(url, {
    method,
    headers: { Authorization: "Bearer " + token.value, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch {}
  if (!r.ok) {
    const err = new Error(`${r.status} ${(data.error && data.error.message) || r.statusText}`);
    err.status = r.status;
    throw err;
  }
  return data;
}
async function findSheet(kind) {
  const q = `appProperties has { key='trackerSpike' and value='${kind}' } and trashed=false`;
  const r = await api(`${DRIVE}?q=${encodeURIComponent(q)}&orderBy=createdTime&fields=files(id,name,webViewLink,ownedByMe)`);
  return r.files[0] || null;
}
async function createSheet(kind) {
  return api(`${DRIVE}?fields=id,name,webViewLink`, {
    method: "POST",
    body: { name: `Tracker sync test (${kind})`, mimeType: "application/vnd.google-apps.spreadsheet", appProperties: { trackerSpike: kind } },
  });
}
async function writeAndRead(id, who) {
  const stamp = new Date().toISOString();
  const range = encodeURIComponent("A:C");
  await api(`${SHEETS}/${id}/values/${range}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, {
    method: "POST", body: { values: [[stamp, who, standalone ? "installed app" : "browser tab"]] },
  });
  const rows = (await api(`${SHEETS}/${id}/values/${range}`)).values || [];
  if (!rows.some((r) => r[0] === stamp)) throw new Error("the row written was not read back");
  return rows.length;
}
async function run(btn, out, step, fn) {
  $(btn).disabled = true;
  say(out, "Working…");
  const t = performance.now();
  try {
    const msg = await fn();
    note(step, "ok", `${Math.round(performance.now() - t)} ms, ${msg}`);
    say(out, msg, true);
  } catch (e) {
    note(step, "FAILED", e.message);
    say(out, e.message, false);
  }
  refresh();
}

/* ---------- buttons ---------- */
$("b-cid").onclick = () => {
  const v = $("cid").value.trim();
  if (!/^\d+-[\w-]+\.apps\.googleusercontent\.com$/.test(v)) return say("o-cid", "That is not a client ID. It ends in .apps.googleusercontent.com.", false);
  store.set("clientId", v);
  if (window.google && google.accounts) spikeGisReady(); else refresh();
};
$("b-connect").onclick = () => ask("connect", { prompt: "select_account" });
$("b-renew").onclick = () => ask("renew with a tap", { prompt: "" });
document.querySelectorAll("[data-seen]").forEach((b) => {
  b.onclick = () => { note("seen on screen", b.dataset.seen); $("seen").hidden = true; };
});

$("b-create").onclick = () => run("b-create", "o-create", "create or find sheets", async () => {
  const parts = [];
  for (const kind of ["private", "shared"]) {
    let f = await findSheet(kind);
    const found = !!f;
    if (!f) f = await createSheet(kind);
    const n = await writeAndRead(f.id, "Gregor");
    parts.push(`${kind} sheet ${found ? "found" : "created"}, ${n} row${n === 1 ? "" : "s"}`);
  }
  return parts.join("; ") + ".";
});

$("b-share").onclick = () => {
  const mail = $("mail").value.trim();
  if (!$("mail").checkValidity() || !mail) return say("o-share", "Enter Hana's email address.", false);
  run("b-share", "o-share", "share", async () => {
    const f = await findSheet("shared");
    if (!f) throw new Error("No shared sheet yet. Do step 2 first.");
    const link = `${location.origin}${location.pathname}#pick=${f.id}`;
    const msg = `Open this on a computer to connect the shared tracker sheet: ${link}`;
    await api(`${DRIVE}/${f.id}/permissions?sendNotificationEmail=true&emailMessage=${encodeURIComponent(msg)}`, {
      method: "POST", body: { type: "user", role: "writer", emailAddress: mail },
    });
    return "Shared. Google is emailing her the link.";
  });
};

const pickId = () => new URLSearchParams(location.hash.slice(1)).get("pick") || store.get("pick", "");
let pickerLoad = null;
const loadPicker = () => (pickerLoad ??= new Promise((ok, no) => {
  const s = document.createElement("script");
  s.src = "https://apis.google.com/js/api.js";
  s.onload = () => gapi.load("picker", { callback: ok, onerror: () => no(new Error("The picker did not load.")) });
  s.onerror = () => no(new Error("The picker did not load."));
  document.head.append(s);
}));

$("b-pick").onclick = () => run("b-pick", "o-pick", "pick shared sheet", async () => {
  const id = pickId();
  if (!id) throw new Error("Open this page from the link in the email, so it knows which sheet to show.");
  // Is the picker needed at all? Expected: 404 until the file has been picked.
  try { await api(`${DRIVE}/${id}?fields=id`); note("open by ID before picking", "ok", "picker not needed"); }
  catch (e) { note("open by ID before picking", "refused", String(e.status || e.message)); }
  await loadPicker();
  const picked = await new Promise((ok, no) => {
    const view = new google.picker.DocsView(google.picker.ViewId.SPREADSHEETS).setFileIds(id);
    const b = new google.picker.PickerBuilder()
      .addView(view).setAppId(projectNumber()).setOAuthToken(token.value).setOrigin(location.origin)
      .setCallback((d) => {
        if (d.action === google.picker.Action.PICKED) ok(d.docs[0].id);
        if (d.action === google.picker.Action.CANCEL) no(new Error("The picker was closed without choosing the sheet."));
      });
    const key = $("key").value.trim();
    if (key) b.setDeveloperKey(key);
    b.build().setVisible(true);
  });
  const n = await writeAndRead(picked, "Hana");
  return `Access granted, row ${n} written.`;
});

$("b-check").onclick = () => run("b-check", "o-check", "shared sheet without picker", async () => {
  const f = await findSheet("shared");
  if (!f) throw new Error("This account cannot see the shared sheet yet. Do step 4 first.");
  const n = await writeAndRead(f.id, f.ownedByMe ? "Gregor" : "Hana");
  return `${f.ownedByMe ? "Own" : "Shared"} sheet found, row ${n} written.`;
});

$("b-copy").onclick = async () => {
  const head = `Installed: ${standalone}\nBrowser: ${navigator.userAgent}\n\n`;
  try { await navigator.clipboard.writeText(head + $("log").textContent); say("o-copy", "Copied.", true); }
  catch { say("o-copy", "Copying was blocked. Select the text below instead.", false); }
};
$("b-forget").onclick = () => {
  Object.keys(localStorage).filter((k) => k.startsWith(KEY) && k !== KEY + "clientId").forEach((k) => localStorage.removeItem(k));
  location.reload();
};

/* ---------- start ---------- */
const fromLink = new URLSearchParams(location.hash.slice(1)).get("pick");
if (fromLink) store.set("pick", fromLink);
if (fromLink) { $("s-gregor").hidden = true; $("s-share").hidden = true; }
$("env").textContent = (standalone ? "Running as an installed app." : "Running in a browser tab. On a phone, install it first: browser menu, Add to Home screen.");
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch((e) => note("service worker", "FAILED", e.message));
drawLog();
refresh();
setInterval(refresh, 20000);
