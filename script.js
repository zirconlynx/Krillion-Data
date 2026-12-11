"use strict";

const DATA_URL =
  "https://raw.githubusercontent.com/zirconlynx/Krillion-Data/refs/heads/main/prompts.json";
const FUZZY_THRESHOLD = 45;
const TOAST_MS = 1400;

/* Firebase Realtime Database (global presence) */
const FIREBASE_DB_URL = "https://project-f51d8-default-rtdb.firebaseio.com";
const PRESENCE_PATH = "presence";
const PRESENCE_STALE_MS = 20000;
const PRESENCE_BEAT_MS = 4000;
const PRESENCE_POLL_MS = 5000;

const SESSION_ID = (() => {
  let id = sessionStorage.getItem("krillion_sid");
  if (!id) {
    id = "s_" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    sessionStorage.setItem("krillion_sid", id);
  }
  return id;
})();

const TIERS = [
  { key: "krillion",   label: "One in a Krillion (+100)" },
  { key: "deep cut",   label: "Deep Cut (+85)" },
  { key: "rare",       label: "Rare (+60)" },
  { key: "schooler",   label: "Schooler (+30)" },
  { key: "too clever", label: "Too Clever (+15)" },
  { key: "plankton",   label: "Plankton (+10)" },
];

const PRESENCE_MODES = [
  { id: "active", label: "Active", title: "Active users" },
  { id: "signed", label: "Signed in", title: "Signed-in users" },
  { id: "active_signed", label: "Active signed in", title: "Active signed-in users" },
];

let prompts = [];
let selectedTier = "krillion";
let autocorrectEnabled = true;
let currentUser = null;
let presenceModeIndex = 0;
let presenceCache = {};

const searchInput = document.getElementById("searchInput");
const resultsDiv = document.getElementById("results");
const bannerDiv = document.getElementById("autocorrectBanner");
const counterDiv = document.getElementById("promptCounter");
const toastDiv = document.getElementById("toast");
const tierButtons = document.querySelectorAll(".tier-btn");
const autocorrectToggle = document.getElementById("autocorrectToggle");
const toggleLabel = document.getElementById("toggleLabel");
const authButtons = document.getElementById("authButtons");
const userMenu = document.getElementById("userMenu");
const userMenuBtn = document.getElementById("userMenuBtn");
const userDropdown = document.getElementById("userDropdown");
const userAvatar = document.getElementById("userAvatar");
const userName = document.getElementById("userName");
const dropdownName = document.getElementById("dropdownName");
const dropdownEmail = document.getElementById("dropdownEmail");
const cookieBanner = document.getElementById("cookieBanner");
const cookieAccept = document.getElementById("cookieAccept");
const cookieReject = document.getElementById("cookieReject");
const liveClock = document.getElementById("liveClock");
const presenceBtn = document.getElementById("presenceBtn");
const presenceLabel = document.getElementById("presenceLabel");
const presencePanel = document.getElementById("presencePanel");
const presencePanelTitle = document.getElementById("presencePanelTitle");
const presenceList = document.getElementById("presenceList");
const presenceWidget = document.getElementById("presenceWidget");

function setCookie(name, value, days = 30) {
  const expires = new Date(Date.now() + days * 864e5).toUTCString();
  document.cookie = `${name}=${encodeURIComponent(value)}; expires=${expires}; path=/; SameSite=Lax`;
}
function getCookie(name) {
  const match = document.cookie.match(new RegExp("(^| )" + name + "=([^;]+)"));
  return match ? decodeURIComponent(match[2]) : null;
}
function deleteCookie(name) {
  document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/; SameSite=Lax`;
}
function cookiesAllowed() {
  return getCookie("krillion_cookies") === "accepted";
}

function saveUser(user) {
  currentUser = user;
  const payload = JSON.stringify(user);
  localStorage.setItem("krillion_user", payload);
  if (cookiesAllowed()) setCookie("krillion_user", payload, 30);
  updateAuthUI();
  beatPresence();
}

function clearUser() {
  currentUser = null;
  localStorage.removeItem("krillion_user");
  localStorage.removeItem("krillion_remember");
  deleteCookie("krillion_user");
  closeUserMenu();
  updateAuthUI();
  beatPresence();
}

function loadUser() {
  let raw = localStorage.getItem("krillion_user");
  if (!raw && cookiesAllowed()) raw = getCookie("krillion_user");
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function updateAuthUI() {
  if (currentUser) {
    if (authButtons) authButtons.classList.add("hidden");
    if (userMenu) userMenu.classList.remove("hidden");
    const name = currentUser.name || "User";
    const email = currentUser.email || "";
    const picture = currentUser.picture || "";
    if (userAvatar) {
      userAvatar.src = picture;
      userAvatar.alt = name;
      userAvatar.style.display = picture ? "block" : "none";
    }
    if (userName) userName.textContent = name;
    if (dropdownName) dropdownName.textContent = name;
    if (dropdownEmail) dropdownEmail.textContent = email;
  } else {
    if (userMenu) userMenu.classList.add("hidden");
    if (authButtons) authButtons.classList.remove("hidden");
    closeUserMenu();
  }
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
function signOut() {
  clearUser();
  showToast("Signed out.");
}

function showCookieBannerIfNeeded() {
  if (!getCookie("krillion_cookies")) cookieBanner.classList.remove("hidden");
}
function acceptCookies() {
  setCookie("krillion_cookies", "accepted", 365);
  cookieBanner.classList.add("hidden");
  if (currentUser) saveUser(currentUser);
  showToast("Cookies allowed. Preferences will be remembered.");
}
function rejectCookies() {
  setCookie("krillion_cookies", "rejected", 365);
  cookieBanner.classList.add("hidden");
  localStorage.removeItem("krillion_user");
  localStorage.removeItem("krillion_remember");
  deleteCookie("krillion_user");
  currentUser = null;
  updateAuthUI();
  showToast("Cookies rejected. Sign-in will only last this session.");
}

function updateClock() {
  if (!liveClock) return;
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  const ss = String(now.getSeconds()).padStart(2, "0");
  liveClock.textContent = `${hh}:${mm}:${ss}`;
}

/* ---------- Firebase presence (global) ---------- */
function presenceEntryUrl(id) {
  return `${FIREBASE_DB_URL}/${PRESENCE_PATH}/${encodeURIComponent(id)}.json`;
}
function presenceRootUrl() {
  return `${FIREBASE_DB_URL}/${PRESENCE_PATH}.json`;
}

function buildSelfEntry() {
  const name = currentUser
    ? (currentUser.name || currentUser.email || "User")
    : "Guest";
  return {
    id: SESSION_ID,
    name: String(name),
    signedIn: Boolean(currentUser),
    email: currentUser ? (currentUser.email || "") : "",
    ts: Date.now(),
  };
}

async function beatPresence() {
  const entry = buildSelfEntry();
  presenceCache[SESSION_ID] = entry;
  renderPresence();
  try {
    await fetch(presenceEntryUrl(SESSION_ID), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(entry),
    });
  } catch (err) {
    console.warn("Presence beat failed:", err);
  }
}

async function removeSelfPresence() {
  delete presenceCache[SESSION_ID];
  try {
    // keepalive so the request can finish during page unload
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
    if (entry && typeof entry.ts === "number" && now - entry.ts < PRESENCE_STALE_MS) {
      next[id] = entry;
    }
  }
  return next;
}

async function fetchPresence() {
  try {
    const res = await fetch(presenceRootUrl(), { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    presenceCache = prunePresenceMap(data || {});
    // always keep self visible even if write lagged
    presenceCache[SESSION_ID] = buildSelfEntry();
    renderPresence();
  } catch (err) {
    console.warn("Presence fetch failed:", err);
    // fall back to at least showing self
    presenceCache[SESSION_ID] = buildSelfEntry();
    renderPresence();
  }
}

function getPresenceEntries() {
  return Object.values(prunePresenceMap(presenceCache));
}

function filteredPresence() {
  const mode = PRESENCE_MODES[presenceModeIndex].id;
  const all = getPresenceEntries();
  if (mode === "signed" || mode === "active_signed") {
    return all.filter(e => e.signedIn);
  }
  return all;
}

function renderPresence() {
  const mode = PRESENCE_MODES[presenceModeIndex];
  const list = filteredPresence();
  if (presenceLabel) {
    presenceLabel.textContent = `${mode.label}: ${list.length}`;
  }
  if (presencePanelTitle) {
    presencePanelTitle.textContent = mode.title;
  }
  if (!presenceList) return;

  if (!list.length) {
    presenceList.innerHTML = `<li class="presence-empty">No one here yet</li>`;
    return;
  }

  presenceList.innerHTML = list
    .map(e => {
      const badge = e.signedIn ? "signed in" : "guest";
      const self = e.id === SESSION_ID ? " (you)" : "";
      return `<li class="presence-item">
        <span class="presence-item-name">${escapeHtml(e.name || "User")}${self}</span>
        <span class="presence-item-badge">${badge}</span>
      </li>`;
    })
    .join("");
}

function openPresencePanel() {
  beatPresence();
  fetchPresence();
  if (presencePanel) presencePanel.classList.remove("hidden");
}

function cyclePresenceMode() {
  presenceModeIndex = (presenceModeIndex + 1) % PRESENCE_MODES.length;
  renderPresence();
  if (presencePanel) presencePanel.classList.remove("hidden");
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
    if (document.visibilityState === "visible") {
      beatPresence();
      fetchPresence();
    }
  });

  if (presenceBtn) {
    presenceBtn.addEventListener("click", event => {
      event.stopPropagation();
      const isOpen = presencePanel && !presencePanel.classList.contains("hidden");
      if (isOpen) cyclePresenceMode();
      else openPresencePanel();
    });
  }

  document.addEventListener("click", event => {
    if (presenceWidget && !presenceWidget.contains(event.target)) {
      if (presencePanel) presencePanel.classList.add("hidden");
    }
  });
}

function escapeHtml(text) {
  const el = document.createElement("div");
  el.textContent = text;
  return el.innerHTML;
}

function editDistance(a, b) {
  const rows = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 0; j <= b.length; j++) rows[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      rows[i][j] = Math.min(
        rows[i - 1][j] + 1,
        rows[i][j - 1] + 1,
        rows[i - 1][j - 1] + cost
      );
    }
  }
  return rows[a.length][b.length];
}

function similarityScore(promptText, query) {
  const prompt = promptText.toLowerCase();
  const queryWords = query.split(/\s+/).filter(Boolean);
  const promptWords = prompt.replace(/[^a-z0-9\s]/g, "").split(/\s+/);
  let wordTotal = 0;
  for (const qWord of queryWords) {
    let best = 0;
    for (const pWord of promptWords) {
      if (qWord.length >= 2 && pWord.startsWith(qWord)) {
        best = Math.max(best, 0.92);
        continue;
      }
      const maxLen = Math.max(qWord.length, pWord.length);
      best = Math.max(best, 1 - editDistance(qWord, pWord) / maxLen);
    }
    wordTotal += best;
  }
  const wordScore = wordTotal / queryWords.length;
  const fullScore = 1 - editDistance(query, prompt) / Math.max(query.length, prompt.length);
  return Math.max(wordScore, fullScore) * 100;
}

function findMatches(query) {
  const exact = prompts.filter(p => p.prompt.toLowerCase().includes(query));
  if (exact.length) return { items: exact };
  if (!autocorrectEnabled) {
    return {
      items: [],
      notice: "No exact matches. Turn on Autocorrect to see close suggestions.",
      muted: true,
    };
  }
  const scored = prompts
    .map(item => ({ item, score: similarityScore(item.prompt, query) }))
    .sort((a, b) => b.score - a.score);
  if (!scored.length) return { items: [] };
  const close = scored.filter(s => s.score >= FUZZY_THRESHOLD);
  if (close.length) {
    return {
      items: close.map(s => s.item),
      notice: "Autocorrected to closest match:",
      suggestion: close[0].item.prompt,
    };
  }
  return {
    items: [scored[0].item],
    notice: "No exact match — showing closest prompt:",
    suggestion: scored[0].item.prompt,
  };
}

function updateCounter(shown, filtered) {
  const total = prompts.length;
  counterDiv.innerHTML = filtered
    ? `Showing: <strong>${shown}</strong> / <strong>${total}</strong> Prompts`
    : `Available Prompts: <strong>${total}</strong>`;
}

function setNotice({ notice, suggestion, muted } = {}) {
  bannerDiv.replaceChildren();
  if (!notice) return;
  const text = document.createElement("span");
  text.textContent = notice;
  if (muted) text.className = "muted";
  bannerDiv.append(text);
  if (suggestion) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "suggestion-btn";
    button.textContent = suggestion;
    button.addEventListener("click", () => {
      searchInput.value = suggestion;
      render();
    });
    bannerDiv.append(" ", button);
  }
}

function renderTierGroup(prompt, tier) {
  const answers = prompt.tiers[tier.key] || [];
  const chips = answers.length
    ? answers
        .map(a => `<button type="button" class="answer-chip" title="Click to copy">${escapeHtml(a)}</button>`)
        .join("")
    : `<span class="empty-msg">No answers listed in this tier</span>`;
  return `
    <div class="tier-group" data-tier="${tier.key}">
      <div class="tier-label">${tier.label}</div>
      <div class="answers-list">${chips}</div>
    </div>`;
}

function renderCards(items) {
  if (!items.length) {
    resultsDiv.innerHTML = "";
    return;
  }
  const tiers = selectedTier === "all"
    ? TIERS
    : TIERS.filter(t => t.key === selectedTier);
  resultsDiv.innerHTML = items
    .map(prompt => `
      <div class="prompt-card">
        <div class="prompt-title">${escapeHtml(prompt.prompt)}</div>
        ${tiers.map(tier => renderTierGroup(prompt, tier)).join("")}
      </div>`)
    .join("");
}

function render() {
  const query = searchInput.value.trim().toLowerCase();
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
  toastDiv.textContent = message;
  toastDiv.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastDiv.classList.remove("show"), TOAST_MS);
}

resultsDiv.addEventListener("click", async event => {
  const chip = event.target.closest(".answer-chip");
  if (!chip) return;
  const text = chip.textContent;
  const ok = await copyText(text);
  showToast(ok ? `Copied: ${text}` : "Couldn't copy. Select the text and copy it manually.");
  if (ok) {
    chip.classList.add("copied");
    setTimeout(() => chip.classList.remove("copied"), TOAST_MS);
  }
});

function setAutocorrect(enabled) {
  autocorrectEnabled = enabled;
  autocorrectToggle.classList.toggle("on", enabled);
  autocorrectToggle.setAttribute("aria-checked", String(enabled));
  toggleLabel.textContent = enabled ? "Autocorrect ON" : "Autocorrect OFF";
  toggleLabel.classList.toggle("off", !enabled);
  render();
}

autocorrectToggle.addEventListener("click", () => setAutocorrect(!autocorrectEnabled));
autocorrectToggle.addEventListener("keydown", event => {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    setAutocorrect(!autocorrectEnabled);
  }
});

tierButtons.forEach(button => {
  button.addEventListener("click", () => {
    tierButtons.forEach(b => {
      b.classList.remove("active");
      b.setAttribute("aria-pressed", "false");
    });
    button.classList.add("active");
    button.setAttribute("aria-pressed", "true");
    selectedTier = button.dataset.tier;
    render();
  });
});

searchInput.addEventListener("input", render);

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
    closeUserMenu();
    if (action === "signout") signOut();
    else if (action === "settings") showToast("Settings coming soon.");
    else if (action === "help") showToast("Help coming soon.");
  });
}

document.addEventListener("click", event => {
  if (userMenu && !userMenu.contains(event.target)) closeUserMenu();
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape") {
    closeUserMenu();
    if (presencePanel) presencePanel.classList.add("hidden");
  }
});

cookieAccept.addEventListener("click", acceptCookies);
cookieReject.addEventListener("click", rejectCookies);

function showLoadError() {
  resultsDiv.innerHTML = `
    <div class="prompt-card">
      <div class="prompt-title">Error loading prompts</div>
      <p class="empty-msg">
        Could not load prompts.json from GitHub. Check your connection and that
        the Krillion-Data repository is public, then reload the page.
      </p>
    </div>`;
}

currentUser = loadUser();
updateAuthUI();
showCookieBannerIfNeeded();
updateClock();
setInterval(updateClock, 1000);
initPresence();

resultsDiv.innerHTML = `<p class="empty-msg">Loading prompts…</p>`;
fetch(DATA_URL)
  .then(response => {
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  })
  .then(data => {
    prompts = data;
    render();
  })
  .catch(error => {
    console.error("Failed to load prompts:", error);
    showLoadError();
  });
