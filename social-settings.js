"use strict";
(function () {
  var FIREBASE_DB_URL = "https://project-f51d8-default-rtdb.firebaseio.com";
  var NAMES_PATH = "displayNames";

  function loadJson(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key) || JSON.stringify(fallback)); } catch { return fallback; }
  }
  function saveJson(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (_) {}
  }
  function loadUser() {
    try { return JSON.parse(localStorage.getItem("krillion_user") || "null"); } catch { return null; }
  }
  function saveUser(user) {
    try {
      if (user) localStorage.setItem("krillion_user", JSON.stringify(user));
      else localStorage.removeItem("krillion_user");
    } catch (_) {}
  }

  function myUidFromUser(u) {
    if (!u || !u.email) return "";
    return "u_" + String(u.email).toLowerCase().replace(/[^a-z0-9]/g, "_").slice(0, 48);
  }

  function normalizeName(name) {
    return String(name || "").trim().toLowerCase().replace(/\s+/g, " ").slice(0, 32);
  }

  function nameKey(name) {
    return normalizeName(name).replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 48) || "user";
  }

  function fbUrl(path) {
    return FIREBASE_DB_URL + "/" + path + ".json";
  }

  async function fbGet(path) {
    var res = await fetch(fbUrl(path), { cache: "no-store" });
    if (!res.ok) throw new Error("get " + res.status);
    return res.json();
  }

  async function fbPut(path, data) {
    var res = await fetch(fbUrl(path), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data)
    });
    if (!res.ok) throw new Error("put " + res.status);
    return res.json();
  }

  async function fbDelete(path) {
    await fetch(fbUrl(path), { method: "DELETE", keepalive: true });
  }

  var chatSettings = loadJson("krillion_chat_settings", { readReceipts: true, chatFilter: true });
  var siteSettings = loadJson("krillion_site_settings", { showAds: true });
  var pendingPicture = null;

  var FILTER_WORDS = ["fuck","fucking","fucker","shit","bitch","asshole","bastard","dick","cock","pussy","cunt","whore","slut","nigger","nigga","faggot","fag","retard","retarded","rape","rapist","motherfucker","mf","stfu"];
  function filterChatText(text) {
    if (!chatSettings.chatFilter || !text) return text;
    var out = String(text);
    FILTER_WORDS.forEach(function (w) {
      try {
        var re = new RegExp("\\b" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b", "gi");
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

  function applyAdsVisibility() {
    var show = siteSettings.showAds !== false;
    document.documentElement.classList.toggle("ads-off", !show);
    document.body.classList.toggle("ads-off", !show);
  }

  function setProfileStatus(msg, isError) {
    var el = document.getElementById("settingsProfileStatus");
    if (!el) return;
    el.textContent = msg || "";
    el.classList.toggle("error", !!isError);
  }

  function showAvatarPreview(url) {
    var img = document.getElementById("settingsAvatarPreview");
    var fb = document.getElementById("settingsAvatarFallback");
    if (!img || !fb) return;
    if (url) {
      img.src = url;
      img.classList.add("show");
      fb.classList.add("hidden");
    } else {
      img.removeAttribute("src");
      img.classList.remove("show");
      fb.classList.remove("hidden");
      var u = loadUser();
      var letter = ((u && (u.name || u.email)) || "?").charAt(0).toUpperCase();
      fb.textContent = letter;
    }
  }

  function ensureOriginalPicture(u) {
    if (!u) return u;
    if (u.originalPicture === undefined || u.originalPicture === null) {
      u.originalPicture = u.picture || "";
      try { saveUser(u); } catch (_) {}
    }
    return u;
  }

  function fillProfileForm() {
    var u = ensureOriginalPicture(loadUser());
    var nameInput = document.getElementById("settingsUsername");
    var urlInput = document.getElementById("settingsAvatarUrl");
    var resetBtn = document.getElementById("settingsAvatarReset");
    pendingPicture = null;
    if (nameInput) nameInput.value = (u && u.name) || "";
    if (urlInput) urlInput.value = "";
    showAvatarPreview(u && u.picture ? u.picture : "");
    if (resetBtn) {
      var hasOriginal = !!(u && u.originalPicture);
      resetBtn.disabled = !hasOriginal;
      resetBtn.title = hasOriginal
        ? "Restore the photo from when you signed up / signed in with Google"
        : "No original photo on file";
    }
    setProfileStatus("");
  }

  function setSettingsTab(tab) {
    document.querySelectorAll(".settings-nav-item").forEach(function (btn) {
      var active = btn.getAttribute("data-settings-tab") === tab;
      btn.classList.toggle("active", active);
    });
    document.querySelectorAll(".settings-body").forEach(function (panel) {
      var match = panel.getAttribute("data-settings-panel") === tab;
      panel.classList.toggle("hidden", !match);
    });
    var title = document.getElementById("settingsTitle");
    if (title) {
      title.textContent = tab === "ads" ? "Ads" : tab === "profile" ? "Profile" : "Chat";
    }
    if (tab === "profile") fillProfileForm();
  }

  function openSettings() {
    var overlay = document.getElementById("settingsOverlay");
    if (!overlay) return;
    applyToggleUI(document.getElementById("toggleReadReceipts"), chatSettings.readReceipts !== false);
    applyToggleUI(document.getElementById("toggleChatFilter"), chatSettings.chatFilter !== false);
    applyToggleUI(document.getElementById("toggleShowAds"), siteSettings.showAds !== false);
    setSettingsTab("profile");
    overlay.classList.remove("hidden");
    overlay.setAttribute("aria-hidden", "false");
  }

  function closeSettings() {
    var overlay = document.getElementById("settingsOverlay");
    if (!overlay) return;
    overlay.classList.add("hidden");
    overlay.setAttribute("aria-hidden", "true");
  }

  function resizeImageFile(file, maxSide, quality, cb) {
    var reader = new FileReader();
    reader.onload = function () {
      var img = new Image();
      img.onload = function () {
        var w = img.width;
        var h = img.height;
        var scale = Math.min(1, maxSide / Math.max(w, h));
        var cw = Math.max(1, Math.round(w * scale));
        var ch = Math.max(1, Math.round(h * scale));
        var canvas = document.createElement("canvas");
        canvas.width = cw;
        canvas.height = ch;
        var ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, cw, ch);
        cb(null, canvas.toDataURL("image/jpeg", quality));
      };
      img.onerror = function () { cb(new Error("bad image")); };
      img.src = reader.result;
    };
    reader.onerror = function () { cb(new Error("read failed")); };
    reader.readAsDataURL(file);
  }

  async function claimDisplayName(uid, displayName, previousName) {
    var key = nameKey(displayName);
    var path = NAMES_PATH + "/" + key;
    var existing = null;
    try {
      existing = await fbGet(path);
    } catch (_) {
      existing = null;
    }
    if (existing && existing.uid && existing.uid !== uid) {
      var err = new Error("taken");
      err.code = "taken";
      throw err;
    }
    await fbPut(path, {
      uid: uid,
      name: displayName.trim().slice(0, 32),
      ts: Date.now()
    });
    if (previousName) {
      var prevKey = nameKey(previousName);
      if (prevKey && prevKey !== key) {
        try {
          var prev = await fbGet(NAMES_PATH + "/" + prevKey);
          if (prev && prev.uid === uid) await fbDelete(NAMES_PATH + "/" + prevKey);
        } catch (_) {}
      }
    }
  }

  async function saveProfile() {
    var u = ensureOriginalPicture(loadUser());
    if (!u || !u.email) {
      setProfileStatus("Sign in to edit your profile.", true);
      return;
    }
    var nameInput = document.getElementById("settingsUsername");
    var urlInput = document.getElementById("settingsAvatarUrl");
    var name = (nameInput && nameInput.value || "").trim();
    if (!name) {
      setProfileStatus("Display name can’t be empty.", true);
      return;
    }
    if (name.length > 32) {
      setProfileStatus("Name must be 32 characters or less.", true);
      return;
    }
    if (name.length < 2) {
      setProfileStatus("Name must be at least 2 characters.", true);
      return;
    }

    var previousName = u.name || "";
    var uid = myUidFromUser(u);
    setProfileStatus("Checking name…");

    try {
      if (normalizeName(name) !== normalizeName(previousName)) {
        await claimDisplayName(uid, name, previousName);
      }
    } catch (err) {
      if (err && err.code === "taken") {
        setProfileStatus("That display name is already taken.", true);
        return;
      }
      setProfileStatus("Could not verify name. Try again.", true);
      return;
    }

    u.name = name;
    var url = (urlInput && urlInput.value || "").trim();
    if (pendingPicture !== null) {
      u.picture = pendingPicture || "";
    } else if (url) {
      if (!/^https?:\/\//i.test(url)) {
        setProfileStatus("Photo URL must start with http:// or https://", true);
        return;
      }
      u.picture = url;
    }

    try {
      saveUser(u);
    } catch (err) {
      setProfileStatus("Could not save (image may be too large).", true);
      return;
    }
    if (typeof window.renderAuthUI === "function") window.renderAuthUI();
    pendingPicture = null;
    if (urlInput) urlInput.value = "";
    showAvatarPreview(u.picture || "");
    setProfileStatus("Profile saved.");
  }

  window.openKrillionSettings = openSettings;
  window.krillionFilterChatText = filterChatText;

  function bind() {
    applyAdsVisibility();

    var settingsOverlay = document.getElementById("settingsOverlay");
    var settingsCloseBtn = document.getElementById("settingsCloseBtn");
    if (settingsCloseBtn) settingsCloseBtn.addEventListener("click", closeSettings);
    if (settingsOverlay) {
      settingsOverlay.addEventListener("click", function (e) {
        if (e.target === settingsOverlay) closeSettings();
      });
    }

    document.querySelectorAll(".settings-nav-item").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var tab = btn.getAttribute("data-settings-tab");
        if (tab) setSettingsTab(tab);
      });
    });

    document.querySelectorAll(".settings-toggle").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var key = btn.dataset.setting;
        var group = btn.dataset.settingsGroup || "chat";
        if (!key) return;
        if (group === "site") {
          var on = siteSettings[key] !== false;
          siteSettings[key] = !on;
          applyToggleUI(btn, siteSettings[key]);
          saveJson("krillion_site_settings", siteSettings);
          if (key === "showAds") applyAdsVisibility();
        } else {
          var currentlyOn = chatSettings[key] !== false;
          chatSettings[key] = !currentlyOn;
          applyToggleUI(btn, chatSettings[key]);
          saveJson("krillion_chat_settings", chatSettings);
        }
      });
    });

    var fileInput = document.getElementById("settingsAvatarFile");
    if (fileInput) {
      fileInput.addEventListener("change", function () {
        var file = fileInput.files && fileInput.files[0];
        fileInput.value = "";
        if (!file) return;
        if (!file.type || file.type.indexOf("image/") !== 0) {
          setProfileStatus("Please choose an image file.", true);
          return;
        }
        if (file.size > 5 * 1024 * 1024) {
          setProfileStatus("Image is too large (max 5MB before resize).", true);
          return;
        }
        setProfileStatus("Processing image…");
        resizeImageFile(file, 256, 0.85, function (err, dataUrl) {
          if (err) {
            setProfileStatus("Could not read that image.", true);
            return;
          }
          if (dataUrl.length > 900000) {
            setProfileStatus("Image is still too large after resize.", true);
            return;
          }
          pendingPicture = dataUrl;
          showAvatarPreview(dataUrl);
          setProfileStatus("Photo ready — click Save profile.");
        });
      });
    }

    var removeBtn = document.getElementById("settingsAvatarRemove");
    if (removeBtn) {
      removeBtn.addEventListener("click", function () {
        pendingPicture = "";
        var urlInput = document.getElementById("settingsAvatarUrl");
        if (urlInput) urlInput.value = "";
        showAvatarPreview("");
        setProfileStatus("Photo will be removed when you save.");
      });
    }

    var resetBtn = document.getElementById("settingsAvatarReset");
    if (resetBtn) {
      resetBtn.addEventListener("click", function () {
        var u = ensureOriginalPicture(loadUser());
        if (!u || !u.originalPicture) {
          setProfileStatus("No original photo to restore.", true);
          return;
        }
        pendingPicture = u.originalPicture;
        var urlInput = document.getElementById("settingsAvatarUrl");
        if (urlInput) urlInput.value = "";
        showAvatarPreview(u.originalPicture);
        setProfileStatus("Original photo ready — click Save profile.");
      });
    }

    var saveBtn = document.getElementById("settingsProfileSave");
    if (saveBtn) saveBtn.addEventListener("click", function () { saveProfile(); });

    try { ensureOriginalPicture(loadUser()); } catch (_) {}

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        var so = document.getElementById("settingsOverlay");
        if (so && !so.classList.contains("hidden")) closeSettings();
      }
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind);
  else bind();

  function scrubBubbles() {
    if (!chatSettings.chatFilter) return;
    document.querySelectorAll(".chat-bubble-text").forEach(function (el) {
      if (el.dataset.filtered === "1") return;
      var original = el.textContent || "";
      var next = filterChatText(original);
      if (next !== original) {
        el.textContent = next;
        el.dataset.filtered = "1";
      }
    });
  }
  setInterval(scrubBubbles, 800);
})();
