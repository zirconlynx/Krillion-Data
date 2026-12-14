"use strict";
(function () {
  function loadJson(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key) || JSON.stringify(fallback)); } catch { return fallback; }
  }
  function saveJson(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (_) {}
  }

  var chatSettings = loadJson("krillion_chat_settings", { readReceipts: true, chatFilter: true });
  var siteSettings = loadJson("krillion_site_settings", { showAds: true });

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
    if (title) title.textContent = tab === "ads" ? "Ads" : "Chat";
  }

  function openSettings() {
    var overlay = document.getElementById("settingsOverlay");
    if (!overlay) return;
    applyToggleUI(document.getElementById("toggleReadReceipts"), chatSettings.readReceipts !== false);
    applyToggleUI(document.getElementById("toggleChatFilter"), chatSettings.chatFilter !== false);
    applyToggleUI(document.getElementById("toggleShowAds"), siteSettings.showAds !== false);
    setSettingsTab("chat");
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
