const FIREBASE_DB_URL = "https://project-f51d8-default-rtdb.firebaseio.com";
const PRESENCE_PATH = "presence";
const BEAT_MS = 15000;
const STALE_MS = 45000;
const USER_KEY = "krillion_user";
const COOKIE_KEY = "krillion_cookies";

const authButtons = document.getElementById("authButtons");
const userMenu = document.getElementById("userMenu");
const userMenuBtn = document.getElementById("userMenuBtn");
const userDropdown = document.getElementById("userDropdown");
const userAvatar = document.getElementById("userAvatar");
const userName = document.getElementById("userName");
const dropdownName = document.getElementById("dropdownName");
const dropdownEmail = document.getElementById("dropdownEmail");
const liveClock = document.getElementById("liveClock");
const presenceBtn = document.getElementById("presenceBtn");
const presenceLabel = document.getElementById("presenceLabel");
const presencePanel = document.getElementById("presencePanel");
const presenceList = document.getElementById("presenceList");
const presenceSearch = document.getElementById("presenceSearch");
const presencePanelTitle = document.getElementById("presencePanelTitle");
const cookieBanner = document.getElementById("cookieBanner");
const cookieAccept = document.getElementById("cookieAccept");
const cookieReject = document.getElementById("cookieReject");

function loadUser() {
  try { return JSON.parse(localStorage.getItem(USER_KEY) || "null"); } catch { return null; }
}
function saveUser(user) {
  if (!user) localStorage.removeItem(USER_KEY);
  else localStorage.setItem(USER_KEY, JSON.stringify(user));
}
function sessionId() {
  let id = sessionStorage.getItem("krillion_sid");
  if (!id) {
    id = "s_" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    sessionStorage.setItem("krillion_sid", id);
  }
  return id;
}
function myUid() {
  const u = loadUser();
  if (u && u.email) return "u_" + u.email.toLowerCase().replace(/[^a-z0-9]/g, "_").slice(0, 48);
  return sessionId();
}
function myName() {
  const u = loadUser();
  return u ? (u.name || u.email || "User") : "Guest";
}
function isSignedIn() {
  const u = loadUser();
  return Boolean(u && u.email);
}
function openUserMenu() {
  if (!userDropdown || !userMenuBtn) return;
  userDropdown.classList.remove("hidden");
  userMenuBtn.setAttribute("aria-expanded", "true");
  userMenuBtn.classList.add("open");
}
function closeUserMenu() {
  if (!userDropdown || !userMenuBtn) return;
  userDropdown.classList.add("hidden");
  userMenuBtn.setAttribute("aria-expanded", "false");
  userMenuBtn.classList.remove("open");
}
function toggleUserMenu() {
  if (!userDropdown) return;
  if (userDropdown.classList.contains("hidden")) openUserMenu();
  else closeUserMenu();
}
function renderAuthUI() {
  const user = loadUser();
  if (user && user.email) {
    if (authButtons) authButtons.classList.add("hidden");
    if (userMenu) userMenu.classList.remove("hidden");
    if (userName) userName.textContent = user.name || user.email;
    if (dropdownName) dropdownName.textContent = user.name || "User";
    if (dropdownEmail) dropdownEmail.textContent = user.email;
    if (userAvatar) {
      if (user.picture) {
        userAvatar.src = user.picture;
        userAvatar.classList.remove("hidden");
      } else {
        userAvatar.removeAttribute("src");
        userAvatar.classList.add("hidden");
      }
    }
  } else {
    if (authButtons) authButtons.classList.remove("hidden");
    if (userMenu) userMenu.classList.add("hidden");
    closeUserMenu();
  }
}

function signOut() {
  saveUser(null);
  renderAuthUI();
  beatPresence();
  showToast("Signed out");
}

if (userMenuBtn) {
  userMenuBtn.addEventListener("click", event => {
    event.stopPropagation();
    toggleUserMenu();
  });
}
if (userDropdown) {
  userDropdown.addEventListener("click", event => {
    const item = event.target.closest("[data-action]");
    if (!item) return;
    const action = item.dataset.action;
    if (action === "signout") signOut();
    else if (action === "settings") { if (typeof window.openKrillionSettings === "function") window.openKrillionSettings(); else showToast("Settings unavailable"); }
    else if (action === "help") showToast("Help coming soon");
    closeUserMenu();
  });
}
document.addEventListener("click", event => {
  if (userMenu && !userMenu.contains(event.target)) closeUserMenu();
});

function presenceEntryUrl(id) {
  return `${FIREBASE_DB_URL}/${PRESENCE_PATH}/${id}.json`;
}
function presenceRootUrl() {
  return `${FIREBASE_DB_URL}/${PRESENCE_PATH}.json`;
}
async function beatPresence() {
  const id = sessionId();
  const body = {
    uid: myUid(),
    name: myName(),
    signedIn: isSignedIn(),
    ts: Date.now()
  };
  try {
    await fetch(presenceEntryUrl(id), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      keepalive: true
    });
  } catch (_) {}
}
async function clearPresence() {
  try {
    await fetch(presenceEntryUrl(sessionId()), { method: "DELETE", keepalive: true });
  } catch (_) {}
}
function formatPresenceLabel(count) {
  return "Active: " + count;
}
async function refreshPresenceList() {
  if (!presenceList) return;
  let data = null;
  try {
    const res = await fetch(presenceRootUrl(), { cache: "no-store" });
    if (res.ok) data = await res.json();
  } catch (_) {}
  const now = Date.now();
  const entries = [];
  if (data && typeof data === "object") {
    Object.keys(data).forEach(sid => {
      const e = data[sid];
      if (!e || !e.ts) return;
      if (now - e.ts > STALE_MS) return;
      entries.push({
        sid,
        uid: e.uid || sid,
        name: e.name || "User",
        signedIn: !!e.signedIn,
        ts: e.ts
      });
    });
  }
  entries.sort((a, b) => b.ts - a.ts);
  const q = presenceSearch ? presenceSearch.value.trim().toLowerCase() : "";
  const filtered = q
    ? entries.filter(e => String(e.name || "").toLowerCase().includes(q))
    : entries;
  if (presenceLabel) presenceLabel.textContent = formatPresenceLabel(entries.length);
  if (presencePanelTitle) presencePanelTitle.textContent = "Active users (" + entries.length + ")";
  presenceList.innerHTML = filtered.map(e => {
    const online = now - e.ts < STALE_MS;
    return `<li class="presence-item" data-uid="${escapeAttr(e.uid)}" data-name="${escapeAttr(e.name)}" data-signed="${e.signedIn ? "1" : "0"}" data-sid="${escapeAttr(e.sid)}">
      <span class="presence-dot-sm ${online ? "online" : ""}"></span>
      <span class="presence-item-name">${escapeHtml(e.name)}</span>
      <span class="presence-item-meta">${e.signedIn ? "signed in" : "guest"}</span>
    </li>`;
  }).join("") || `<li class="presence-empty">No one else is here</li>`;
}
function escapeHtml(text) {
  const el = document.createElement("div");
  el.textContent = text == null ? "" : String(text);
  return el.innerHTML;
}
function escapeAttr(text) {
  return String(text == null ? "" : text)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
if (presenceBtn) {
  presenceBtn.addEventListener("click", event => {
    event.stopPropagation();
    if (!presencePanel) return;
    const open = presencePanel.classList.toggle("hidden") === false;
    if (open) refreshPresenceList();
  });
}
if (presenceSearch) {
  presenceSearch.addEventListener("input", () => refreshPresenceList());
  presenceSearch.addEventListener("click", e => e.stopPropagation());
}
document.addEventListener("click", event => {
  if (presencePanel && !presencePanel.classList.contains("hidden")) {
    const widget = document.getElementById("presenceWidget");
    if (widget && !widget.contains(event.target)) presencePanel.classList.add("hidden");
  }
});

function tickClock() {
  if (!liveClock) return;
  const now = new Date();
  liveClock.textContent = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}
tickClock();
setInterval(tickClock, 1000);

function showToast(message) {
  const toast = document.getElementById("toast");
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add("show");
  setTimeout(() => toast.classList.remove("show"), 1600);
}

// Cookie banner
function cookieChoice() {
  try { return localStorage.getItem(COOKIE_KEY); } catch { return null; }
}
function setCookieChoice(val) {
  try { localStorage.setItem(COOKIE_KEY, val); } catch (_) {}
}
function maybeShowCookieBanner() {
  if (!cookieBanner) return;
  if (cookieChoice()) cookieBanner.classList.add("hidden");
  else cookieBanner.classList.remove("hidden");
}
if (cookieAccept) cookieAccept.addEventListener("click", () => { setCookieChoice("accept"); cookieBanner.classList.add("hidden"); });
if (cookieReject) cookieReject.addEventListener("click", () => { setCookieChoice("reject"); cookieBanner.classList.add("hidden"); });

renderAuthUI();
maybeShowCookieBanner();
beatPresence();
setInterval(beatPresence, BEAT_MS);
refreshPresenceList();
setInterval(refreshPresenceList, BEAT_MS);
window.addEventListener("beforeunload", clearPresence);

// ---- Prompts app (unchanged core) ----
const results = document.getElementById("results");
const searchInput = document.getElementById("searchInput");
const tierBar = document.getElementById("tierBar");
const promptCounter = document.getElementById("promptCounter");
const autocorrectToggle = document.getElementById("autocorrectToggle");
const toggleLabel = document.getElementById("toggleLabel");
const autocorrectBanner = document.getElementById("autocorrectBanner");

let promptsData = null;
let currentTier = "krillion";
let autocorrectOn = true;

async function loadPrompts() {
  try {
    const res = await fetch("./prompts.json?v=" + Date.now(), { cache: "no-store" });
    if (!res.ok) throw new Error("prompts " + res.status);
    promptsData = await res.json();
    render();
  } catch (e) {
    if (results) results.innerHTML = `<p class="empty">Could not load prompts.</p>`;
    console.error(e);
  }
}

function tierList(tier) {
  if (!promptsData) return [];
  if (tier === "all") {
    const all = [];
    Object.keys(promptsData).forEach(k => {
      const arr = promptsData[k];
      if (Array.isArray(arr)) arr.forEach(p => all.push(Object.assign({ tier: k }, typeof p === "string" ? { prompt: p, answer: "" } : p)));
    });
    return all;
  }
  const arr = promptsData[tier] || promptsData[tier.toUpperCase()] || [];
  return Array.isArray(arr) ? arr.map(p => (typeof p === "string" ? { prompt: p, answer: "", tier } : Object.assign({ tier }, p))) : [];
}

function normalize(s) {
  return String(s || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}

function render() {
  if (!results) return;
  const list = tierList(currentTier);
  const q = normalize(searchInput ? searchInput.value : "");
  let shown = list;
  if (q) {
    shown = list.filter(p => normalize(p.prompt).includes(q) || normalize(p.answer).includes(q));
    if (!shown.length && autocorrectOn) {
      // soft match: token overlap
      const tokens = q.split(" ").filter(Boolean);
      shown = list.filter(p => {
        const hay = normalize(p.prompt + " " + p.answer);
        return tokens.some(t => t.length > 2 && hay.includes(t));
      });
      if (autocorrectBanner) {
        autocorrectBanner.textContent = shown.length ? "Showing close matches" : "";
      }
    } else if (autocorrectBanner) autocorrectBanner.textContent = "";
  } else if (autocorrectBanner) autocorrectBanner.textContent = "";

  if (promptCounter) promptCounter.innerHTML = `Available Prompts: <strong>${shown.length}</strong>`;
  if (!shown.length) {
    results.innerHTML = `<p class="empty">No prompts found.</p>`;
    return;
  }
  results.innerHTML = shown.map(p => {
    const title = escapeHtml(p.prompt || "");
    const ans = escapeHtml(p.answer || "");
    return `<article class="prompt-card" data-answer="${escapeAttr(p.answer || "")}">
      <div class="prompt-text">${title}</div>
      <div class="answer-text">${ans || "<em>No answer listed</em>"}</div>
    </article>`;
  }).join("");
}

if (tierBar) {
  tierBar.addEventListener("click", event => {
    const btn = event.target.closest(".tier-btn");
    if (!btn) return;
    currentTier = btn.dataset.tier || "krillion";
    tierBar.querySelectorAll(".tier-btn").forEach(b => {
      const on = b === btn;
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    render();
  });
}
if (searchInput) searchInput.addEventListener("input", render);
if (autocorrectToggle) {
  autocorrectToggle.addEventListener("click", () => {
    autocorrectOn = !autocorrectOn;
    autocorrectToggle.classList.toggle("on", autocorrectOn);
    autocorrectToggle.setAttribute("aria-checked", autocorrectOn ? "true" : "false");
    if (toggleLabel) toggleLabel.textContent = autocorrectOn ? "Autocorrect ON" : "Autocorrect OFF";
    render();
  });
}
if (results) {
  results.addEventListener("click", event => {
    const card = event.target.closest(".prompt-card");
    if (!card) return;
    const text = card.dataset.answer || "";
    if (!text) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => showToast("Copied")).catch(() => showToast("Copy failed"));
    } else showToast("Copy failed");
  });
}

loadPrompts();
