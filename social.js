"use strict";
(function () {
  const FIREBASE_DB_URL = "https://project-f51d8-default-rtdb.firebaseio.com";
  const FRIENDS_PATH = "friends";
  const REQUESTS_PATH = "friendRequests";
  const CHATS_PATH = "chats";
  const NOTIFS_PATH = "notifications";
  const BLOCKS_PATH = "blocks";
  const PRESENCE_PATH = "presence";
  const CHAT_POLL_MS = 2500;
  const NOTIF_POLL_MS = 4000;
  const TYPING_TTL_MS = 4000;
  function sessionId() {
    let id = sessionStorage.getItem("krillion_sid");
    if (!id) {
      id = "s_" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
      sessionStorage.setItem("krillion_sid", id);
    }
    return id;
  }
  function loadUser() {
    try { return JSON.parse(localStorage.getItem("krillion_user") || "null"); } catch { return null; }
  }
  function isSignedIn() { const u = loadUser(); return Boolean(u && u.email); }
  function myUid() {
    const u = loadUser();
    if (u && u.email) return "u_" + u.email.toLowerCase().replace(/[^a-z0-9]/g, "_").slice(0, 48);
    return sessionId();
  }
  function myName() { const u = loadUser(); return u ? (u.name || u.email || "User") : "Guest"; }
  function fbUrl(path) { return FIREBASE_DB_URL + "/" + path + ".json"; }
  async function fbGet(path) {
    const res = await fetch(fbUrl(path), { cache: "no-store" });
    if (!res.ok) throw new Error("GET " + res.status);
    return res.json();
  }
  async function fbPut(path, data) {
    const res = await fetch(fbUrl(path), { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
    if (!res.ok) throw new Error("PUT " + res.status);
    return res.json();
  }
  async function fbPost(path, data) {
    const res = await fetch(fbUrl(path), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
    if (!res.ok) throw new Error("POST " + res.status);
    return res.json();
  }
  async function fbDelete(path) { await fetch(fbUrl(path), { method: "DELETE", keepalive: true }); }
  function escapeHtml(text) { const el = document.createElement("div"); el.textContent = text == null ? "" : String(text); return el.innerHTML; }
  function showToast(msg) {
    const toast = document.getElementById("toast");
    if (!toast) return;
    toast.textContent = msg; toast.classList.add("show");
    setTimeout(function () { toast.classList.remove("show"); }, 1600);
  }
  function loadJson(key, fallback) { try { return JSON.parse(localStorage.getItem(key) || JSON.stringify(fallback)); } catch { return fallback; } }
  function saveJson(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (_) {} }
  let friendsMap = {}, incomingRequests = {}, notifications = {}, blocksMap = {};
  let mutedSet = loadJson("krillion_muted", {});
  let lastReadMap = loadJson("krillion_chat_read", {});
  let presenceByUid = {}, activeChat = null, chatPollTimer = null;
  let localChatMessages = {}, profileTarget = null;
  let ignoredNotifs = loadJson("krillion_ignored_notifs", {});
  let chatMessageCache = [], typingTimer = null;
  let openChats = {};
  let pendingReply = null;
  let chatSettings = loadJson("krillion_chat_settings", { readReceipts: true, chatFilter: true });
  function saveChatSettings() { saveJson("krillion_chat_settings", chatSettings); }
  const FILTER_WORDS = ["fuck","fucking","fucker","shit","bitch","asshole","bastard","dick","cock","pussy","cunt","whore","slut","nigger","nigga","faggot","fag","retard","retarded","rape","rapist","motherfucker","mf","stfu"];
  function filterChatText(text) {
    if (!chatSettings.chatFilter || !text) return text;
    var out = String(text);
    FILTER_WORDS.forEach(function (w) {
      try {
        var re = new RegExp("\\b" + w.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\$&") + "\\b", "gi");
        out = out.replace(re, function (m) { return "*".repeat(Math.max(3, m.length)); });
      } catch (_) {}
    });
    return out;
  }
  function applyToggleUI(btn, on) {
    if (!btn) return;
    btn.classList.toggle("on", !!on);
    btn.setAttribute("aria-checked", on ? "true" : "false");
  }
  function openSettings() {
    var overlay = document.getElementById("settingsOverlay");
    if (!overlay) return;
    applyToggleUI(document.getElementById("toggleReadReceipts"), chatSettings.readReceipts !== false);
    applyToggleUI(document.getElementById("toggleChatFilter"), chatSettings.chatFilter !== false);
    overlay.classList.remove("hidden");
    overlay.setAttribute("aria-hidden", "false");
  }
  function closeSettings() {
    var overlay = document.getElementById("settingsOverlay");
    if (!overlay) return;
    overlay.classList.add("hidden");
    overlay.setAttribute("aria-hidden", "true");
  }
  window.openKrillionSettings = openSettings;
  const chatTabs = document.getElementById("chatTabs");
  const chatDock = document.getElementById("chatDock");
  const chatDockBtn = document.getElementById("chatDockBtn");
  const chatDockBadge = document.getElementById("chatDockBadge");
  const chatListPanel = document.getElementById("chatListPanel");
  const chatList = document.getElementById("chatList");
  const chatListSearch = document.getElementById("chatListSearch");
  const presenceList = document.getElementById("presenceList");
  const profileCard = document.getElementById("profileCard");
  const profileName = document.getElementById("profileName");
  const profileMeta = document.getElementById("profileMeta");
  const profileFriendBtn = document.getElementById("profileFriendBtn");
  const profileChatBtn = document.getElementById("profileChatBtn");
  const chatWindow = document.getElementById("chatWindow");
  const chatTitle = document.getElementById("chatTitle");
  const chatSubtitle = document.getElementById("chatSubtitle");
  const chatMessages = document.getElementById("chatMessages");
  const chatForm = document.getElementById("chatForm");
  const chatInput = document.getElementById("chatInput");
  const chatCloseBtn = document.getElementById("chatCloseBtn");
  const chatTyping = document.getElementById("chatTyping");
  const chatReplyBar = document.getElementById("chatReplyBar");
  const chatReplyName = document.getElementById("chatReplyName");
  const chatReplyText = document.getElementById("chatReplyText");
  const chatReplyCancel = document.getElementById("chatReplyCancel");
  const notifBtn = document.getElementById("notifBtn");
  const notifPanel = document.getElementById("notifPanel");
  const notifList = document.getElementById("notifList");
  const notifCount = document.getElementById("notifCount");
  const notifWidget = document.getElementById("notifWidget");
  function isFriend(uid) { return Boolean(friendsMap && friendsMap[uid]); }
  function isBlocked(uid) { return Boolean(blocksMap && blocksMap[uid]); }
  function isMuted(uid) { return Boolean(mutedSet && mutedSet[uid]); }
  function chatIdFor(peerUid) { return [myUid(), peerUid].sort().join("__"); }
  console.warn("social.js partial restore - reload full version if features missing");
})();
