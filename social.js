"use strict";

/* Friends + Chat extension (loads after script.js) */
(function () {
  const FIREBASE_DB_URL = "https://project-f51d8-default-rtdb.firebaseio.com";
  const FRIENDS_PATH = "friends";
  const CHATS_PATH = "chats";
  const CHAT_POLL_MS = 2500;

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
    setTimeout(() => toast.classList.remove("show"), 1400);
  }

  let friendsMap = {};
  let activeChat = null;
  let chatPollTimer = null;
  let localChatMessages = {};
  let profileTarget = null;

  const friendsBtn = document.getElementById("friendsBtn");
  const friendsPanel = document.getElementById("friendsPanel");
  const friendsList = document.getElementById("friendsList");
  const friendsCount = document.getElementById("friendsCount");
  const friendsWidget = document.getElementById("friendsWidget");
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

  function renderFriends() {
    const entries = Object.values(friendsMap || {});
    if (friendsCount) {
      if (entries.length) {
        friendsCount.textContent = String(entries.length);
        friendsCount.classList.remove("hidden");
      } else {
        friendsCount.classList.add("hidden");
      }
    }
    if (!friendsList) return;
    if (!entries.length) {
      friendsList.innerHTML = '<li class="friends-empty">No friends yet — add someone from Active users</li>';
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
          '</span><button type="button" class="friends-chat-btn" data-action="chat">Chat</button></li>'
        );
      })
      .join("");
  }

  function isFriend(uid) {
    return Boolean(friendsMap && friendsMap[uid]);
  }

  async function addFriend(peer) {
    if (!peer || !peer.uid || peer.uid === myUid()) return;
    const entry = {
      uid: peer.uid,
      name: peer.name || "User",
      signedIn: Boolean(peer.signedIn),
      since: Date.now(),
    };
    friendsMap[peer.uid] = entry;
    renderFriends();
    if (isSignedIn() && peer.signedIn) {
      try {
        await fbPut(FRIENDS_PATH + "/" + myUid() + "/" + peer.uid, entry);
        await fbPut(FRIENDS_PATH + "/" + peer.uid + "/" + myUid(), {
          uid: myUid(),
          name: myName(),
          signedIn: true,
          since: Date.now(),
        });
        showToast("You and " + peer.name + " are now friends.");
      } catch (e) {
        console.warn(e);
        showToast("Could not save friend. Check Firebase rules.");
      }
    } else {
      try {
        sessionStorage.setItem("krillion_guest_friends", JSON.stringify(friendsMap));
      } catch (_) {}
      showToast("Added " + peer.name + " (session only for guests).");
    }
    updateProfileFriendBtn();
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
      profileCard.style.top = Math.min(window.innerHeight - 140, r.bottom + 8) + "px";
      profileCard.style.left = Math.min(window.innerWidth - 240, Math.max(8, r.left)) + "px";
      profileCard.style.right = "auto";
    }
  }

  function closeProfile() {
    if (profileCard) profileCard.classList.add("hidden");
    profileTarget = null;
  }

  function updateProfileFriendBtn() {
    if (!profileFriendBtn || !profileTarget) return;
    if (isFriend(profileTarget.uid)) {
      profileFriendBtn.textContent = "Friends ✓";
      profileFriendBtn.disabled = true;
    } else {
      profileFriendBtn.textContent = "Add friend";
      profileFriendBtn.disabled = false;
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

  if (friendsBtn) {
    friendsBtn.addEventListener("click", function (e) {
      e.stopPropagation();
      if (!friendsPanel) return;
      if (friendsPanel.classList.contains("hidden")) {
        loadFriends();
        friendsPanel.classList.remove("hidden");
      } else {
        friendsPanel.classList.add("hidden");
      }
    });
  }

  if (friendsList) {
    friendsList.addEventListener("click", function (e) {
      var btn = e.target.closest("[data-action=chat]");
      var item = e.target.closest(".friends-item");
      if (!item) return;
      e.stopPropagation();
      var peer = {
        uid: item.dataset.uid,
        name: item.dataset.name,
        signedIn: item.dataset.signed === "1",
      };
      if (btn) {
        openChat(peer);
        if (friendsPanel) friendsPanel.classList.add("hidden");
      } else {
        openProfile(peer, item);
      }
    });
  }

  if (profileFriendBtn) {
    profileFriendBtn.addEventListener("click", function () {
      if (profileTarget) addFriend(profileTarget);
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
    }
  });

  loadFriends();
})();
