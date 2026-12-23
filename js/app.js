/* Bylampa TV — remote-first launcher for Samsung Tizen televisions. */
(function () {
  "use strict";

  var STORAGE_KEY = "bylampatv_config_v1";
  var DEFAULTS = {
    lang: "en",
    startUrl: "https://bylampa.online/",
    torrentUrl: "",
    parser: "jac.red",
    autostart: 0
  };

  var cfg = loadConfig();
  var state = {
    screen: "boot",
    booting: true,
    cancelAutostart: false,
    focused: null,
    toastTimer: null,
    lastFocus: { home: null, sources: null, settings: null }
  };

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function loadConfig() {
    var out = {};
    var k;
    for (k in DEFAULTS) { if (DEFAULTS.hasOwnProperty(k)) out[k] = DEFAULTS[k]; }
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var saved = JSON.parse(raw);
        for (k in saved) {
          if (out.hasOwnProperty(k) && saved[k] !== null && saved[k] !== undefined) out[k] = saved[k];
        }
      }
    } catch (e) {}
    if (out.lang !== "ru" && out.lang !== "en") out.lang = detectLanguage();
    out.autostart = out.autostart ? 1 : 0;
    return out;
  }

  function saveConfig() {
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg)); } catch (e) {}
  }

  function detectLanguage() {
    var l = (navigator.language || navigator.userLanguage || "en").toLowerCase();
    return l.indexOf("ru") === 0 ? "ru" : "en";
  }

  function T(key) {
    var lang = cfg.lang === "ru" ? "ru" : "en";
    var table = window.BTV_I18N[lang] || window.BTV_I18N.en;
    return table[key] !== undefined ? table[key] : (window.BTV_I18N.en[key] || key);
  }

  // ------------------------------------------------------------------
  // language + form sync
  // ------------------------------------------------------------------
  function applyLanguage() {
    document.documentElement.lang = cfg.lang;
    document.title = T("title");
    $all("[data-i18n]").forEach(function (el) {
      var key = el.getAttribute("data-i18n");
      el.textContent = T(key);
    });
    $all("[data-i18n-html]").forEach(function (el) {
      var key = el.getAttribute("data-i18n-html");
      el.innerHTML = T(key);
    });
    var bootTag = $("#boot-tag");
    if (bootTag) bootTag.textContent = T("bootTag");
    updateSegments();
  }

  function updateSegments() {
    $all("[data-lang]").forEach(function (btn) {
      btn.classList.toggle("selected", btn.getAttribute("data-lang") === cfg.lang);
    });
    $all("[data-auto]").forEach(function (btn) {
      btn.classList.toggle("selected", (btn.getAttribute("data-auto") === "1" ? 1 : 0) === cfg.autostart);
    });
  }

  function fillInputs() {
    var ts = $("#ts-url");
    var parser = $("#parser-url");
    var start = $("#start-url");
    if (ts && document.activeElement !== ts) ts.value = cfg.torrentUrl || "";
    if (parser && document.activeElement !== parser) parser.value = cfg.parser || "jac.red";
    if (start && document.activeElement !== start) start.value = cfg.startUrl || DEFAULTS.startUrl;
  }

  function normalizeUrl(value, fallback) {
    var v = String(value || "").replace(/^\s+|\s+$/g, "");
    if (!v) return fallback || "";
    if (!/^https?:\/\//i.test(v)) v = "https://" + v;
    return v;
  }

  function saveInputs(showMessages) {
    var start = $("#start-url");
    var ts = $("#ts-url");
    var parser = $("#parser-url");
    if (start) cfg.startUrl = normalizeUrl(start.value, DEFAULTS.startUrl);
    if (ts) {
      var tv = normalizeUrl(ts.value, "");
      cfg.torrentUrl = tv ? tv.replace(/\/+$/g, "") : "";
    }
    if (parser) {
      var pv = String(parser.value || "").replace(/^\s+|\s+$/g, "").replace(/^https?:\/\//i, "").replace(/\/+$/g, "");
      cfg.parser = pv || "jac.red";
    }
    saveConfig();
    applyLanguage();
    fillInputs();
    return true;
  }

  // ------------------------------------------------------------------
  // focus engine (geometric, remote-friendly)
  // ------------------------------------------------------------------
  function isVisible(el) {
    if (!el) return false;
    return !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
  }

  function focusables() {
    return $all(".screen.active .focusable").filter(isVisible);
  }

  function center(el) {
    var r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, r: r, w: r.width, h: r.height };
  }

  function setFocus(el) {
    if (!el) return;
    var prev = state.focused;
    if (prev && prev !== el) {
      prev.classList.remove("focused");
      if (prev.tagName === "INPUT" && document.activeElement === prev) prev.blur();
    }
    state.focused = el;
    el.classList.add("focused");
    if (el.tagName === "INPUT") {
      try { el.focus(); } catch (e) {}
    }
    state.lastFocus[state.screen] = el;
  }

  function focusSelector(selector, fallbackIndex) {
    var list = focusables();
    if (!list.length) return;
    var el = selector ? $(selector) : null;
    if (!el || list.indexOf(el) < 0) el = list[fallbackIndex || 0];
    setFocus(el);
  }

  function moveFocus(keyCode) {
    var list = focusables();
    if (!list.length) return;
    var cur = state.focused && list.indexOf(state.focused) >= 0 ? state.focused : null;
    if (!cur) { setFocus(list[0]); return; }
    var a = center(cur);
    var best = null, bestScore = Infinity;
    var i, c, b, dx, dy, primary, secondary, score;
    for (i = 0; i < list.length; i++) {
      c = list[i];
      if (c === cur) continue;
      b = center(c);
      dx = b.x - a.x;
      dy = b.y - a.y;
      if (keyCode === 37) {            // left
        if (dx > -8) continue;
        primary = -dx; secondary = Math.abs(dy);
      } else if (keyCode === 39) {     // right
        if (dx < 8) continue;
        primary = dx; secondary = Math.abs(dy);
      } else if (keyCode === 38) {     // up
        if (dy > -8) continue;
        primary = -dy; secondary = Math.abs(dx);
      } else {                         // down
        if (dy < 8) continue;
        primary = dy; secondary = Math.abs(dx);
      }
      // Prefer candidates aligned on the secondary axis.
      var overlap = (keyCode === 37 || keyCode === 39)
        ? Math.max(0, Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top))
        : Math.max(0, Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left));
      score = primary + secondary * 2.3 - Math.min(overlap, 80) * 1.5;
      if (score < bestScore) { bestScore = score; best = c; }
    }
    if (best) {
      setFocus(best);
    } else {
      // Wrap to the far element in the opposite direction for vertical lists.
      var wrapped = null, extreme = (keyCode === 37 || keyCode === 38) ? -Infinity : Infinity;
      for (i = 0; i < list.length; i++) {
        c = list[i];
        if (c === cur) continue;
        b = center(c);
        var val = (keyCode === 37 || keyCode === 39) ? b.x : b.y;
        if (keyCode === 37 || keyCode === 38) { if (val > extreme) { extreme = val; wrapped = c; } }
        else { if (val < extreme) { extreme = val; wrapped = c; } }
      }
      if (wrapped) setFocus(wrapped);
    }
  }

  // ------------------------------------------------------------------
  // screens
  // ------------------------------------------------------------------
  function showScreen(name, focusSel) {
    var i, screens = $all(".screen");
    for (i = 0; i < screens.length; i++) screens[i].classList.remove("active");
    var target = $("#screen-" + name);
    if (target) target.classList.add("active");
    if (state.focused) {
      state.focused.classList.remove("focused");
      if (state.focused.tagName === "INPUT" && document.activeElement === state.focused) state.focused.blur();
    }
    state.focused = null;
    state.screen = name;
    fillInputs();
    updateSegments();
    var tsRes = $("#ts-result");
    if (tsRes) { tsRes.textContent = ""; tsRes.className = "test-result"; }
    window.setTimeout(function () {
      if (state.screen !== name) return;
      focusSelector(focusSel, 0);
    }, 70);
  }

  function goBack() {
    if (state.screen === "home" || state.screen === "boot") {
      exitApp();
      return;
    }
    if (state.screen === "sources") showScreen("home", '[data-action="sources"]');
    else showScreen("home", '[data-action="settings"]');
  }

  function exitApp() {
    try {
      if (window.tizen && window.tizen.application && window.tizen.application.getCurrentApplication) {
        window.tizen.application.getCurrentApplication().exit();
        return;
      }
    } catch (e) {}
    showToast(T("goodbye"), "");
  }

  function showToast(text, tone) {
    var el = $("#toast");
    if (!el) return;
    el.textContent = text;
    el.className = "toast show" + (tone ? " " + tone : "");
    if (state.toastTimer) window.clearTimeout(state.toastTimer);
    state.toastTimer = window.setTimeout(function () { el.className = "toast"; }, 3000);
  }

  // ------------------------------------------------------------------
  // actions
  // ------------------------------------------------------------------
  function launchBylampa() {
    saveInputs();
    showToast(T("opening"), "ok");
    window.setTimeout(function () { window.location.href = cfg.startUrl; }, 380);
  }

  function testTorrServer() {
    var input = $("#ts-url");
    var result = $("#ts-result");
    if (!input || !result) return;
    var base = normalizeUrl(input.value, "");
    if (!base) {
      result.textContent = T("tsEmpty");
      result.className = "test-result bad";
      return;
    }
    base = base.replace(/\/+$/g, "");
    result.textContent = T("tsTesting");
    result.className = "test-result";
    if (window.fetch) {
      var finished = false;
      var timer = window.setTimeout(function () {
        if (!finished) { finished = true; result.textContent = T("tsBad"); result.className = "test-result bad"; }
      }, 3600);
      window.fetch(base + "/echo", { mode: "no-cors", cache: "no-store" }).then(function () {
        if (finished) return;
        finished = true;
        window.clearTimeout(timer);
        result.textContent = T("tsOk");
        result.className = "test-result ok";
      })["catch"](function () {
        if (finished) return;
        finished = true;
        window.clearTimeout(timer);
        result.textContent = T("tsBad");
        result.className = "test-result bad";
      });
    } else {
      result.textContent = T("tsBad");
      result.className = "test-result bad";
    }
  }

  function activate(el) {
    if (!el) return;
    var action = el.getAttribute("data-action");
    if (action === "open") { launchBylampa(); return; }
    if (action === "sources") { showScreen("sources", "#ts-url"); return; }
    if (action === "settings") { showScreen("settings", "#start-url"); return; }
    if (action === "back") { goBack(); return; }
    if (action === "lang-en" || action === "lang-ru") {
      cfg.lang = action === "lang-ru" ? "ru" : "en";
      saveConfig();
      applyLanguage();
      setFocus(el);
      showToast(cfg.lang === "ru" ? "Язык: русский." : "Language: English.", "ok");
      return;
    }
    if (action === "auto-on" || action === "auto-off") {
      cfg.autostart = action === "auto-on" ? 1 : 0;
      saveConfig();
      updateSegments();
      setFocus(el);
      return;
    }
    if (action === "test-ts") { testTorrServer(); return; }
    if (action === "save-open") { launchBylampa(); return; }
    if (action === "save-settings") {
      saveInputs();
      showToast(T("saved"), "ok");
      setFocus(el);
      return;
    }
  }

  // ------------------------------------------------------------------
  // input events
  // ------------------------------------------------------------------
  function onKeyDown(e) {
    var k = e.keyCode || e.which;
    if (state.booting) {
      if (k === 10009 || k === 27) state.cancelAutostart = true;
      return;
    }
    if (k === 37 || k === 38 || k === 39 || k === 40) {
      var ae = document.activeElement;
      if (ae && ae.tagName === "INPUT" && (k === 37 || k === 39)) return; // caret movement
      e.preventDefault();
      moveFocus(k);
      return;
    }
    if (k === 13) {
      var active = document.activeElement;
      if (active && active.tagName === "INPUT") return; // let the TV open its keyboard / confirm
      if (state.focused) {
        e.preventDefault();
        activate(state.focused);
      }
      return;
    }
    if (k === 10009 || k === 27 || k === 8 || k === 461) {
      var a2 = document.activeElement;
      if (a2 && a2.tagName === "INPUT") {
        e.preventDefault();
        a2.blur();
        if (state.focused) setFocus(state.focused);
        return;
      }
      e.preventDefault();
      goBack();
    }
  }

  function onPointerFocus(el) {
    if (state.booting) return;
    if (state.focused && state.focused !== el) state.focused.classList.remove("focused");
    state.focused = el;
    el.classList.add("focused");
  }

  function bindEvents() {
    document.addEventListener("keydown", onKeyDown, false);

    document.addEventListener("click", function (e) {
      var t = e.target;
      while (t && t !== document && !(t.classList && t.classList.contains("focusable"))) t = t.parentNode;
      if (!t || t === document) return;
      onPointerFocus(t);
      if (t.tagName === "INPUT") {
        window.setTimeout(function () { try { t.focus(); } catch (err) {} }, 20);
        return;
      }
      if (t.hasAttribute("data-action")) activate(t);
    }, false);

    document.addEventListener("focusin", function (e) {
      var t = e.target;
      if (t && t.classList && t.classList.contains("focusable") && !state.booting) onPointerFocus(t);
    }, true);
  }

  function registerTizenKeys() {
    try {
      if (window.tizen && window.tizen.tvinputdevice && window.tizen.tvinputdevice.registerKey) {
        var keys = ["MediaPlay", "MediaPause", "MediaStop", "MediaFastForward", "MediaRewind", "Info", "ColorF0Red", "ColorF1Green", "ColorF2Yellow", "ColorF3Blue"];
        for (var i = 0; i < keys.length; i++) {
          try { window.tizen.tvinputdevice.registerKey(keys[i]); } catch (err) {}
        }
      }
    } catch (e) {}
  }

  // ------------------------------------------------------------------
  // boot
  // ------------------------------------------------------------------
  function boot() {
    applyLanguage();
    fillInputs();
    bindEvents();
    registerTizenKeys();
    var delay = 1150;
    window.setTimeout(function () {
      state.booting = false;
      var bootEl = $("#boot");
      var appEl = $("#app");
      if (bootEl) bootEl.className = "boot hidden";
      if (appEl) appEl.className = "app ready";
      if (cfg.autostart === 1 && !state.cancelAutostart) {
        launchBylampa();
      } else {
        showScreen("home", '[data-action="open"]');
      }
    }, delay);
  }

  window.__BTV = {
    state: state,
    cfg: cfg,
    showScreen: showScreen,
    activate: activate,
    saveConfig: saveConfig,
    saveInputs: saveInputs
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot, false);
  else boot();
})();
