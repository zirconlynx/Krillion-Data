"use strict";
(function () {
  var CHAT_KEY = "krillion_chat_size";
  var FRIENDS_KEY = "krillion_friends_size";
  var MIN_W = 260;
  var MIN_H = 220;
  var MAX_W = 720;
  var MAX_H = 800;

  function load(key) {
    try { return JSON.parse(localStorage.getItem(key) || "null"); } catch (e) { return null; }
  }
  function save(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
  }

  function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }

  function applyChatSize(el, size) {
    if (!el || !size) return;
    if (size.w) el.style.width = size.w + "px";
    if (size.h) el.style.height = size.h + "px";
  }

  function applyFriendsSize(unit, panel, size) {
    if (!unit || !panel || !size) return;
    if (size.w) {
      unit.style.width = size.w + "px";
      panel.style.width = "100%";
    }
    if (size.h) {
      panel.classList.add("user-sized");
      panel.style.height = size.h + "px";
      panel.style.maxHeight = "none";
    }
  }

  function bindResize(el, opts) {
    if (!el) return;
    var handles = el.querySelectorAll(".win-resize");
    handles.forEach(function (handle) {
      handle.addEventListener("pointerdown", function (e) {
        e.preventDefault();
        e.stopPropagation();
        var dir = handle.getAttribute("data-resize") || "";
        var startX = e.clientX;
        var startY = e.clientY;
        var rect = (opts.getRect ? opts.getRect() : el.getBoundingClientRect());
        var startW = rect.width;
        var startH = rect.height;
        var target = opts.target || el;
        target.classList.add("resizing");
        if (opts.onStart) opts.onStart();

        function onMove(ev) {
          var dx = ev.clientX - startX;
          var dy = ev.clientY - startY;
          var w = startW;
          var h = startH;
          if (dir.indexOf("e") !== -1) w = startW + dx;
          if (dir.indexOf("w") !== -1) w = startW - dx;
          if (dir.indexOf("n") !== -1) h = startH - dy;
          if (dir.indexOf("s") !== -1) h = startH + dy;
          w = clamp(w, opts.minW || MIN_W, opts.maxW || Math.min(MAX_W, window.innerWidth - 24));
          h = clamp(h, opts.minH || MIN_H, opts.maxH || Math.min(MAX_H, window.innerHeight - 80));
          opts.apply(w, h, dir, dx, dy);
        }
        function onUp() {
          target.classList.remove("resizing");
          document.removeEventListener("pointermove", onMove);
          document.removeEventListener("pointerup", onUp);
          if (opts.onEnd) opts.onEnd();
        }
        document.addEventListener("pointermove", onMove);
        document.addEventListener("pointerup", onUp);
        try { handle.setPointerCapture(e.pointerId); } catch (_) {}
      });
    });
  }

  function init() {
    var chat = document.getElementById("chatWindow");
    var unit = document.getElementById("friendsDockUnit");
    var panel = document.getElementById("chatListPanel");

    var chatSize = load(CHAT_KEY);
    applyChatSize(chat, chatSize);

    var friendsSize = load(FRIENDS_KEY);
    applyFriendsSize(unit, panel, friendsSize);

    bindResize(chat, {
      target: chat,
      minW: 280,
      minH: 240,
      apply: function (w, h) {
        chat.style.width = w + "px";
        chat.style.height = h + "px";
        save(CHAT_KEY, { w: Math.round(w), h: Math.round(h) });
      }
    });

    if (panel && unit) {
      bindResize(panel, {
        target: unit,
        minW: 220,
        minH: 180,
        getRect: function () {
          if (panel.hidden) return unit.getBoundingClientRect();
          return panel.getBoundingClientRect();
        },
        onStart: function () {
          unit.classList.add("resizing");
          panel.classList.add("user-sized");
        },
        onEnd: function () {
          unit.classList.remove("resizing");
        },
        apply: function (w, h, dir) {
          if (dir.indexOf("w") !== -1 || dir.indexOf("e") !== -1) {
            unit.style.width = w + "px";
          }
          if (dir.indexOf("n") !== -1 || dir.indexOf("s") !== -1) {
            panel.style.height = h + "px";
            panel.style.maxHeight = "none";
            panel.classList.add("user-sized");
          }
          var rect = panel.getBoundingClientRect();
          save(FRIENDS_KEY, {
            w: Math.round(unit.getBoundingClientRect().width),
            h: Math.round(rect.height)
          });
        }
      });
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
