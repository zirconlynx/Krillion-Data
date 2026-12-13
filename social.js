"use strict";
(function () {
  var CORE = "https://raw.githubusercontent.com/zirconlynx/Krillion-Data/ee58609fec5f39fb8f487f0eeb7dec43b4f946b7/social.js";
  fetch(CORE, { cache: "no-store" })
    .then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.text();
    })
    .then(function (code) {
      (0, eval)(code);
    })
    .catch(function (err) {
      console.error("Failed to load social core:", err);
    });
})();
