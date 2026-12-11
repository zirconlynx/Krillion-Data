"use strict";

/* Friends requests, chat notifications, unfriend */
(function () {
  const FIREBASE_DB_URL = "https://project-f51d8-default-rtdb.firebaseio.com";
  const FRIENDS_PATH = "friends";
  const REQUESTS_PATH = "friendRequests";
  const CHATS_PATH = "chats";
  const NOTIFS_PATH = "notifications";
  const CHAT_POLL_MS = 2500;
  const NOTIF_POLL_MS = 4000;

  function sessionId() {
    let id = sessionStorage.getItem("krillion_sid");
    if (!id) {
      id = "s_" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
      sessionStorage.setItem("krillion_sid", id);
    }
    return id;
  }

  function loadUser() {
    try {
      const raw = localStorage.getItem("krillion_user");
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function isSignedIn() {
    const u = loadUser();
    return Boolean(u && u.email);
  }

  function myUid() {
    const u = loadUser();
    if (u && u.email) {
      return "u_" + u.email.toLowerCase().replace(/[^a-z0-9]/g, "_").slice(0, 48);
    }
    return sessionId();
  }

  function myName() {
    const u = loadUser();
    return u ? (u.name || u.email || "User") : "Guest";
  }

  function fbUrl(path) {
    return FIREBASE_DB_URL + "/" + path + ".json";
  }

  async function fbGet(path) {
    const res = await fetch(fbUrl(path), { cache: "no-store" });
    if (!res.ok) throw new Error("GET " + res.status);
    return res.json();
  }

  async function fbPut(path, data) {
    const res = await fetch(fbUrl(path), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error("PUT " + res.status);
    return res.json();
  }

  async function fbPost(path, data) {
    const res = await fetch(fbUrl(path), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error("POST " + res.status);
    return res.json();
  }

  async function fbDelete(path) {
    await fetch(fbUrl(path), { method: "DELETE", keepalive: true });
  }

  function escapeHtml(text) {
    const el = document.createElement("div");
    el.textContent = text == null ? "" : String(text);
    return el.innerHTML;
  }

  function showToast(msg) {
    const toast = document.getElementById("toast");
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.add("show");
    setTimeout(() => toast.classList.remove("show"), 1600);
  }

  function closeOtherPanels() {
    const presencePanel = document.getElementById("presencePanel");
    if (presencePanel) presencePanel.classList.add("hidden");
    const userDropdown = document.getElementById("userDropdown");
    const userMenuBtn = document.getElementById("userMenuBtn");
    if (userDropdown) userDropdown.classList.add("hidden");
    if (userMenuBtn) {
      userMenuBtn.setAttribute("aria-expanded", "false");
      userMenuBtn.classList.remove("open");
    }
  }

  let friendsMap = {};
  let incomingRequests = {};
  let notifications = {};
  let activeChat = null;
  let chatPollTimer = null;
  let localChatMessages = {};
  let profileTarget = null;
  let ignoredNotifs = {};

  try {
    ignoredNotifs = JSON.parse(sessionStorage.getItem("krillion_ignored_notifs") || "{}");
  } catch {
    ignoredNotifs = {};
  }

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
  const notifBtn = document.getElementById("notifBtn");
  const notifPanel = document.getElementById("notifPanel");
  const notifList = document.getElementById("notifList");
  const notifCount = document.getElementById("notifCount");
  const notifWidget = document.getElementById("notifWidget");

  function isFriend(uid) {
    return Boolean(friendsMap && friendsMap[uid]);
  }

  async function loadFriends() {
    if (!isSignedIn()) {
      try {
        friendsMap = JSON.parse(sessionStorage.getItem("krillion_guest_friends") || "{}");
      } catch {
        friendsMap = {};
      }
      renderFriends();
      return;
    }
    try {
      const data = await fbGet(FRIENDS_PATH + "/" + myUid());
      friendsMap = data && typeof data === "object" ? data : {};
    } catch (e) {
      console.warn("Friends load failed", e);
      friendsMap = {};
    }
    renderFriends();
  }

  async function loadIncomingRequests() {
    if (!isSignedIn()) {
      incomingRequests = {};
      return;
    }
    try {
      const data = await fbGet(REQUESTS_PATH + "/" + myUid());
      incomingRequests = data && typeof data === "object" ? data : {};
    } catch (e) {
      incomingRequests = {};
    }
  }

  async function loadNotifications() {
    if (!isSignedIn()) {
      notifications = {};
      renderNotifications();
      return;
    }
    try {
      const data = await fbGet(NOTIFS_PATH + "/" + myUid());
      notifications = data && typeof data === "object" ? data : {};
    } catch (e) {
      notifications = {};
    }
    renderNotifications();
  }

  function renderFriends() {
    const all = Object.values(friendsMap || {});
    if (friendsCount) {
      if (all.length) {
        friendsCount.textContent = String(all.length);
        friendsCount.classList.remove("hidden");
      } else {
        friendsCount.classList.add("hidden");
      }
    }
    if (!friendsList) return;
    if (!all.length) {
      friendsList.innerHTML =
        '<li class="friends-empty">No friends yet — send a request from Active users</li>';
      return;
    }
    const q = friendsSearch ? friendsSearch.value.trim().toLowerCase() : "";
    const entries = q
      ? all.filter(function (f) {
          return String(f.name || "").toLowerCase().indexOf(q) !== -1;
        })
      : all;
    if (!entries.length) {
      friendsList.innerHTML =
        '<li class="friends-empty">No friends match that search</li>';
      return;
    }
    friendsList.innerHTML = entries
      .map(function (f) {
        return (
          '<li class="friends-item" data-uid="' +
          escapeHtml(f.uid) +
          '" data-name="' +
          escapeHtml(f.name || "User") +
          '" data-signed="' +
          (f.signedIn ? "1" : "0") +
          '"><span class="friends-item-name">' +
          escapeHtml(f.name || "User") +
          '</span><div class="friends-item-actions">' +
          '<button type="button" class="friends-chat-btn" data-action="chat">Chat</button>' +
          '<button type="button" class="friends-unfriend-btn" data-action="unfriend">Unfriend</button>' +
          "</div></li>"
        );
      })
      .join("");
  }

  function notifEntries() {
    const list = [];
    Object.keys(incomingRequests || {}).forEach(function (fromUid) {
      const r = incomingRequests[fromUid];
      if (!r) return;
      list.push({
        id: "req_" + fromUid,
        type: "friend_request",
        fromUid: fromUid,
        name: r.name || "User",
        ts: r.ts || 0,
        text: (r.name || "Someone") + " sent you a friend request",
      });
    });
    Object.keys(notifications || {}).forEach(function (id) {
      const n = notifications[id];
      if (!n || n.read) return;
      if (ignoredNotifs[id]) return;
      list.push({
        id: id,
        type: n.type || "message",
        fromUid: n.fromUid,
        name: n.name || "User",
        ts: n.ts || 0,
        text: n.text || "New message",
      });
    });
    list.sort(function (a, b) {
      return (b.ts || 0) - (a.ts || 0);
    });
    return list;
  }

  function renderNotifications() {
    const list = notifEntries();
    if (notifCount) {
      if (list.length) {
        notifCount.textContent = String(list.length);
        notifCount.classList.remove("hidden");
      } else {
        notifCount.classList.add("hidden");
      }
    }
    if (!notifList) return;
    if (!list.length) {
      notifList.innerHTML = '<li class="notif-empty">No new notifications</li>';
      return;
    }
    notifList.innerHTML = list
      .map(function (n) {
        if (n.type === "friend_request") {
          return (
            '<li class="notif-item" data-id="' +
            escapeHtml(n.id) +
            '" data-type="friend_request" data-from="' +
            escapeHtml(n.fromUid) +
            '" data-name="' +
            escapeHtml(n.name) +
            '"><div class="notif-item-text">' +
            escapeHtml(n.text) +
            '</div><div class="notif-item-actions">' +
            '<button type="button" class="notif-action primary" data-action="accept">Accept</button>' +
            '<button type="button" class="notif-action" data-action="decline">Decline</button>' +
            "</div></li>"
          );
        }
        return (
          '<li class="notif-item" data-id="' +
          escapeHtml(n.id) +
          '" data-type="message" data-from="' +
          escapeHtml(n.fromUid || "") +
          '" data-name="' +
          escapeHtml(n.name || "User") +
          '"><div class="notif-item-text">' +
          escapeHtml(n.text) +
          '</div><div class="notif-item-actions">' +
          '<button type="button" class="notif-action primary" data-action="open">Open chat</button>' +
          '<button type="button" class="notif-action" data-action="ignore">Ignore</button>' +
          "</div></li>"
        );
      })
      .join("");
  }

  async function sendFriendRequest(peer) {
    if (!peer || !peer.uid || peer.uid === myUid()) return;
    if (!isSignedIn()) {
      showToast("Sign in to send friend requests.");
      return;
    }
    if (!peer.signedIn) {
      showToast("You can only send requests to signed-in users.");
      return;
    }
    if (isFriend(peer.uid)) {
      showToast("Already friends.");
      return;
    }
    try {
      const theirs = await fbGet(REQUESTS_PATH + "/" + myUid() + "/" + peer.uid);
      if (theirs) {
        await acceptFriendRequest(peer.uid, peer.name || theirs.name || "User");
        return;
      }
      await fbPut(REQUESTS_PATH + "/" + peer.uid + "/" + myUid(), {
        fromUid: myUid(),
        name: myName(),
        ts: Date.now(),
      });
      showToast("Friend request sent to " + (peer.name || "user") + ".");
      updateProfileFriendBtn("pending");
    } catch (e) {
      console.warn(e);
      showToast("Could not send request. Check Firebase rules.");
    }
  }

  async function acceptFriendRequest(fromUid, name) {
    if (!isSignedIn()) return;
    const entryMine = {
      uid: fromUid,
      name: name || "User",
      signedIn: true,
      since: Date.now(),
    };
    const entryTheirs = {
      uid: myUid(),
      name: myName(),
      signedIn: true,
      since: Date.now(),
    };
    try {
      await fbPut(FRIENDS_PATH + "/" + myUid() + "/" + fromUid, entryMine);
      await fbPut(FRIENDS_PATH + "/" + fromUid + "/" + myUid(), entryTheirs);
      await fbDelete(REQUESTS_PATH + "/" + myUid() + "/" + fromUid);
      try {
        await fbDelete(REQUESTS_PATH + "/" + fromUid + "/" + myUid());
      } catch (_) {}
      friendsMap[fromUid] = entryMine;
      delete incomingRequests[fromUid];
      renderFriends();
      renderNotifications();
      showToast("You are now friends with " + (name || "user") + ".");
      updateProfileFriendBtn();
    } catch (e) {
      console.warn(e);
      showToast("Could not accept request.");
    }
  }

  async function declineFriendRequest(fromUid) {
    try {
      await fbDelete(REQUESTS_PATH + "/" + myUid() + "/" + fromUid);
      delete incomingRequests[fromUid];
      renderNotifications();
      showToast("Request declined.");
    } catch (e) {
      console.warn(e);
      showToast("Could not decline request.");
    }
  }

  async function unfriend(uid, name) {
    if (!uid) return;
    if (!isSignedIn()) {
      delete friendsMap[uid];
      try {
        sessionStorage.setItem("krillion_guest_friends", JSON.stringify(friendsMap));
      } catch (_) {}
      renderFriends();
      showToast("Removed " + (name || "user") + ".");
      return;
    }
    try {
      await fbDelete(FRIENDS_PATH + "/" + myUid() + "/" + uid);
      await fbDelete(FRIENDS_PATH + "/" + uid + "/" + myUid());
      delete friendsMap[uid];
      renderFriends();
      showToast("Unfriended " + (name || "user") + ".");
      updateProfileFriendBtn();
    } catch (e) {
      console.warn(e);
      showToast("Could not unfriend.");
    }
  }

  async function pushMessageNotification(toUid, preview) {
    if (!toUid || !isSignedIn()) return;
    const id = "msg_" + myUid() + "_" + Date.now();
    try {
      await fbPut(NOTIFS_PATH + "/" + toUid + "/" + id, {
        type: "message",
        fromUid: myUid(),
        name: myName(),
        text: myName() + ": " + (preview || "sent you a message"),
        ts: Date.now(),
        read: false,
      });
    } catch (e) {
      console.warn("notif failed", e);
    }
  }

  async function markNotifRead(id) {
    if (!isSignedIn() || !id) return;
    try {
      await fbPut(NOTIFS_PATH + "/" + myUid() + "/" + id + "/read", true);
    } catch (_) {}
    if (notifications[id]) notifications[id].read = true;
  }

  function ignoreNotif(id) {
    ignoredNotifs[id] = true;
    try {
      sessionStorage.setItem("krillion_ignored_notifs", JSON.stringify(ignoredNotifs));
    } catch (_) {}
    markNotifRead(id);
    renderNotifications();
  }

  async function checkOutgoingPending(peerUid) {
    if (!isSignedIn() || !peerUid) return false;
    try {
      const data = await fbGet(REQUESTS_PATH + "/" + peerUid + "/" + myUid());
      return Boolean(data);
    } catch {
      return false;
    }
  }

  function openProfile(peer, anchor) {
    profileTarget = peer;
    if (!profileCard) return;
    profileName.textContent = peer.name || "User";
    profileMeta.textContent = peer.signedIn ? "Signed in" : "Guest · chat not saved";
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
        if (pending && profileTarget && profileTarget.uid === peer.uid) {
          updateProfileFriendBtn("pending");
        }
      });
    }
  }

  function closeProfile() {
    if (profileCard) profileCard.classList.add("hidden");
    profileTarget = null;
  }

  function updateProfileFriendBtn(state) {
    if (!profileFriendBtn || !profileTarget) return;
    profileFriendBtn.disabled = false;
    if (isFriend(profileTarget.uid)) {
      profileFriendBtn.textContent = "Unfriend";
      profileFriendBtn.dataset.mode = "unfriend";
    } else if (state === "pending") {
      profileFriendBtn.textContent = "Request sent";
      profileFriendBtn.disabled = true;
      profileFriendBtn.dataset.mode = "pending";
    } else if (!profileTarget.signedIn || !isSignedIn()) {
      profileFriendBtn.textContent = "Sign in to add";
      profileFriendBtn.disabled = true;
      profileFriendBtn.dataset.mode = "disabled";
    } else {
      profileFriendBtn.textContent = "Add friend";
      profileFriendBtn.dataset.mode = "request";
    }
  }

  function chatIdFor(peerUid) {
    return [myUid(), peerUid].sort().join("__");
  }

  function openChat(peer) {
    if (!peer || !peer.uid || peer.uid === myUid()) return;
    const persist = isSignedIn() && peer.signedIn;
    activeChat = { chatId: chatIdFor(peer.uid), peer: peer, persist: persist };
    if (chatTitle) chatTitle.textContent = peer.name || "User";
    if (chatSubtitle) {
      chatSubtitle.textContent = persist
        ? "Saved conversation"
        : "Guest chat · not saved after you leave";
    }
    if (chatWindow) chatWindow.classList.remove("hidden");
    if (chatMessages) chatMessages.innerHTML = "";
    loadChatMessages();
    startChatPoll();
    if (chatInput) chatInput.focus();
  }

  function closeChat() {
    activeChat = null;
    if (chatPollTimer) clearInterval(chatPollTimer);
    chatPollTimer = null;
    if (chatWindow) chatWindow.classList.add("hidden");
  }

  function startChatPoll() {
    if (chatPollTimer) clearInterval(chatPollTimer);
    chatPollTimer = setInterval(function () {
      if (activeChat) loadChatMessages(true);
    }, CHAT_POLL_MS);
  }

  async function loadChatMessages(silent) {
    if (!activeChat) return;
    var messages = [];
    if (activeChat.persist) {
      try {
        var data = await fbGet(CHATS_PATH + "/" + activeChat.chatId + "/messages");
        if (data && typeof data === "object") {
          messages = Object.keys(data)
            .map(function (id) {
              return Object.assign({ id: id }, data[id]);
            })
            .sort(function (a, b) {
              return (a.ts || 0) - (b.ts || 0);
            });
        }
      } catch (e) {
        if (!silent) console.warn(e);
      }
    } else {
      messages = localChatMessages[activeChat.chatId] || [];
    }
    renderChatMessages(messages);
  }

  function renderChatMessages(messages) {
    if (!chatMessages) return;
    if (!messages.length) {
      chatMessages.innerHTML = '<div class="chat-empty">Say hello</div>';
      return;
    }
    chatMessages.innerHTML = messages
      .map(function (m) {
        var mine = m.from === myUid();
        return (
          '<div class="chat-bubble ' +
          (mine ? "mine" : "theirs") +
          '"><div class="chat-bubble-text">' +
          escapeHtml(m.text || "") +
          '</div><div class="chat-bubble-meta">' +
          escapeHtml(m.name || "") +
          "</div></div>"
        );
      })
      .join("");
    chatMessages.scrollTop = chatMessages.scrollHeight;
  }

  async function sendChatMessage(text) {
    if (!activeChat || !text.trim()) return;
    var msg = {
      from: myUid(),
      name: myName(),
      text: text.trim().slice(0, 500),
      ts: Date.now(),
    };
    if (activeChat.persist) {
      try {
        await fbPost(CHATS_PATH + "/" + activeChat.chatId + "/messages", msg);
        await fbPut(CHATS_PATH + "/" + activeChat.chatId + "/meta", {
          participants: [myUid(), activeChat.peer.uid],
          updated: Date.now(),
        });
        await pushMessageNotification(activeChat.peer.uid, msg.text.slice(0, 80));
      } catch (e) {
        console.warn(e);
        showToast("Message failed. Check Firebase rules.");
        return;
      }
    } else {
      if (!localChatMessages[activeChat.chatId]) localChatMessages[activeChat.chatId] = [];
      localChatMessages[activeChat.chatId].push(Object.assign({ id: "l" + Date.now() }, msg));
    }
    await loadChatMessages();
  }

  function enhancePresenceItems() {
    if (!presenceList) return;
    presenceList.querySelectorAll(".presence-item").forEach(function (item) {
      if (item.dataset.sid === sessionId()) return;
      item.classList.add("presence-item-clickable");
    });
  }

  if (presenceList) {
    presenceList.addEventListener("click", function (event) {
      var item = event.target.closest(".presence-item-clickable");
      if (!item) return;
      event.stopPropagation();
      openProfile(
        {
          uid: item.dataset.uid,
          name: item.dataset.name,
          signedIn: item.dataset.signed === "1",
          sid: item.dataset.sid,
        },
        item
      );
    });
    var obs = new MutationObserver(enhancePresenceItems);
    obs.observe(presenceList, { childList: true, subtree: true });
    enhancePresenceItems();
  }

  if (friendsSearch) {
    friendsSearch.addEventListener("input", function () {
      renderFriends();
    });
    friendsSearch.addEventListener("click", function (e) {
      e.stopPropagation();
    });
  }

  if (friendsBtn) {
    friendsBtn.addEventListener("click", function (e) {
      e.stopPropagation();
      if (!friendsPanel) return;
      if (friendsPanel.classList.contains("hidden")) {
        if (friendsSearch) friendsSearch.value = "";
        loadFriends();
        if (notifPanel) notifPanel.classList.add("hidden");
        closeOtherPanels();
        friendsPanel.classList.remove("hidden");
      } else {
        friendsPanel.classList.add("hidden");
      }
    });
  }

  if (friendsList) {
    friendsList.addEventListener("click", function (e) {
      var item = e.target.closest(".friends-item");
      if (!item) return;
      e.stopPropagation();
      var peer = {
        uid: item.dataset.uid,
        name: item.dataset.name,
        signedIn: item.dataset.signed === "1",
      };
      var action = e.target.closest("[data-action]");
      if (action && action.dataset.action === "chat") {
        openChat(peer);
        if (friendsPanel) friendsPanel.classList.add("hidden");
      } else if (action && action.dataset.action === "unfriend") {
        unfriend(peer.uid, peer.name);
      } else {
        openProfile(peer, item);
      }
    });
  }

  if (notifBtn) {
    notifBtn.addEventListener("click", function (e) {
      e.stopPropagation();
      if (!notifPanel) return;
      if (notifPanel.classList.contains("hidden")) {
        if (friendsPanel) friendsPanel.classList.add("hidden");
        closeOtherPanels();
        loadIncomingRequests()
          .then(function () {
            return loadNotifications();
          })
          .then(function () {
            notifPanel.classList.remove("hidden");
          });
      } else {
        notifPanel.classList.add("hidden");
      }
    });
  }

  if (notifList) {
    notifList.addEventListener("click", function (e) {
      var item = e.target.closest(".notif-item");
      if (!item) return;
      e.stopPropagation();
      var action = e.target.closest("[data-action]");
      if (!action) return;
      var type = item.dataset.type;
      var from = item.dataset.from;
      var name = item.dataset.name;
      var id = item.dataset.id;
      if (type === "friend_request") {
        if (action.dataset.action === "accept") acceptFriendRequest(from, name);
        else if (action.dataset.action === "decline") declineFriendRequest(from);
      } else if (type === "message") {
        if (action.dataset.action === "open") {
          markNotifRead(id);
          openChat({ uid: from, name: name, signedIn: true });
          if (notifPanel) notifPanel.classList.add("hidden");
          renderNotifications();
        } else if (action.dataset.action === "ignore") {
          ignoreNotif(id);
        }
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
        openChat(profileTarget);
        closeProfile();
        if (presencePanel) presencePanel.classList.add("hidden");
        if (friendsPanel) friendsPanel.classList.add("hidden");
      }
    });
  }
  if (chatCloseBtn) chatCloseBtn.addEventListener("click", closeChat);
  if (chatForm) {
    chatForm.addEventListener("submit", function (e) {
      e.preventDefault();
      var text = chatInput ? chatInput.value : "";
      if (chatInput) chatInput.value = "";
      sendChatMessage(text);
    });
  }

  document.addEventListener("click", function (e) {
    if (friendsWidget && !friendsWidget.contains(e.target)) {
      if (friendsPanel) friendsPanel.classList.add("hidden");
    }
    if (notifWidget && !notifWidget.contains(e.target)) {
      if (notifPanel) notifPanel.classList.add("hidden");
    }
    if (
      profileCard &&
      !profileCard.contains(e.target) &&
      !e.target.closest(".presence-item-clickable") &&
      !e.target.closest(".friends-item")
    ) {
      closeProfile();
    }
  });

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      closeProfile();
      closeChat();
      if (friendsPanel) friendsPanel.classList.add("hidden");
      if (notifPanel) notifPanel.classList.add("hidden");
    }
  });

  loadFriends();
  loadIncomingRequests().then(loadNotifications);
  setInterval(function () {
    loadIncomingRequests().then(loadNotifications);
  }, NOTIF_POLL_MS);
})();
