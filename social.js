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
    setTimeout(() => toast.classList.remove("show"), 1600);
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
  const chatTabs = document.getElementById("chatTabs");
  const chatMinBtn = document.getElementById("chatMinBtn");
  const chatDock = document.getElementById("chatDock");
  const chatDockBtn = document.getElementById("chatDockBtn");
  const chatDockBadge = document.getElementById("chatDockBadge");
  const chatListPanel = document.getElementById("chatListPanel");
  const chatList = document.getElementById("chatList");
  const chatListSearch = document.getElementById("chatListSearch");
  const chatListClose = document.getElementById("chatListClose");

  const friendsBtn = document.getElementById("friendsBtn");
  const friendsPanel = document.getElementById("friendsPanel");
  const friendsList = document.getElementById("friendsList");
  const friendsCount = document.getElementById("friendsCount");
  const friendsWidget = document.getElementById("friendsWidget");
  const friendsSearch = document.getElementById("friendsSearch");
  const presenceList = document.getElementById("presenceList");
  const presencePanel = document.getElementById("presencePanel");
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
  const chatSearch = document.getElementById("chatSearch");
  const chatTyping = document.getElementById("chatTyping");
  const chatMuteBtn = document.getElementById("chatMuteBtn");
  const chatBlockBtn = document.getElementById("chatBlockBtn");
  const notifBtn = document.getElementById("notifBtn");
  const notifPanel = document.getElementById("notifPanel");
  const notifList = document.getElementById("notifList");
  const notifCount = document.getElementById("notifCount");
  const notifWidget = document.getElementById("notifWidget");

  function isFriend(uid) { return Boolean(friendsMap && friendsMap[uid]); }
  function isBlocked(uid) { return Boolean(blocksMap && blocksMap[uid]); }
  function isMuted(uid) { return Boolean(mutedSet && mutedSet[uid]); }
  function chatIdFor(peerUid) { return [myUid(), peerUid].sort().join("__"); }

  function formatLastSeen(ts) {
    if (!ts) return "offline";
    const diff = Date.now() - ts;
    if (diff < 45000) return "online";
    if (diff < 60000) return "active just now";
    if (diff < 3600000) return "active " + Math.floor(diff / 60000) + "m ago";
    if (diff < 86400000) return "active " + Math.floor(diff / 3600000) + "h ago";
    return "active " + Math.floor(diff / 86400000) + "d ago";
  }
  function presenceInfo(uid) {
    const p = presenceByUid[uid];
    if (!p) return { online: false, label: "offline", ts: 0 };
    const online = Date.now() - (p.ts || 0) < 45000;
    return { online: online, label: formatLastSeen(p.ts), ts: p.ts || 0 };
  }

  async function loadPresenceIndex() {
    try {
      const data = await fbGet(PRESENCE_PATH);
      const map = {};
      if (data && typeof data === "object") {
        Object.keys(data).forEach(function (sid) {
          const e = data[sid]; if (!e) return;
          const uid = e.uid || sid;
          if (!map[uid] || (e.ts || 0) > (map[uid].ts || 0)) map[uid] = e;
        });
      }
      presenceByUid = map;
    } catch (_) { presenceByUid = {}; }
  }

  async function loadBlocks() {
    if (!isSignedIn()) { blocksMap = loadJson("krillion_blocks", {}); return; }
    try {
      const data = await fbGet(BLOCKS_PATH + "/" + myUid());
      blocksMap = data && typeof data === "object" ? data : {};
    } catch (_) { blocksMap = {}; }
  }

  async function loadFriends() {
    if (!isSignedIn()) {
      try { friendsMap = JSON.parse(sessionStorage.getItem("krillion_guest_friends") || "{}"); } catch { friendsMap = {}; }
      renderFriends(); return;
    }
    try {
      const data = await fbGet(FRIENDS_PATH + "/" + myUid());
      friendsMap = data && typeof data === "object" ? data : {};
    } catch (e) { friendsMap = {}; }
    renderFriends();
  }

  async function loadIncomingRequests() {
    if (!isSignedIn()) { incomingRequests = {}; return; }
    try {
      const data = await fbGet(REQUESTS_PATH + "/" + myUid());
      incomingRequests = data && typeof data === "object" ? data : {};
      Object.keys(incomingRequests).forEach(function (uid) { if (isBlocked(uid)) delete incomingRequests[uid]; });
    } catch (e) { incomingRequests = {}; }
  }

  async function loadNotifications() {
    if (!isSignedIn()) { notifications = {}; renderNotifications(); updateUnreadBadges(); return; }
    try {
      const data = await fbGet(NOTIFS_PATH + "/" + myUid());
      notifications = data && typeof data === "object" ? data : {};
      Object.keys(notifications).forEach(function (id) {
        const n = notifications[id];
        if (n && isBlocked(n.fromUid)) notifications[id].read = true;
        if (n && isMuted(n.fromUid) && n.type === "message") notifications[id].read = true;
      });
    } catch (e) { notifications = {}; }
    renderNotifications(); updateUnreadBadges();
  }

  function unreadMessageCount() {
    let n = 0;
    Object.keys(notifications || {}).forEach(function (id) {
      const item = notifications[id];
      if (!item || item.read || ignoredNotifs[id]) return;
      if (item.type === "message" && !isMuted(item.fromUid) && !isBlocked(item.fromUid)) n += 1;
    });
    return n;
  }

  function updateUnreadBadges() {
    const msgUnread = unreadMessageCount();
    const reqN = Object.keys(incomingRequests || {}).length;
    const badgeN = msgUnread + reqN;
    if (chatDockBadge) {
      if (badgeN > 0) {
        chatDockBadge.textContent = String(badgeN);
        chatDockBadge.classList.remove("hidden");
      } else {
        chatDockBadge.classList.add("hidden");
      }
    }
    if (!friendsCount) return;
    const friendN = Object.keys(friendsMap || {}).length;
    if (msgUnread > 0) {
      friendsCount.textContent = String(msgUnread);
      friendsCount.classList.remove("hidden");
      friendsCount.classList.add("unread");
    } else if (friendN > 0) {
      friendsCount.textContent = String(friendN);
      friendsCount.classList.remove("hidden");
      friendsCount.classList.remove("unread");
    } else {
      friendsCount.classList.add("hidden");
      friendsCount.classList.remove("unread");
    }
  }

  function renderFriends() {
    const all = Object.values(friendsMap || {}).filter(function (f) { return f && f.uid && !isBlocked(f.uid); });
    updateUnreadBadges();
    if (!friendsList) return;
    if (!all.length) {
      friendsList.innerHTML = '<li class="friends-empty">No friends yet — send a request from Active users</li>';
      return;
    }
    const q = friendsSearch ? friendsSearch.value.trim().toLowerCase() : "";
    const entries = q ? all.filter(function (f) { return String(f.name || "").toLowerCase().indexOf(q) !== -1; }) : all;
    if (!entries.length) {
      friendsList.innerHTML = '<li class="friends-empty">No friends match that search</li>';
      return;
    }
    friendsList.innerHTML = entries.map(function (f) {
      const info = presenceInfo(f.uid);
      const muted = isMuted(f.uid);
      return '<li class="friends-item" data-uid="' + escapeHtml(f.uid) + '" data-name="' + escapeHtml(f.name || "User") + '" data-signed="' + (f.signedIn ? "1" : "0") + '">' +
        '<div class="friends-item-main"><span class="presence-dot-sm ' + (info.online ? "online" : "offline") + '" title="' + escapeHtml(info.label) + '"></span>' +
        '<div class="friends-item-text"><span class="friends-item-name">' + escapeHtml(f.name || "User") + (muted ? ' <span class="muted-tag">muted</span>' : "") + "</span>" +
        '<span class="friends-item-seen">' + escapeHtml(info.label) + "</span></div></div>" +
        '<div class="friends-item-actions">' +
        '<button type="button" class="friends-chat-btn" data-action="chat">Chat</button>' +
        '<button type="button" class="friends-unfriend-btn" data-action="unfriend">Unfriend</button></div></li>';
    }).join("");
  }

  function notifEntries() {
    const list = [];
    Object.keys(incomingRequests || {}).forEach(function (fromUid) {
      if (isBlocked(fromUid)) return;
      const r = incomingRequests[fromUid]; if (!r) return;
      list.push({ id: "req_" + fromUid, type: "friend_request", fromUid: fromUid, name: r.name || "User", ts: r.ts || 0, text: (r.name || "Someone") + " sent you a friend request" });
    });
    Object.keys(notifications || {}).forEach(function (id) {
      const n = notifications[id];
      if (!n || n.read || ignoredNotifs[id]) return;
      if (isBlocked(n.fromUid) || (n.type === "message" && isMuted(n.fromUid))) return;
      list.push({ id: id, type: n.type || "message", fromUid: n.fromUid, name: n.name || "User", ts: n.ts || 0, text: n.text || "New message" });
    });
    list.sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
    return list;
  }

  function renderNotifications() {
    const list = notifEntries();
    if (notifCount) {
      if (list.length) { notifCount.textContent = String(list.length); notifCount.classList.remove("hidden"); }
      else notifCount.classList.add("hidden");
    }
    if (!notifList) return;
    if (!list.length) { notifList.innerHTML = '<li class="notif-empty">No new notifications</li>'; return; }
    notifList.innerHTML = list.map(function (n) {
      if (n.type === "friend_request") {
        return '<li class="notif-item" data-id="' + escapeHtml(n.id) + '" data-type="friend_request" data-from="' + escapeHtml(n.fromUid) + '" data-name="' + escapeHtml(n.name) + '"><div class="notif-item-text">' + escapeHtml(n.text) + '</div><div class="notif-item-actions"><button type="button" class="notif-action primary" data-action="accept">Accept</button><button type="button" class="notif-action" data-action="decline">Decline</button></div></li>';
      }
      return '<li class="notif-item" data-id="' + escapeHtml(n.id) + '" data-type="message" data-from="' + escapeHtml(n.fromUid || "") + '" data-name="' + escapeHtml(n.name || "User") + '"><div class="notif-item-text">' + escapeHtml(n.text) + '</div><div class="notif-item-actions"><button type="button" class="notif-action primary" data-action="open">Open chat</button><button type="button" class="notif-action" data-action="ignore">Ignore</button></div></li>';
    }).join("");
  }

  async function sendFriendRequest(peer) {
    if (!peer || !peer.uid || peer.uid === myUid()) return;
    if (!isSignedIn()) { showToast("Sign in to send friend requests."); return; }
    if (isBlocked(peer.uid)) { showToast("You blocked this user."); return; }
    if (!peer.signedIn) { showToast("You can only send requests to signed-in users."); return; }
    if (isFriend(peer.uid)) { showToast("Already friends."); return; }
    try {
      const theirs = await fbGet(REQUESTS_PATH + "/" + myUid() + "/" + peer.uid);
      if (theirs) { await acceptFriendRequest(peer.uid, peer.name || theirs.name || "User"); return; }
      await fbPut(REQUESTS_PATH + "/" + peer.uid + "/" + myUid(), { fromUid: myUid(), name: myName(), ts: Date.now() });
      showToast("Friend request sent to " + (peer.name || "user") + ".");
      updateProfileFriendBtn("pending");
    } catch (e) { showToast("Could not send request. Check Firebase rules."); }
  }

  async function acceptFriendRequest(fromUid, name) {
    if (!isSignedIn() || isBlocked(fromUid)) return;
    const entryMine = { uid: fromUid, name: name || "User", signedIn: true, since: Date.now() };
    const entryTheirs = { uid: myUid(), name: myName(), signedIn: true, since: Date.now() };
    try {
      await fbPut(FRIENDS_PATH + "/" + myUid() + "/" + fromUid, entryMine);
      await fbPut(FRIENDS_PATH + "/" + fromUid + "/" + myUid(), entryTheirs);
      await fbDelete(REQUESTS_PATH + "/" + myUid() + "/" + fromUid);
      try { await fbDelete(REQUESTS_PATH + "/" + fromUid + "/" + myUid()); } catch (_) {}
      friendsMap[fromUid] = entryMine; delete incomingRequests[fromUid];
      renderFriends(); renderNotifications();
      showToast("You are now friends with " + (name || "user") + ".");
      updateProfileFriendBtn();
    } catch (e) { showToast("Could not accept request."); }
  }

  async function declineFriendRequest(fromUid) {
    try { await fbDelete(REQUESTS_PATH + "/" + myUid() + "/" + fromUid); delete incomingRequests[fromUid]; renderNotifications(); showToast("Request declined."); }
    catch (e) { showToast("Could not decline request."); }
  }

  async function unfriend(uid, name) {
    if (!uid) return;
    if (!isSignedIn()) {
      delete friendsMap[uid];
      try { sessionStorage.setItem("krillion_guest_friends", JSON.stringify(friendsMap)); } catch (_) {}
      renderFriends(); showToast("Removed " + (name || "user") + "."); return;
    }
    try {
      await fbDelete(FRIENDS_PATH + "/" + myUid() + "/" + uid);
      await fbDelete(FRIENDS_PATH + "/" + uid + "/" + myUid());
      delete friendsMap[uid]; renderFriends(); showToast("Unfriended " + (name || "user") + "."); updateProfileFriendBtn();
    } catch (e) { showToast("Could not unfriend."); }
  }

  function toggleMute(uid) {
    if (!uid) return;
    if (mutedSet[uid]) { delete mutedSet[uid]; showToast("Unmuted"); }
    else { mutedSet[uid] = true; showToast("Muted"); }
    saveJson("krillion_muted", mutedSet);
    updateMuteBtn(); renderFriends(); renderNotifications(); updateUnreadBadges();
  }

  async function blockUser(uid, name) {
    if (!uid || uid === myUid()) return;
    blocksMap[uid] = { name: name || "User", ts: Date.now() };
    if (isSignedIn()) { try { await fbPut(BLOCKS_PATH + "/" + myUid() + "/" + uid, blocksMap[uid]); } catch (e) {} }
    else saveJson("krillion_blocks", blocksMap);
    if (isFriend(uid)) await unfriend(uid, name);
    try { await fbDelete(REQUESTS_PATH + "/" + myUid() + "/" + uid); } catch (_) {}
    delete incomingRequests[uid];
    if (activeChat && activeChat.peer && activeChat.peer.uid === uid) closeChat();
    renderFriends(); renderNotifications(); showToast("Blocked " + (name || "user"));
  }

  async function pushMessageNotification(toUid, preview) {
    if (!toUid || !isSignedIn()) return;
    const id = "msg_" + myUid() + "_" + Date.now();
    try {
      await fbPut(NOTIFS_PATH + "/" + toUid + "/" + id, { type: "message", fromUid: myUid(), name: myName(), text: myName() + ": " + (preview || "sent you a message"), ts: Date.now(), read: false });
    } catch (e) {}
  }

  async function markNotifRead(id) {
    if (!isSignedIn() || !id) return;
    try { await fbPut(NOTIFS_PATH + "/" + myUid() + "/" + id + "/read", true); } catch (_) {}
    if (notifications[id]) notifications[id].read = true;
  }

  function ignoreNotif(id) {
    ignoredNotifs[id] = true; saveJson("krillion_ignored_notifs", ignoredNotifs);
    markNotifRead(id); renderNotifications(); updateUnreadBadges();
  }

  async function checkOutgoingPending(peerUid) {
    if (!isSignedIn() || !peerUid) return false;
    try { return Boolean(await fbGet(REQUESTS_PATH + "/" + peerUid + "/" + myUid())); } catch { return false; }
  }

  function openProfile(peer, anchor) {
    if (isBlocked(peer.uid)) { showToast("You blocked this user."); return; }
    profileTarget = peer;
    if (!profileCard) return;
    profileName.textContent = peer.name || "User";
    const info = presenceInfo(peer.uid);
    profileMeta.textContent = (peer.signedIn ? "Signed in" : "Guest · chat not saved") + " · " + info.label;
    updateProfileFriendBtn();
    profileCard.classList.remove("hidden");
    if (anchor && anchor.getBoundingClientRect) {
      const r = anchor.getBoundingClientRect();
      profileCard.style.top = Math.min(window.innerHeight - 160, r.bottom + 8) + "px";
      profileCard.style.left = Math.min(window.innerWidth - 240, Math.max(8, r.left)) + "px";
      profileCard.style.right = "auto";
    }
    if (peer.signedIn && isSignedIn() && !isFriend(peer.uid)) {
      checkOutgoingPending(peer.uid).then(function (pending) {
        if (pending && profileTarget && profileTarget.uid === peer.uid) updateProfileFriendBtn("pending");
      });
    }
  }
  function closeProfile() { if (profileCard) profileCard.classList.add("hidden"); profileTarget = null; }

  function updateProfileFriendBtn(state) {
    if (!profileFriendBtn || !profileTarget) return;
    profileFriendBtn.disabled = false;
    if (isFriend(profileTarget.uid)) { profileFriendBtn.textContent = "Unfriend"; profileFriendBtn.dataset.mode = "unfriend"; }
    else if (state === "pending") { profileFriendBtn.textContent = "Request sent"; profileFriendBtn.disabled = true; profileFriendBtn.dataset.mode = "pending"; }
    else if (!profileTarget.signedIn || !isSignedIn()) { profileFriendBtn.textContent = "Sign in to add"; profileFriendBtn.disabled = true; profileFriendBtn.dataset.mode = "disabled"; }
    else { profileFriendBtn.textContent = "Add friend"; profileFriendBtn.dataset.mode = "request"; }
  }

  function updateMuteBtn() {
    if (!chatMuteBtn || !activeChat) return;
    chatMuteBtn.textContent = isMuted(activeChat.peer.uid) ? "Unmute" : "Mute";
  }

  function updateChatDockVisibility() {
    if (!chatDock) return;
    if (isSignedIn()) {
      chatDock.classList.remove("hidden");
      renderChatList();
    } else {
      chatDock.classList.add("hidden");
      if (chatListPanel) chatListPanel.classList.add("hidden");
      if (chatDockBtn) chatDockBtn.classList.remove("open");
      document.body.classList.remove("chat-list-open");
    }
  }

  function renderChatList() {
    if (!chatList) return;
    const all = Object.values(friendsMap || {}).filter(function (f) {
      return f && f.uid && !isBlocked(f.uid);
    });
    const q = chatListSearch ? chatListSearch.value.trim().toLowerCase() : "";
    const entries = q
      ? all.filter(function (f) { return String(f.name || "").toLowerCase().indexOf(q) !== -1; })
      : all.slice();
    Object.keys(openChats).forEach(function (uid) {
      if (isBlocked(uid)) return;
      if (entries.some(function (e) { return e.uid === uid; })) return;
      const c = openChats[uid];
      if (c && c.peer) {
        const name = (c.peer.name || "").toLowerCase();
        if (!q || name.indexOf(q) !== -1) entries.push({ uid: uid, name: c.peer.name, signedIn: c.peer.signedIn });
      }
    });
    if (!entries.length) {
      chatList.innerHTML = '<li class="chat-list-empty">' + (q ? "No matches" : "No friends yet — add someone from Active users") + "</li>";
      return;
    }
    chatList.innerHTML = entries.map(function (f) {
      const info = presenceInfo(f.uid);
      const initials = String(f.name || "?").trim().slice(0, 2).toUpperCase();
      const preview = info.online ? "Online now" : info.label;
      const time = info.online ? "Now" : "";
      return '<li class="chat-list-item" data-uid="' + escapeHtml(f.uid) + '" data-name="' + escapeHtml(f.name || "User") + '" data-signed="' + (f.signedIn ? "1" : "0") + '">' +
        '<div class="chat-list-avatar' + (info.online ? " online" : "") + '">' + escapeHtml(initials) +
        (info.online ? '<span class="online-pip"></span>' : "") + "</div>" +
        '<div class="chat-list-body"><div class="chat-list-row">' +
        '<span class="chat-list-name">' + escapeHtml(f.name || "User") + "</span>" +
        '<span class="chat-list-time">' + escapeHtml(time) + "</span></div>" +
        '<div class="chat-list-preview">' + escapeHtml(preview) + "</div></div></li>";
    }).join("");
  }

  function setListOpen(open) {
    if (!chatListPanel) return;
    if (open) {
      chatListPanel.classList.remove("hidden");
      if (chatDockBtn) chatDockBtn.classList.add("open");
      if (chatDock) chatDock.classList.add("list-open");
      document.body.classList.add("chat-list-open");
    } else {
      chatListPanel.classList.add("hidden");
      if (chatDockBtn) chatDockBtn.classList.remove("open");
      if (chatDock) chatDock.classList.remove("list-open");
      document.body.classList.remove("chat-list-open");
    }
  }

  function toggleChatList() {
    if (!chatListPanel) return;
    if (chatListPanel.classList.contains("hidden")) {
      loadPresenceIndex().then(loadFriends).then(function () {
        if (chatListSearch) chatListSearch.value = "";
        renderChatList();
        setListOpen(true);
        if (chatListSearch) chatListSearch.focus();
      });
    } else {
      setListOpen(false);
    }
  }

  function renderChatTabs() {
    if (!chatTabs) return;
    const entries = Object.keys(openChats).map(function (uid) { return openChats[uid]; });
    if (!entries.length) { chatTabs.innerHTML = ""; return; }
    chatTabs.innerHTML = entries.map(function (c) {
      var peer = c.peer;
      var info = presenceInfo(peer.uid);
      var active = activeChat && activeChat.peer && activeChat.peer.uid === peer.uid && chatWindow && !chatWindow.classList.contains("hidden");
      var initials = String(peer.name || "?").trim().slice(0, 2).toUpperCase();
      return '<div class="chat-tab' + (active ? ' active' : '') + '" data-uid="' + escapeHtml(peer.uid) + '" title="Click to open or minimize">' +
        '<div class="chat-tab-avatar' + (info.online ? ' online' : '') + '">' + escapeHtml(initials) + '</div>' +
        '<span class="chat-tab-name">' + escapeHtml(peer.name || 'User') + '</span>' +
        '<span class="chat-tab-unread' + (c.unread ? '' : ' hidden') + '">' + (c.unread || '') + '</span>' +
        '<button type="button" class="chat-tab-close" data-action="close-tab" aria-label="Close">×</button>' +
        '</div>';
    }).join("");
  }

  function minimizeChat() {
    if (!activeChat) return;
    var uid = activeChat.peer.uid;
    if (!openChats[uid]) openChats[uid] = { peer: activeChat.peer, unread: 0, minimized: true };
    else openChats[uid].minimized = true;
    if (chatWindow) chatWindow.classList.add("hidden");
    if (chatPollTimer) { clearInterval(chatPollTimer); chatPollTimer = null; }
    activeChat = null;
    if (chatTyping) { chatTyping.textContent = ""; chatTyping.classList.add("hidden"); }
    renderChatTabs();
  }

  function restoreChat(uid) {
    var c = openChats[uid];
    if (!c) return;
    c.minimized = false;
    c.unread = 0;
    openChat(c.peer);
    renderChatTabs();
  }

  function closeChatTab(uid) {
    delete openChats[uid];
    if (activeChat && activeChat.peer && activeChat.peer.uid === uid) closeChat();
    else renderChatTabs();
  }

  function openChat(peer) {
    if (!peer || !peer.uid || peer.uid === myUid()) return;
    if (isBlocked(peer.uid)) { showToast("You blocked this user."); return; }
    const persist = isSignedIn() && peer.signedIn;
    activeChat = { chatId: chatIdFor(peer.uid), peer: peer, persist: persist };
    openChats[peer.uid] = { peer: peer, unread: 0, minimized: false };
    if (chatTitle) chatTitle.textContent = peer.name || "User";
    if (chatSubtitle) { const info = presenceInfo(peer.uid); chatSubtitle.textContent = info.label; }
    var av = document.getElementById("chatAvatar");
    if (av) {
      var nm = peer.name || "User";
      av.textContent = nm.trim().slice(0, 2);
      av.classList.toggle("offline", !presenceInfo(peer.uid).online);
    }
    if (chatSearch) chatSearch.value = "";
    if (chatWindow) chatWindow.classList.remove("hidden");
    if (chatMessages) chatMessages.innerHTML = "";
    if (chatTyping) { chatTyping.textContent = ""; chatTyping.classList.add("hidden"); }
    updateMuteBtn();
    lastReadMap[activeChat.chatId] = Date.now(); saveJson("krillion_chat_read", lastReadMap);
    loadChatMessages(); startChatPoll();
    if (chatInput) chatInput.focus();
    renderChatTabs();
  }

  function closeChat() {
    if (activeChat && activeChat.persist) clearTyping();
    if (activeChat && activeChat.peer) delete openChats[activeChat.peer.uid];
    activeChat = null;
    if (chatPollTimer) clearInterval(chatPollTimer);
    chatPollTimer = null;
    if (chatWindow) chatWindow.classList.add("hidden");
    renderChatTabs();
  }

  function startChatPoll() {
    if (chatPollTimer) clearInterval(chatPollTimer);
    chatPollTimer = setInterval(function () { if (activeChat) { loadChatMessages(true); pollTyping(); } }, CHAT_POLL_MS);
  }

  async function loadChatMessages(silent) {
    if (!activeChat) return;
    var messages = [];
    if (activeChat.persist) {
      try {
        var data = await fbGet(CHATS_PATH + "/" + activeChat.chatId + "/messages");
        if (data && typeof data === "object") {
          messages = Object.keys(data).map(function (id) { return Object.assign({ id: id }, data[id]); }).sort(function (a, b) { return (a.ts || 0) - (b.ts || 0); });
        }
      } catch (e) { if (!silent) console.warn(e); }
    } else messages = localChatMessages[activeChat.chatId] || [];
    chatMessageCache = messages;
    renderChatMessages(messages);
  }

  function renderChatMessages(messages) {
    if (!chatMessages) return;
    const q = chatSearch ? chatSearch.value.trim().toLowerCase() : "";
    const filtered = q ? messages.filter(function (m) { return String(m.text || "").toLowerCase().indexOf(q) !== -1; }) : messages;
    if (!filtered.length) { chatMessages.innerHTML = '<div class="chat-empty">' + (q ? "No messages match" : "Say hello") + "</div>"; return; }
    function fmtTime(ts) {
      if (!ts) return "";
      const d = new Date(ts);
      return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    }
    function initials(name) {
      return String(name || "?").trim().slice(0, 2).toUpperCase();
    }
    var html = "";
    var lastTs = 0;
    filtered.forEach(function (m) {
      var mine = m.from === myUid();
      var gap = (m.ts || 0) - lastTs;
      if (!lastTs || gap > 5 * 60 * 1000) {
        html += '<div class="chat-time-divider">' + escapeHtml(fmtTime(m.ts)) + "</div>";
      }
      lastTs = m.ts || lastTs;
      var unsendBtn = mine && m.id
        ? '<button type="button" class="chat-unsend" data-mid="' + escapeHtml(m.id) + '" title="Unsend">Unsend</button>'
        : "";
      html +=
        '<div class="chat-row ' + (mine ? "mine" : "theirs") + '">' +
        (mine ? "" : '<div class="chat-avatar" title="' + escapeHtml(m.name || "") + '">' + escapeHtml(initials(m.name)) + "</div>") +
        '<div class="chat-bubble ' + (mine ? "mine" : "theirs") + '" data-mid="' + escapeHtml(m.id || "") + '">' +
        '<div class="chat-bubble-text">' + escapeHtml(m.text || "") + "</div>" +
        unsendBtn +
        "</div></div>";
    });
    chatMessages.innerHTML = html;
    if (!q) chatMessages.scrollTop = chatMessages.scrollHeight;
  }

  async function setTyping(on) {
    if (!activeChat || !activeChat.persist) return;
    const path = CHATS_PATH + "/" + activeChat.chatId + "/typing/" + myUid();
    try { if (on) await fbPut(path, { name: myName(), ts: Date.now() }); else await fbDelete(path); } catch (_) {}
  }
  function clearTyping() { setTyping(false); }

  async function pollTyping() {
    if (!activeChat || !activeChat.persist || !chatTyping) return;
    try {
      const data = await fbGet(CHATS_PATH + "/" + activeChat.chatId + "/typing");
      const now = Date.now(); const names = [];
      if (data && typeof data === "object") {
        Object.keys(data).forEach(function (uid) {
          if (uid === myUid()) return;
          const e = data[uid];
          if (e && now - (e.ts || 0) < TYPING_TTL_MS) names.push(e.name || "Someone");
        });
      }
      if (names.length) { chatTyping.textContent = names.join(", ") + (names.length === 1 ? " is typing…" : " are typing…"); chatTyping.classList.remove("hidden"); }
      else { chatTyping.textContent = ""; chatTyping.classList.add("hidden"); }
    } catch (_) {}
  }

  async function unsendMessage(msgId) {
    if (!activeChat || !msgId) return;
    if (!window.confirm("Unsend this message?")) return;
    if (activeChat.persist) {
      try {
        await fbDelete(CHATS_PATH + "/" + activeChat.chatId + "/messages/" + msgId);
      } catch (e) {
        showToast("Could not unsend.");
        return;
      }
    } else {
      var list = localChatMessages[activeChat.chatId] || [];
      localChatMessages[activeChat.chatId] = list.filter(function (m) { return m.id !== msgId; });
    }
    await loadChatMessages();
    showToast("Message unsent");
  }

  async function sendChatMessage(text) {
    if (!activeChat || !text.trim()) return;
    if (isBlocked(activeChat.peer.uid)) { showToast("You blocked this user."); return; }
    var msg = { from: myUid(), name: myName(), text: text.trim().slice(0, 500), ts: Date.now() };
    if (activeChat.persist) {
      try {
        await fbPost(CHATS_PATH + "/" + activeChat.chatId + "/messages", msg);
        await fbPut(CHATS_PATH + "/" + activeChat.chatId + "/meta", { participants: [myUid(), activeChat.peer.uid], updated: Date.now() });
        await pushMessageNotification(activeChat.peer.uid, msg.text.slice(0, 80));
        clearTyping();
      } catch (e) { showToast("Message failed. Check Firebase rules."); return; }
    } else {
      if (!localChatMessages[activeChat.chatId]) localChatMessages[activeChat.chatId] = [];
      localChatMessages[activeChat.chatId].push(Object.assign({ id: "l" + Date.now() }, msg));
    }
    await loadChatMessages();
  }

  function closeOtherPanels() {
    const el = document.getElementById("presencePanel"); if (el) el.classList.add("hidden");
    const ud = document.getElementById("userDropdown"); const ub = document.getElementById("userMenuBtn");
    if (ud) ud.classList.add("hidden");
    if (ub) { ub.setAttribute("aria-expanded", "false"); ub.classList.remove("open"); }
  }

  function enhancePresenceItems() {
    if (!presenceList) return;
    presenceList.querySelectorAll(".presence-item").forEach(function (item) {
      if (item.dataset.sid === sessionId()) return;
      if (isBlocked(item.dataset.uid)) { item.classList.add("hidden"); return; }
      item.classList.add("presence-item-clickable");
    });
  }

  if (presenceList) {
    presenceList.addEventListener("click", function (event) {
      var item = event.target.closest(".presence-item-clickable"); if (!item) return;
      event.stopPropagation();
      openProfile({ uid: item.dataset.uid, name: item.dataset.name, signedIn: item.dataset.signed === "1", sid: item.dataset.sid }, item);
    });
    new MutationObserver(enhancePresenceItems).observe(presenceList, { childList: true, subtree: true });
    enhancePresenceItems();
  }

  if (friendsSearch) {
    friendsSearch.addEventListener("input", function () { renderFriends(); });
    friendsSearch.addEventListener("click", function (e) { e.stopPropagation(); });
  }

  if (friendsBtn) {
    friendsBtn.addEventListener("click", function (e) {
      e.stopPropagation(); if (!friendsPanel) return;
      if (friendsPanel.classList.contains("hidden")) {
        if (friendsSearch) friendsSearch.value = "";
        loadPresenceIndex().then(loadFriends);
        if (notifPanel) notifPanel.classList.add("hidden");
        closeOtherPanels(); friendsPanel.classList.remove("hidden");
      } else friendsPanel.classList.add("hidden");
    });
  }

  if (friendsList) {
    friendsList.addEventListener("click", function (e) {
      var item = e.target.closest(".friends-item"); if (!item) return;
      e.stopPropagation();
      var peer = { uid: item.dataset.uid, name: item.dataset.name, signedIn: item.dataset.signed === "1" };
      var action = e.target.closest("[data-action]");
      if (action && action.dataset.action === "chat") { openChat(peer); if (friendsPanel) friendsPanel.classList.add("hidden"); }
      else if (action && action.dataset.action === "unfriend") unfriend(peer.uid, peer.name);
      else openProfile(peer, item);
    });
  }

  if (notifBtn) {
    notifBtn.addEventListener("click", function (e) {
      e.stopPropagation(); if (!notifPanel) return;
      if (notifPanel.classList.contains("hidden")) {
        if (friendsPanel) friendsPanel.classList.add("hidden");
        closeOtherPanels();
        loadIncomingRequests().then(loadNotifications).then(function () { notifPanel.classList.remove("hidden"); });
      } else notifPanel.classList.add("hidden");
    });
  }

  if (notifList) {
    notifList.addEventListener("click", function (e) {
      var item = e.target.closest(".notif-item"); if (!item) return;
      e.stopPropagation();
      var action = e.target.closest("[data-action]"); if (!action) return;
      var type = item.dataset.type, from = item.dataset.from, name = item.dataset.name, id = item.dataset.id;
      if (type === "friend_request") {
        if (action.dataset.action === "accept") acceptFriendRequest(from, name);
        else if (action.dataset.action === "decline") declineFriendRequest(from);
      } else if (type === "message") {
        if (action.dataset.action === "open") {
          markNotifRead(id); openChat({ uid: from, name: name, signedIn: true });
          if (notifPanel) notifPanel.classList.add("hidden");
          renderNotifications(); updateUnreadBadges();
        } else if (action.dataset.action === "ignore") ignoreNotif(id);
      }
    });
  }

  if (profileFriendBtn) {
    profileFriendBtn.addEventListener("click", function () {
      if (!profileTarget) return;
      var mode = profileFriendBtn.dataset.mode;
      if (mode === "unfriend") unfriend(profileTarget.uid, profileTarget.name);
      else if (mode === "request") sendFriendRequest(profileTarget);
    });
  }
  if (profileChatBtn) {
    profileChatBtn.addEventListener("click", function () {
      if (profileTarget) {
        openChat(profileTarget); closeProfile();
        if (presencePanel) presencePanel.classList.add("hidden");
        if (friendsPanel) friendsPanel.classList.add("hidden");
      }
    });
  }
  if (chatCloseBtn) chatCloseBtn.addEventListener("click", closeChat);
  var chatHeaderEl = document.querySelector(".chat-header");
  if (chatHeaderEl) {
    chatHeaderEl.addEventListener("click", function (e) {
      if (e.target.closest("button")) return;
      minimizeChat();
    });
    chatHeaderEl.title = "Click to minimize";
  }
  if (chatMinBtn) {
    chatMinBtn.addEventListener("click", function (e) {
      e.stopPropagation();
      minimizeChat();
    });
  }
  if (chatDockBtn) {
    chatDockBtn.addEventListener("click", function (e) {
      e.stopPropagation();
      if (e.target.closest(".friends-tab-close") || e.target.closest("#friendsTabClose")) {
        if (chatListPanel && !chatListPanel.classList.contains("hidden")) {
          setListOpen(false);
        }
        return;
      }
      toggleChatList();
    });
  }
  if (chatListClose) {
    chatListClose.addEventListener("click", function (e) {
      e.stopPropagation();
      setListOpen(false);
    });
  }
  if (chatListSearch) {
    chatListSearch.addEventListener("input", function () { renderChatList(); });
    chatListSearch.addEventListener("click", function (e) { e.stopPropagation(); });
  }
  if (chatList) {
    chatList.addEventListener("click", function (e) {
      var item = e.target.closest(".chat-list-item");
      if (!item) return;
      e.stopPropagation();
      openChat({ uid: item.dataset.uid, name: item.dataset.name, signedIn: item.dataset.signed === "1" });
      setListOpen(true);
    });
  }
  if (chatTabs) {
    chatTabs.addEventListener("click", function (e) {
      var closeBtn = e.target.closest("[data-action='close-tab']");
      var tab = e.target.closest(".chat-tab");
      if (closeBtn && tab) {
        e.stopPropagation();
        closeChatTab(tab.dataset.uid);
        return;
      }
      if (tab && tab.dataset.uid) {
        e.stopPropagation();
        var uid = tab.dataset.uid;
        if (activeChat && activeChat.peer && activeChat.peer.uid === uid && chatWindow && !chatWindow.classList.contains("hidden")) {
          minimizeChat();
        } else {
          restoreChat(uid);
        }
      }
    });
  }
  if (chatMuteBtn) chatMuteBtn.addEventListener("click", function () { if (activeChat) toggleMute(activeChat.peer.uid); });
  if (chatBlockBtn) {
    chatBlockBtn.addEventListener("click", function () {
      if (!activeChat) return;
      if (window.confirm("Block " + (activeChat.peer.name || "this user") + "?")) blockUser(activeChat.peer.uid, activeChat.peer.name);
    });
  }
  if (chatSearch) chatSearch.addEventListener("input", function () { renderChatMessages(chatMessageCache); });
  if (chatMessages) {
    chatMessages.addEventListener("click", function (e) {
      var btn = e.target.closest(".chat-unsend");
      if (!btn) return;
      e.stopPropagation();
      unsendMessage(btn.dataset.mid);
    });
  }
  if (chatForm) {
    chatForm.addEventListener("submit", function (e) {
      e.preventDefault();
      var text = chatInput ? chatInput.value : "";
      if (chatInput) chatInput.value = "";
      sendChatMessage(text);
    });
  }
  if (chatInput) {
    chatInput.addEventListener("input", function () {
      if (!activeChat || !activeChat.persist) return;
      setTyping(true);
      clearTimeout(typingTimer);
      typingTimer = setTimeout(function () { setTyping(false); }, TYPING_TTL_MS - 500);
    });
  }

  document.addEventListener("click", function (e) {
    if (friendsWidget && !friendsWidget.contains(e.target) && friendsPanel) friendsPanel.classList.add("hidden");
    if (notifWidget && !notifWidget.contains(e.target) && notifPanel) notifPanel.classList.add("hidden");
    if (profileCard && !profileCard.contains(e.target) && !e.target.closest(".presence-item-clickable") && !e.target.closest(".friends-item")) closeProfile();
    if (chatDock && !chatDock.contains(e.target) && chatWindow && !chatWindow.contains(e.target) && chatListPanel) {
      if (!activeChat || (chatWindow && chatWindow.classList.contains("hidden"))) {
        setListOpen(false);
      }
    }
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      if (activeChat) minimizeChat();
      closeProfile();
      if (friendsPanel) friendsPanel.classList.add("hidden");
      if (notifPanel) notifPanel.classList.add("hidden");
      setListOpen(false);
    }
  });

  loadBlocks().then(loadPresenceIndex).then(loadFriends).then(function () {
    updateChatDockVisibility();
    return loadIncomingRequests().then(loadNotifications);
  });
  setInterval(function () {
    loadPresenceIndex().then(function () {
      if (friendsPanel && !friendsPanel.classList.contains("hidden")) renderFriends();
      renderChatTabs();
      updateChatDockVisibility();
      if (chatListPanel && !chatListPanel.classList.contains("hidden")) renderChatList();
      if (activeChat && chatSubtitle) {
        const info = presenceInfo(activeChat.peer.uid);
        chatSubtitle.textContent = info.label;
        var av = document.getElementById("chatAvatar");
        if (av) av.classList.toggle("offline", !info.online);
      }
    });
    loadIncomingRequests().then(loadNotifications);
  }, NOTIF_POLL_MS);
})();
