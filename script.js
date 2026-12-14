"use strict";

const DATA_URL =
  "https://raw.githubusercontent.com/zirconlynx/Krillion-Data/refs/heads/main/prompts.json";
const FUZZY_THRESHOLD = 45;
const TOAST_MS = 1400;

const FIREBASE_DB_URL = "https://project-f51d8-default-rtdb.firebaseio.com";
const PRESENCE_PATH = "presence";
const PRESENCE_STALE_MS = 45000;
const PRESENCE_BEAT_MS = 8000;
const PRESENCE_POLL_MS = 4000;

const SESSION_ID = (() => {
  let id = sessionStorage.getItem("krillion_sid");
  if (!id) {
    id = "s_" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    sessionStorage.setItem("krillion_sid", id);
  }
  return id;
})();

const USER_KEY = "krillion_user";
const COOKIE_KEY = "krillion_cookies";

const searchInput = document.getElementById("searchInput");
const resultsDiv = document.getElementById("results");
const promptCounter = document.getElementById("promptCounter");
const autocorrectToggle = document.getElementById("autocorrectToggle");
const toggleLabel = document.getElementById("toggleLabel");
const autocorrectBanner = document.getElementById("autocorrectBanner");
const tierBar = document.getElementById("tierBar");
const toastDiv = document.getElementById("toast");
const cookieBanner = document.getElementById("cookieBanner");
const cookieAccept = document.getElementById("cookieAccept");
const cookieReject = document.getElementById("cookieReject");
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
const presencePanelTitle = document.getElementById("presencePanelTitle");
const presenceList = document.getElementById("presenceList");
const presenceSearch = document.getElementById("presenceSearch");

let prompts = [];
let selectedTier = "krillion";
let autocorrectOn = true;
let presenceCache = {};

const TIERS = [
  { key: "krillion", label: "ONE IN A KRILLION" },
  { key: "deep cut", label: "DEEP CUT" },
  { key: "rare", label: "RARE" },
  { key: "schooler", label: "SCHOOLER" },
  { key: "too clever", label: "TOO CLEVER" },
  { key: "plankton", label: "PLANKTON" },
];

function escapeHtml(text) {
  const el = document.createElement("div");
  el.textContent = text == null ? "" : String(text);
  return el.innerHTML;
}

function showLoadError() {
  if (resultsDiv) {
    resultsDiv.innerHTML =
      '<div class="empty-state">Could not load prompts. Check your connection and refresh.</div>';
  }
  if (promptCounter) {
    promptCounter.innerHTML = "Available Prompts: <strong>0</strong>";
  }
}

function loadUser() {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveUser(user) {
  if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
  else localStorage.removeItem(USER_KEY);
}

function updateClock() {
  if (!liveClock) return;
  const now = new Date();
  liveClock.textContent = now.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });
}

function openUserMenu() {
  if (!userDropdown || !userMenuBtn) return;
  closeAllTopPanels("user");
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
    if (dropdownEmail) dropdownEmail.textContent = user.email || "";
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

function presenceSelfPayload() {
  const user = loadUser();
  const signedIn = Boolean(user && user.email);
  const uid = signedIn
    ? "u_" + user.email.toLowerCase().replace(/[^a-z0-9]/g, "_").slice(0, 48)
    : SESSION_ID;
  return {
    id: SESSION_ID,
    uid,
    name: signedIn ? user.name || user.email : "Guest",
    signedIn,
    ts: Date.now(),
  };
}

async function beatPresence() {
  const entry = presenceSelfPayload();
  presenceCache[SESSION_ID] = entry;
  try {
    await fetch(presenceEntryUrl(SESSION_ID), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(entry),
    });
  } catch (err) {
    console.warn("Presence beat failed:", err);
  }
  renderPresence();
}

async function removeSelfPresence() {
  delete presenceCache[SESSION_ID];
  try {
    await fetch(presenceEntryUrl(SESSION_ID), {
      method: "DELETE",
      keepalive: true,
    });
  } catch {
    /* ignore */
  }
}

function prunePresenceMap(map) {
  const now = Date.now();
  const next = {};
  if (!map || typeof map !== "object") return next;
  for (const [id, entry] of Object.entries(map)) {
    if (!entry || !entry.ts) continue;
    if (now - entry.ts > PRESENCE_STALE_MS) continue;
    next[id] = entry;
  }
  return next;
}

async function fetchPresence() {
  try {
    const res = await fetch(presenceRootUrl(), { cache: "no-store" });
    if (!res.ok) throw new Error("presence " + res.status);
    const data = await res.json();
    presenceCache = prunePresenceMap(data);
    if (!presenceCache[SESSION_ID]) presenceCache[SESSION_ID] = presenceSelfPayload();
  } catch (err) {
    console.warn("Presence fetch failed:", err);
  }
  renderPresence();
}

function getPresenceEntries() {
  return Object.values(presenceCache || {}).sort((a, b) => (b.ts || 0) - (a.ts || 0));
}

function closeAllTopPanels(except) {
  if (except !== "presence" && presencePanel) presencePanel.classList.add("hidden");
  if (except !== "user") closeUserMenu();
  const friendsPanel = document.getElementById("friendsPanel");
  const notifPanel = document.getElementById("notifPanel");
  if (except !== "friends" && friendsPanel) friendsPanel.classList.add("hidden");
  if (except !== "notif" && notifPanel) notifPanel.classList.add("hidden");
}

function renderPresence() {
  const all = getPresenceEntries();
  if (presenceLabel) {
    presenceLabel.textContent = `Active: ${all.length}`;
  }
  if (presencePanelTitle) {
    presencePanelTitle.textContent = "Active users";
  }
  if (!presenceList) return;

  if (!all.length) {
    presenceList.innerHTML = `<li class="presence-empty">No one here yet</li>`;
    return;
  }

  const q = presenceSearch ? presenceSearch.value.trim().toLowerCase() : "";
  const list = q
    ? all.filter(e => String(e.name || "").toLowerCase().includes(q))
    : all;

  if (!list.length) {
    presenceList.innerHTML = `<li class="presence-empty">No users match that search</li>`;
    return;
  }

  presenceList.innerHTML = list
    .map(e => {
      const badge = e.signedIn ? "signed in" : "guest";
      const self = e.id === SESSION_ID ? " (you)" : "";
      const clickable = e.id !== SESSION_ID ? " presence-item-clickable" : "";
      const uid = e.uid || e.id;
      return `<li class="presence-item${clickable}" data-sid="${escapeHtml(e.id)}" data-uid="${escapeHtml(uid)}" data-name="${escapeHtml(e.name || "User")}" data-signed="${e.signedIn ? "1" : "0"}">
        <span class="presence-item-name">${escapeHtml(e.name || "User")}${self}</span>
        <span class="presence-item-badge">${badge}</span>
      </li>`;
    })
    .join("");
}

function openPresencePanel() {
  closeAllTopPanels("presence");
  if (presenceSearch) presenceSearch.value = "";
  beatPresence();
  fetchPresence();
  if (presencePanel) presencePanel.classList.remove("hidden");
}

function togglePresencePanel() {
  if (!presencePanel) return;
  if (presencePanel.classList.contains("hidden")) openPresencePanel();
  else presencePanel.classList.add("hidden");
}

if (presenceSearch) {
  presenceSearch.addEventListener("input", () => renderPresence());
  presenceSearch.addEventListener("click", e => e.stopPropagation());
}

function initPresence() {
  beatPresence();
  fetchPresence();
  setInterval(beatPresence, PRESENCE_BEAT_MS);
  setInterval(fetchPresence, PRESENCE_POLL_MS);

  window.addEventListener("beforeunload", () => {
    removeSelfPresence();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") beatPresence();
  });

  if (presenceBtn) {
    presenceBtn.addEventListener("click", event => {
      event.stopPropagation();
      togglePresencePanel();
    });
  }
  document.addEventListener("click", event => {
    const widget = document.getElementById("presenceWidget");
    if (widget && !widget.contains(event.target) && presencePanel) {
      presencePanel.classList.add("hidden");
    }
  });
}

function normalize(str) {
  return String(str || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function scoreMatch(query, target) {
  const q = normalize(query);
  const t = normalize(target);
  if (!q || !t) return 0;
  if (t.includes(q)) return 100;
  const qTokens = q.split(" ").filter(Boolean);
  const tTokens = t.split(" ").filter(Boolean);
  if (!qTokens.length) return 0;
  let hits = 0;
  qTokens.forEach(qt => {
    if (tTokens.some(tt => tt.startsWith(qt) || qt.startsWith(tt))) hits += 1;
  });
  return Math.round((hits / qTokens.length) * 80);
}

function promptScore(query, prompt) {
  const scores = [scoreMatch(query, prompt.prompt || "")];
  TIERS.forEach(tier => {
    const answers = (prompt.tiers && prompt.tiers[tier.key]) || [];
    answers.forEach(a => scores.push(scoreMatch(query, a)));
  });
  return Math.max(...scores, 0);
}

function findMatches(query) {
  const threshold = autocorrectOn ? FUZZY_THRESHOLD : 70;
  const scored = prompts
    .map(p => ({ p, score: promptScore(query, p) }))
    .filter(x => x.score >= threshold)
    .sort((a, b) => b.score - a.score);
  return { items: scored.map(x => x.p), best: scored[0] ? scored[0].score : 0 };
}

function setNotice(result) {
  if (!autocorrectBanner) return;
  if (!result || !searchInput || !searchInput.value.trim()) {
    autocorrectBanner.textContent = "";
    return;
  }
  if (!result.items.length) {
    autocorrectBanner.textContent = autocorrectOn
      ? "No close matches — try another keyword."
      : "No exact matches. Turn Autocorrect ON for fuzzy results.";
  } else {
    autocorrectBanner.textContent = "";
  }
}

function updateCounter(count, isSearch) {
  if (!promptCounter) return;
  const label = isSearch ? "Matching Prompts" : "Available Prompts";
  promptCounter.innerHTML = `${label}: <strong>${count}</strong>`;
}

function renderTierGroup(prompt, tier) {
  const answers = (prompt.tiers && prompt.tiers[tier.key]) || [];
  const chips = answers.length
    ? answers
        .map(
          a =>
            `<button type="button" class="answer-chip" title="Click to copy">${escapeHtml(
              a
            )}</button>`
        )
        .join("")
    : `<span class="empty-msg">No answers listed in this tier</span>`;
  return `
    <div class="tier-group" data-tier="${tier.key}">
      <div class="tier-label">${tier.label}</div>
      <div class="answers-list">${chips}</div>
    </div>`;
}

function renderCards(items) {
  if (!resultsDiv) return;
  if (!items.length) {
    resultsDiv.innerHTML = "";
    return;
  }
  const tiers =
    selectedTier === "all" ? TIERS : TIERS.filter(t => t.key === selectedTier);
  resultsDiv.innerHTML = items
    .map(
      prompt => `
      <div class="prompt-card">
        <div class="prompt-title">${escapeHtml(prompt.prompt)}</div>
        ${tiers.map(tier => renderTierGroup(prompt, tier)).join("")}
      </div>`
    )
    .join("");
}

function render() {
  const query = searchInput ? searchInput.value.trim() : "";
  if (!query) {
    setNotice();
    updateCounter(prompts.length, false);
    renderCards(prompts);
    return;
  }
  const result = findMatches(query);
  setNotice(result);
  updateCounter(result.items.length, true);
  renderCards(result.items);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }
}

let toastTimer;
function showToast(message) {
  if (!toastDiv) return;
  toastDiv.textContent = message;
  toastDiv.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastDiv.classList.remove("show"), TOAST_MS);
}

if (resultsDiv) {
  resultsDiv.addEventListener("click", async event => {
    const chip = event.target.closest(".answer-chip");
    if (!chip) return;
    const text = chip.textContent || "";
    if (!text) return;
    const ok = await copyText(text);
    if (ok) {
      chip.classList.add("copied");
      showToast("Copied");
      setTimeout(() => chip.classList.remove("copied"), 600);
    } else {
      showToast("Copy failed");
    }
  });
}

if (searchInput) {
  searchInput.addEventListener("input", render);
}

if (tierBar) {
  tierBar.addEventListener("click", event => {
    const btn = event.target.closest(".tier-btn");
    if (!btn) return;
    selectedTier = btn.dataset.tier || "all";
    tierBar.querySelectorAll(".tier-btn").forEach(b => {
      const on = b === btn;
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    render();
  });
}

if (autocorrectToggle) {
  autocorrectToggle.addEventListener("click", () => {
    autocorrectOn = !autocorrectOn;
    autocorrectToggle.classList.toggle("on", autocorrectOn);
    autocorrectToggle.setAttribute("aria-checked", autocorrectOn ? "true" : "false");
    if (toggleLabel) toggleLabel.textContent = autocorrectOn ? "Autocorrect ON" : "Autocorrect OFF";
    render();
  });
}

function initCookies() {
  if (!cookieBanner) return;
  if (localStorage.getItem(COOKIE_KEY) != null) {
    cookieBanner.classList.add("hidden");
    return;
  }
  cookieBanner.classList.remove("hidden");
  if (cookieAccept) {
    cookieAccept.addEventListener("click", () => {
      localStorage.setItem(COOKIE_KEY, "1");
      cookieBanner.classList.add("hidden");
    });
  }
  if (cookieReject) {
    cookieReject.addEventListener("click", () => {
      localStorage.setItem(COOKIE_KEY, "0");
      cookieBanner.classList.add("hidden");
    });
  }
}

updateClock();
setInterval(updateClock, 1000);
renderAuthUI();
initPresence();
initCookies();

fetch(DATA_URL, { cache: "no-store" })
  .then(response => {
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  })
  .then(data => {
    prompts = Array.isArray(data) ? data : [];
    render();
  })
  .catch(error => {
    console.error("Failed to load prompts:", error);
    showLoadError();
  });

window.renderAuthUI = renderAuthUI;
window.loadUser = loadUser;
window.saveUser = saveUser;
