"use strict";

// ---------------------------------------------------------------
// Config
// ---------------------------------------------------------------
const DATA_URL =
  "https://raw.githubusercontent.com/zirconlynx/Krillion-Data/refs/heads/main/prompts.json";
const FUZZY_THRESHOLD = 45; // minimum similarity (0-100) to count as a close match
const TOAST_MS = 1400;

// ★ Replace this with your real Google OAuth 2.0 Web Client ID
// Create one at https://console.cloud.google.com/apis/credentials
// Authorized JavaScript origins must include the origin you host this page on
// (e.g. http://localhost:5500 or https://yourdomain.com)
const GOOGLE_CLIENT_ID = "774598232960-1096n72epds4817t1urq0k101obfrccr.apps.googleusercontent.com";

const TIERS = [
  { key: "krillion",   label: "One in a Krillion (+100)" },
  { key: "deep cut",   label: "Deep Cut (+85)" },
  { key: "rare",       label: "Rare (+60)" },
  { key: "schooler",   label: "Schooler (+30)" },
  { key: "too clever", label: "Too Clever (+15)" },
  { key: "plankton",   label: "Plankton (+10)" },
];

// ---------------------------------------------------------------
// State + elements
// ---------------------------------------------------------------
let prompts = [];
let selectedTier = "krillion";
let autocorrectEnabled = true;
let currentUser = null; // { name, email, picture, sub }

const searchInput = document.getElementById("searchInput");
const resultsDiv = document.getElementById("results");
const bannerDiv = document.getElementById("autocorrectBanner");
const counterDiv = document.getElementById("promptCounter");
const toastDiv = document.getElementById("toast");
const tierButtons = document.querySelectorAll(".tier-btn");
const autocorrectToggle = document.getElementById("autocorrectToggle");
const toggleLabel = document.getElementById("toggleLabel");

const googleBtnContainer = document.getElementById("googleBtnContainer");
const userChip = document.getElementById("userChip");
const userAvatar = document.getElementById("userAvatar");
const userName = document.getElementById("userName");
const signOutBtn = document.getElementById("signOutBtn");
const cookieBanner = document.getElementById("cookieBanner");
const cookieAccept = document.getElementById("cookieAccept");
const cookieReject = document.getElementById("cookieReject");

// ---------------------------------------------------------------
// Cookie + localStorage helpers
// ---------------------------------------------------------------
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
  if (cookiesAllowed()) {
    setCookie("krillion_user", payload, 30);
  }
  updateAuthUI();
}

function clearUser() {
  currentUser = null;
  localStorage.removeItem("krillion_user");
  deleteCookie("krillion_user");
  updateAuthUI();
}

function loadUser() {
  // Prefer localStorage, fall back to cookie
  let raw = localStorage.getItem("krillion_user");
  if (!raw && cookiesAllowed()) {
    raw = getCookie("krillion_user");
  }
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------
// Google Sign-In
// ---------------------------------------------------------------
function decodeJwt(token) {
  try {
    const base64Url = token.split(".")[1];
    const base64 = base64Url.replace(/-/g, "+").replace(/_/g, "/");
    const jsonPayload = decodeURIComponent(
      atob(base64)
        .split("")
        .map(c => "%" + ("00" + c.charCodeAt(0).toString(16)).slice(-2))
        .join("")
    );
    return JSON.parse(jsonPayload);
  } catch (e) {
    console.error("Failed to decode JWT", e);
    return null;
  }
}

function handleCredentialResponse(response) {
  const payload = decodeJwt(response.credential);
  if (!payload) {
    showToast("Sign-in failed. Could not read identity.");
    return;
  }

  const user = {
    name: payload.name || payload.given_name || "User",
    email: payload.email || "",
    picture: payload.picture || "",
    sub: payload.sub,
  };

  // Require cookie consent before persisting
  if (!cookiesAllowed()) {
    // Still sign in for this session, but warn
    currentUser = user;
    updateAuthUI();
    showToast("Signed in for this session. Allow cookies to stay signed in.");
    return;
  }

  saveUser(user);
  showToast(`Welcome, ${user.name}!`);
}

function updateAuthUI() {
  if (currentUser) {
    googleBtnContainer.classList.add("hidden");
    userChip.classList.remove("hidden");
    userAvatar.src = currentUser.picture || "";
    userAvatar.alt = currentUser.name;
    userName.textContent = currentUser.name;
    userName.title = currentUser.email;
  } else {
    userChip.classList.add("hidden");
    googleBtnContainer.classList.remove("hidden");
  }
}

function initGoogleSignIn() {
  if (!window.google || !google.accounts || !google.accounts.id) {
    // Library not ready yet — retry shortly
    setTimeout(initGoogleSignIn, 200);
    return;
  }

  // Skip if placeholder client id is still present
  if (GOOGLE_CLIENT_ID.includes("YOUR_GOOGLE_CLIENT_ID")) {
    googleBtnContainer.innerHTML = `
      <button type="button" class="sign-in-placeholder" title="Replace GOOGLE_CLIENT_ID in script.js">
        Sign in with Google
      </button>
      <p class="client-id-hint">Set your Client ID in script.js</p>
    `;
    googleBtnContainer.querySelector(".sign-in-placeholder").addEventListener("click", () => {
      showToast("Add your Google Client ID in script.js first.");
    });
    return;
  }

  google.accounts.id.initialize({
    client_id: GOOGLE_CLIENT_ID,
    callback: handleCredentialResponse,
    auto_select: false,
    cancel_on_tap_outside: true,
  });

  google.accounts.id.renderButton(googleBtnContainer, {
    theme: "filled_black",
    size: "medium",
    text: "signin_with",
    shape: "pill",
    logo_alignment: "left",
  });
}

function signOut() {
  clearUser();
  if (window.google && google.accounts && google.accounts.id) {
    google.accounts.id.disableAutoSelect();
  }
  showToast("Signed out.");
}

// ---------------------------------------------------------------
// Cookie consent
// ---------------------------------------------------------------
function showCookieBannerIfNeeded() {
  const decision = getCookie("krillion_cookies");
  if (!decision) {
    cookieBanner.classList.remove("hidden");
  }
}

function acceptCookies() {
  setCookie("krillion_cookies", "accepted", 365);
  cookieBanner.classList.add("hidden");
  // If user is already signed in this session, persist them
  if (currentUser) {
    saveUser(currentUser);
  }
  showToast("Cookies allowed. Preferences will be remembered.");
}

function rejectCookies() {
  setCookie("krillion_cookies", "rejected", 365);
  cookieBanner.classList.add("hidden");
  // Clear any stored user data
  localStorage.removeItem("krillion_user");
  deleteCookie("krillion_user");
  showToast("Cookies rejected. Sign-in will only last this session.");
}

// ---------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------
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

// Returns a 0-100 similarity between a search query and a prompt.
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

// ---------------------------------------------------------------
// Searching
// ---------------------------------------------------------------
// Returns { items, notice?, suggestion? }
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

// ---------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------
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

// ---------------------------------------------------------------
// Copy to clipboard
// ---------------------------------------------------------------
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Fallback for browsers or contexts where the Clipboard API is blocked.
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

// ---------------------------------------------------------------
// Controls
// ---------------------------------------------------------------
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

signOutBtn.addEventListener("click", signOut);
cookieAccept.addEventListener("click", acceptCookies);
cookieReject.addEventListener("click", rejectCookies);

// ---------------------------------------------------------------
// Boot
// ---------------------------------------------------------------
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

// Restore session
currentUser = loadUser();
updateAuthUI();
showCookieBannerIfNeeded();

// Initialize Google button once library is ready
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initGoogleSignIn);
} else {
  initGoogleSignIn();
}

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
