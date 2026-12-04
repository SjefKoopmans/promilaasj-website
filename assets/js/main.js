(function () {
  "use strict";

  // ---------- Bezoekersteller: telt afspelen van muziek en video als gebeurtenis in GoatCounter ----------
  // Klikken op gewone links telt count.js zelf, via data-goatcounter-click in index.html.
  function slug(t) {
    return String(t).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  }
  function track(kind, title) {
    var gc = window.goatcounter;
    if (gc && gc.count) gc.count({ path: kind + "-" + slug(title), title: kind.charAt(0).toUpperCase() + kind.slice(1) + ": " + title, event: true });
  }

  // ---------- Mobiel menu ----------
  var toggle = document.querySelector(".nav-toggle");
  var menu = document.getElementById("menu");
  function setMenu(open) {
    toggle.setAttribute("aria-expanded", String(open));
    menu.classList.toggle("open", open);
  }
  toggle.addEventListener("click", function () {
    setMenu(toggle.getAttribute("aria-expanded") !== "true");
  });
  menu.addEventListener("click", function (e) {
    if (e.target.closest("a")) setMenu(false);
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") setMenu(false);
  });
  document.addEventListener("click", function (e) {
    if (!e.target.closest(".nav")) setMenu(false);
  });

  // ---------- Spotify: pas laden na een klik (sneller, geen tracking vooraf) ----------
  var SPOTIFY_ID = /^[A-Za-z0-9]{10,30}$/;
  document.querySelectorAll("[data-spotify]").forEach(function (card) {
    var id = card.getAttribute("data-spotify");
    if (!SPOTIFY_ID.test(id)) return;
    function load() {
      var cd = card.querySelector(".cd");
      if (!cd) return;
      var frame = document.createElement("iframe");
      frame.src = "https://open.spotify.com/embed/album/" + id;
      frame.title = (card.getAttribute("data-title") || "EP") + " op Spotify";
      frame.allow = "autoplay; clipboard-write; encrypted-media; fullscreen";
      cd.replaceWith(frame);
      var play = card.querySelector(".play");
      if (play) play.hidden = true;
      frame.focus();
      track("muziek", card.getAttribute("data-title") || id);
    }
    card.querySelectorAll(".cd, .play").forEach(function (el) {
      el.addEventListener("click", load);
    });
  });

  // ---------- Video: uitgelichte video + afspeellijst, YouTube pas na een klik ----------
  var YT_ID = /^[A-Za-z0-9_-]{11}$/;
  var feat = document.getElementById("feat");
  var featBtn = document.getElementById("feat-btn");
  var featImg = document.getElementById("feat-img");
  var featTitle = document.getElementById("feat-title");
  var items = Array.prototype.slice.call(document.querySelectorAll("#playlist [data-yt]"));
  var current = items[0];

  function mark(item) {
    items.forEach(function (i) { i.classList.toggle("is-active", i === item); });
    current = item;
  }
  function play(item) {
    var id = item.getAttribute("data-yt");
    if (!YT_ID.test(id)) return;
    mark(item);
    var title = item.getAttribute("data-title") || "Video van Promilaasj";
    var frame = feat.querySelector("iframe");
    var fresh = !frame;
    if (fresh) {
      frame = document.createElement("iframe");
      frame.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
    }
    frame.title = title;
    frame.src = "https://www.youtube-nocookie.com/embed/" + id + "?autoplay=1&rel=0";
    if (fresh) {
      featBtn.replaceWith(frame);
      feat.classList.add("playing");
    }
    featTitle.textContent = title;
    track("video", title);
  }
  if (feat && featBtn && items.length) {
    featBtn.addEventListener("click", function () { play(current); });
    items.forEach(function (item) {
      item.addEventListener("click", function (e) {
        e.preventDefault();
        var img = item.querySelector("img");
        if (!feat.classList.contains("playing") && img) {
          // nog niet aan het afspelen: alleen de uitgelichte video wisselen
          featImg.src = img.getAttribute("src");
          featTitle.textContent = item.getAttribute("data-title");
          featBtn.setAttribute("aria-label", "Speel video af: " + item.getAttribute("data-title"));
          mark(item);
        }
        play(item);
      });
    });
  }

  // ---------- Agenda: alleen toekomstige optredens, oplopend op datum ----------
  var list = document.getElementById("gigs");
  var empty = document.getElementById("gigs-empty");
  var MONTHS = ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];
  var DAYS = ["zo", "ma", "di", "wo", "do", "vr", "za"];
  var now = new Date();
  var today = now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0") + "-" + String(now.getDate()).padStart(2, "0");

  // Alleen echte https-links met een bestaande domeinnaam; een plaatshouder als "https://…" telt niet.
  function safeUrl(u) {
    return typeof u === "string" && /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+([/?#]\S*)?$/i.test(u) ? u : "";
  }
  // Ook 2026-02-30 is geen datum.
  function realDate(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
    var d = new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
    return d.getFullYear() === +s.slice(0, 4) && d.getMonth() === +s.slice(5, 7) - 1 && d.getDate() === +s.slice(8, 10) ? d : null;
  }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  // Route: Apple Kaarten op Apple-apparaten (iPadOS meldt zich als Macintosh), anders Google Maps.
  // Zonder venue en stad (besloten feesten) is er niets om naartoe te navigeren: geen link.
  var APPLE = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent);
  function routeQuery(g) {
    if (!g.venue && !g.city) return "";
    if (g.address) return g.address + ", " + [g.postal, g.city].filter(Boolean).join(" ");
    return [g.venue, g.city].filter(Boolean).join(", ");
  }
  function routeUrl(q) {
    return APPLE ? "https://maps.apple.com/?daddr=" + encodeURIComponent(q) : "https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(q);
  }

  var gigs = (window.GIGS || [])
    .filter(function (g) { return g && g.title && g.date >= today && realDate(g.date); })
    .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });

  // Per jaar een kaart; lange jaren tonen eerst een paar data en klappen de rest uit.
  // Hoeveel er dicht zichtbaar zijn regelt style.css: 3 op een telefoon, 5 vanaf 720 px.
  var SHOW_PHONE = 3, SHOW_WIDE = 5;
  if (list && gigs.length) {
    var years = [];
    gigs.forEach(function (g) {
      var y = realDate(g.date).getFullYear();
      if (!years.length || years[years.length - 1].year !== y) years.push({ year: y, gigs: [] });
      years[years.length - 1].gigs.push(g);
    });
    years.forEach(function (y) {
      var card = el("article", "year-card");
      var head = el("div", "year-head");
      head.append(el("h3", "tour-year", String(y.year)), el("span", "year-count", y.gigs.length + (y.gigs.length === 1 ? " datum" : " data")));

      var ul = el("ul", "year-list");
      ul.id = "tour-" + y.year;
      y.gigs.forEach(function (g) {
        var d = realDate(g.date);
        var li = el("li", "gig");

        var date = el("div", "gig-date");
        date.append(el("div", "num", String(d.getDate())), el("span", "chip", DAYS[d.getDay()] + " " + MONTHS[d.getMonth()]));

        var info = el("div", "gig-info");
        info.append(el("h4", "", g.title));
        var where = [g.venue, g.city].filter(Boolean).join(" · ");
        if (where) info.append(el("p", "", where));
        if (g.option) info.append(el("span", "option-badge", "Optie"));
        var url = safeUrl(g.url);
        if (url) {
          var a = el("a", "more-info");
          a.href = url;
          a.rel = "noopener";
          a.append(el("span", "", "Meer info"), el("span", "", " →"));
          info.append(a);
        }
        var query = g.title === "Besloten feest" ? "" : routeQuery(g);
        if (query) {
          var r = el("a", "route-link");
          var pin = document.createElementNS("http://www.w3.org/2000/svg", "svg");
          pin.setAttribute("class", "pin");
          pin.setAttribute("viewBox", "0 0 24 24");
          pin.setAttribute("width", "16");
          pin.setAttribute("height", "16");
          pin.setAttribute("aria-hidden", "true");
          pin.setAttribute("focusable", "false");
          var pinPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
          pinPath.setAttribute("fill", "currentColor");
          pinPath.setAttribute("d", "M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z");
          pin.append(pinPath);
          r.append(pin, el("span", "", "Route"));
          r.href = routeUrl(query);
          r.target = "_blank";
          r.rel = "noopener";
          r.setAttribute("data-route", "");
          r.setAttribute("aria-label", "Route naar " + (g.venue || g.city) + " (opent in een nieuw tabblad)");
          info.append(r);
        }
        li.append(date, info);
        ul.append(li);
      });
      card.append(head, ul);

      if (y.gigs.length > SHOW_PHONE) {
        // 4 of 5 data passen op een breed scherm al helemaal: daar geen knop
        if (y.gigs.length <= SHOW_WIDE) card.classList.add("fits-wide");
        var more = el("button", "year-more");
        var label = el("span", "", "");
        var arrow = el("span", "", "");
        more.type = "button";
        more.setAttribute("aria-controls", ul.id);
        more.append(label, arrow);
        var setOpen = function (open) {
          card.classList.toggle("open", open);
          more.setAttribute("aria-expanded", String(open));
          label.textContent = open ? "Minder tonen" : "Toon alle " + y.gigs.length + " data";
          arrow.textContent = open ? "↑" : "↓";
        };
        setOpen(false);
        more.addEventListener("click", function () { setOpen(!card.classList.contains("open")); });
        card.append(more);
      }
      list.append(card);
    });
    list.hidden = false;
    empty.hidden = true;
  }

  // ---------- Links: op een laptop openen externe links in een nieuw tabblad ----------
  // Laptop = scherm vanaf 980 px breed met een muis. Op telefoon en tablet blijft alles in hetzelfde tabblad.
  // Links binnen de pagina (#...), mailto: en tel: blijven zoals ze zijn; de video's in de afspeellijst spelen in de pagina.
  var NEW_TAB_NOTE = " (opent in een nieuw tabblad)";
  var laptop = window.matchMedia("(min-width: 980px) and (hover: hover)");
  function setNewTab(on) {
    document.querySelectorAll('a[href^="https://"]:not([data-yt]):not([data-route])').forEach(function (a) {
      var note = a.querySelector(".sr-note");
      if (on) {
        a.target = "_blank";
        if (!/\bnoopener\b/.test(a.rel)) a.rel = (a.rel + " noopener").trim();
        if (a.hasAttribute("aria-label")) {
          // alleen een icoon: de naam van de link krijgt de toelichting
          if (!a.hasAttribute("data-label")) a.setAttribute("data-label", a.getAttribute("aria-label"));
          a.setAttribute("aria-label", a.getAttribute("data-label") + NEW_TAB_NOTE);
        } else if (!note) {
          a.append(el("span", "sr-only sr-note", NEW_TAB_NOTE));
        }
      } else {
        a.removeAttribute("target");
        if (a.hasAttribute("data-label")) {
          a.setAttribute("aria-label", a.getAttribute("data-label"));
          a.removeAttribute("data-label");
        }
        if (note) note.remove();
      }
    });
  }
  setNewTab(laptop.matches);
  laptop.addEventListener("change", function (e) { setNewTab(e.matches); });

  // ---------- Jaartal in de footer ----------
  var year = document.getElementById("year");
  if (year) year.textContent = String(now.getFullYear());
})();
