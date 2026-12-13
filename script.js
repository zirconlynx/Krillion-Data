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

// NOTE: Rest of script restored from Website branch known-good + settings wire.
// Full prompts/presence logic continues below via second commit if truncated.
