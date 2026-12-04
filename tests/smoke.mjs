// Rooktest voor de site: starten met `npm test` (na `npm install`).
// Gebruikt de geïnstalleerde Edge of Chrome; kies een ander met BROWSER_CHANNEL=chrome.
import http from "node:http";
import { readFile, stat, rm } from "node:fs/promises";
import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, extname, join, normalize } from "node:path";
import { chromium } from "playwright-core";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".webp": "image/webp", ".jpg": "image/jpeg", ".png": "image/png", ".woff2": "font/woff2", ".mp4": "video/mp4" };

const server = http.createServer(async (req, res) => {
  try {
    let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (p.endsWith("/")) p += "index.html";
    const file = normalize(join(ROOT, p));
    if (!file.startsWith(ROOT)) throw new Error("outside root");
    const s = await stat(file);
    res.writeHead(200, { "content-type": TYPES[extname(file)] || "application/octet-stream", "content-length": s.size, "accept-ranges": "bytes" });
    res.end(await readFile(file));
  } catch {
    res.writeHead(404); res.end("not found");
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const BASE = `http://127.0.0.1:${server.address().port}/`;

let failures = 0;
function check(ok, label, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${!ok && detail ? "  → " + detail : ""}`);
  if (!ok) failures++;
}

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || (process.platform === "win32" ? "msedge" : "chrome") });

async function open(viewport, gigsOverride) {
  const ctx = await browser.newContext({ viewport, isMobile: viewport.width < 600, hasTouch: viewport.width < 600 });
  const page = await ctx.newPage();
  const problems = [];
  page.on("console", (m) => { if (m.type() === "error") problems.push("console: " + m.text()); });
  page.on("pageerror", (e) => problems.push("pageerror: " + e.message));
  page.on("response", (r) => { if (r.status() >= 400) problems.push(`${r.status()} ${r.url()}`); });
  if (gigsOverride) await page.route("**/assets/js/gigs.js", (r) => r.fulfill({ contentType: "text/javascript", body: gigsOverride }));
  await page.goto(BASE, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  return { ctx, page, problems };
}

// 1. Structuur en volgorde van de secties
{
  const { ctx, page, problems } = await open({ width: 1440, height: 900 });
  const ids = await page.$$eval("main > section", (s) => s.map((e) => e.id));
  check(JSON.stringify(ids) === JSON.stringify(["top", "over-ons", "tour", "muziek", "video", "boeken"]), "secties in de afgesproken volgorde", ids.join(", "));
  check((await page.textContent("h1")).replace(/\s+/g, " ").trim() === "Zin in Dich", "h1 is 'Zin in Dich'");
  check((await page.locator("text=Opgelet!").count()) > 0, "OPGELET-aankondiging staat bovenaan");

  // scroll door de hele pagina zodat lazy afbeeldingen laden, controleer dan of ze echt bestaan
  await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 500) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 70)); } });
  await page.waitForFunction(() => [...document.images].every((i) => i.complete), null, { timeout: 10000 }).catch(() => {});
  const broken = await page.$$eval("img", (imgs) => imgs.filter((i) => !(i.complete && i.naturalWidth > 0)).map((i) => i.getAttribute("src")));
  check(broken.length === 0, "alle afbeeldingen laden (geen lege of kapotte bestanden)", broken.join(", "));
  check(problems.length === 0, "geen console-fouten, CSP-meldingen of 404's", problems.slice(0, 3).join(" | "));
  await ctx.close();
}

// 2. Geen horizontaal scrollen op computer, tablet en smalle telefoons
for (const w of [1440, 900, 390, 320]) {
  const { ctx, page } = await open({ width: w, height: 800 });
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(over <= 0, `geen horizontaal scrollen bij ${w}px`, `${over}px te breed`);
  // niets mag buiten zijn eigen kaart of sectie steken (bijv. een afgeknipte kop)
  const clipped = await page.evaluate(() => {
    const out = [];
    document.querySelectorAll(".book h2, .book .book-lede, .contact p, .gig h4, .rel h3, .lp h1 .line").forEach((el) => {
      const range = document.createRange(); range.selectNodeContents(el);
      const r = range.getBoundingClientRect(); const box = el.closest(".book, .contact > div, .gig, .rel, .lp-copy");
      if (box && r.right > box.getBoundingClientRect().right + 1) out.push(el.className || el.tagName);
    });
    return out;
  });
  check(clipped.length === 0, `geen tekst buiten de kaart bij ${w}px`, clipped.join(", "));
  const logo = await page.evaluate(() => { const l = document.querySelector(".site-logo").getBoundingClientRect(), n = document.querySelector(".nav").getBoundingClientRect(); return { gap: n.left - l.right, right: document.documentElement.clientWidth - n.right }; });
  check(logo.gap >= 4 && logo.right >= 4, `logo linksboven valt niet over het menu bij ${w}px`, JSON.stringify(logo));
  await ctx.close();
}

// 3. Agenda: sorteren, verlopen optredens verbergen, veilig tonen
{
  const data = `window.GIGS=[
    {date:"2999-11-11",title:"11e van de 11e <b>x</b>",venue:"Markt",city:"Roermond",url:"https://example.com/kaarten"},
    {date:"2000-01-01",title:"Al geweest",city:"Nergens"},
    {date:"2999-02-03",title:"Vastelaovend",city:"Sittard",url:"https://…"},
    {date:"2999-02-30",title:"Bestaat niet"},
    {date:"2999-03-04",title:"Javascript-link",url:"javascript:alert(1)"},
    {date:"3000-01-05",title:"Nieuw jaar optie",option:true}];`;
  const { ctx, page } = await open({ width: 1200, height: 800 }, data);
  const titles = await page.$$eval("#gigs .gig h4", (n) => n.map((e) => e.textContent));
  check(JSON.stringify(titles) === JSON.stringify(["Vastelaovend", "Javascript-link", "11e van de 11e <b>x</b>", "Nieuw jaar optie"]), "agenda: gesorteerd, verleden en onmogelijke datums weg", JSON.stringify(titles));
  const links = await page.$$eval("#gigs a.more-info", (n) => n.map((e) => e.href));
  check(JSON.stringify(links) === JSON.stringify(["https://example.com/kaarten"]), "agenda: alleen echte https-links (plaatshouder '…' en javascript: genegeerd)", JSON.stringify(links));
  check((await page.getAttribute("#gigs a.more-info", "target")) === "_blank", "agenda: 'Meer info' opent op een laptop in een nieuw tabblad");
  check((await page.$$("#gigs .gig b")).length === 0, "agenda: tekst wordt niet als HTML geïnterpreteerd");
  check(await page.isHidden("#gigs-empty"), "agenda: lege melding verborgen zodra er optredens zijn");
  const years = await page.$$eval("#gigs .tour-year", (n) => n.map((e) => e.textContent));
  check(JSON.stringify(years) === JSON.stringify(["2999", "3000"]), "agenda: een jaarkop per jaar, in volgorde", JSON.stringify(years));
  const optionTitles = await page.$$eval("#gigs .gig", (n) => n.filter((e) => e.querySelector(".option-badge")).map((e) => e.querySelector("h4").textContent));
  check(JSON.stringify(optionTitles) === JSON.stringify(["Nieuw jaar optie"]), "agenda: 'Optie'-label alleen bij option:true", JSON.stringify(optionTitles));
  await ctx.close();

  const many = await open({ width: 390, height: 800 }, "window.GIGS=[" + [1, 2, 3, 4, 5, 6, 7].map((d) => `{date:"2999-01-0${d}",title:"Optreden ${d}"}`).join(",") + "];");
  const visible = () => many.page.$$eval("#gigs .gig", (n) => n.filter((e) => e.offsetParent).length);
  check((await visible()) === 3, "agenda: telefoon toont eerst 3 data per jaar", String(await visible()));
  await many.page.setViewportSize({ width: 1200, height: 800 });
  check((await visible()) === 5, "agenda: laptop toont eerst 5 data per jaar", String(await visible()));
  await many.page.click("#gigs .year-more");
  check((await visible()) === 7 && (await many.page.getAttribute("#gigs .year-more", "aria-expanded")) === "true", "agenda: 'Toon alle' klapt de rest van het jaar uit");
  await many.ctx.close();

  const five = await open({ width: 1200, height: 800 }, "window.GIGS=[" + [1, 2, 3, 4].map((d) => `{date:"2999-01-0${d}",title:"Optreden ${d}"}`).join(",") + "];");
  check(await five.page.isHidden("#gigs .year-more"), "agenda: laptop: geen 'Toon alle' als alle data al passen");
  await five.page.setViewportSize({ width: 390, height: 800 });
  check(await five.page.isVisible("#gigs .year-more"), "agenda: telefoon: wel 'Toon alle' bij 4 data");
  await five.ctx.close();

  const none = await open({ width: 1200, height: 800 }, "window.GIGS=[];");
  check(await none.page.isVisible("#gigs-empty"), "agenda: nette melding zonder optredens");
  await none.ctx.close();
}

// 3b. Route-link: Google Maps (testbrowser), geen link bij besloten feest, terugval zonder adres
{
  const data = `window.GIGS=[
    {date:"2999-02-06",title:"Echt",venue:"FANFAREZAAL \\"LEI VAN NAER\\"",city:"Echt",address:"Lisweg 8",postal:"6102 CW"},
    {date:"2999-02-07",title:"Zonder adres",venue:"STATIONSPLEIN",city:"Roermond"},
    {date:"2999-02-08",title:"Alleen stad",city:"Weert"},
    {date:"2999-02-09",title:"Zonder postcode",venue:"Zaal",city:"Sittard",address:"Markt 1"},
    {date:"2999-02-10",title:"Besloten feest"},
    {date:"2999-02-11",title:"Besloten feest",venue:"Geheim",city:"Geheim",address:"Geheimstraat 1",postal:"1234 AB"}];`;
  const { ctx, page } = await open({ width: 390, height: 800 }, data);
  await page.click("#gigs .year-more");
  const routes = await page.$$eval("#gigs .gig", (n) => n.map((e) => { const a = e.querySelector("a.route-link"); return { t: e.querySelector("h4").textContent, h: a && a.href, x: a && a.textContent, l: a && a.getAttribute("aria-label"), tg: a && a.target, r: a && a.rel }; }));
  const G = "https://www.google.com/maps/dir/?api=1&destination=";
  const by = (t) => routes.find((r) => r.t === t);
  check(by("Echt").h === G + encodeURIComponent("Lisweg 8, 6102 CW Echt"), "route: met adres wordt 'adres, postcode stad' (Google Maps)", by("Echt").h);
  check(by("Echt").x === "Route" && by("Echt").tg === "_blank" && by("Echt").r === "noopener" && /^Route naar FANFAREZAAL/.test(by("Echt").l), "route: tekst, nieuw tabblad, noopener en aria-label", JSON.stringify(by("Echt")));
  check(by("Zonder adres").h === G + encodeURIComponent("STATIONSPLEIN, Roermond"), "route: zonder adres terugval op 'venue, stad'", by("Zonder adres").h);
  check(by("Alleen stad").h === G + encodeURIComponent("Weert"), "route: alleen stad werkt ook", by("Alleen stad").h);
  check(by("Zonder postcode").h === G + encodeURIComponent("Markt 1, Sittard"), "route: adres zonder postcode laat de postcode weg", by("Zonder postcode").h);
  check(routes.filter((r) => r.t === "Besloten feest").every((r) => r.h === null), "route: geen link bij 'Besloten feest'", JSON.stringify(routes.filter((r) => r.t === "Besloten feest")));
  const rb = await page.$eval("#gigs a.route-link", (a) => ({ h: a.getBoundingClientRect().height, pin: !!a.querySelector('svg.pin[aria-hidden="true"][focusable="false"]') }));
  check(rb.pin && rb.h >= 44, "route: knop met kaartspeld-icoon en minstens 44px hoog", JSON.stringify(rb));
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  check(over <= 0, "route: geen horizontaal scrollen op telefoon", String(over));
  await ctx.close();
  const mac = await browser.newContext({ viewport: { width: 1200, height: 800 }, userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15" });
  const mp = await mac.newPage();
  await mp.route("**/assets/js/gigs.js", (r) => r.fulfill({ contentType: "text/javascript", body: data }));
  await mp.goto(BASE, { waitUntil: "load" });
  check((await mp.getAttribute("#gigs a.route-link", "href")) === "https://maps.apple.com/?daddr=" + encodeURIComponent("Lisweg 8, 6102 CW Echt"), "route: Apple-apparaat opent Apple Kaarten");
  await mac.close();
}

// 3c. Sync-mapping (scripts/sync-gigs.mjs) tegen een Artwin-achtig voorbeeld, zonder de echte feed
{
  const rec = (id, date, priv, venue, extra = {}) => ({ gig_id: id, date_start: date + " 21:30:00", status: "1", private: priv, venue: { name: "", address: "", city: "", state: "", postal: "", country: "NL", website: "", phone: "", geo: { status: "OK", latitude: "51.0987", longitude: "5.88585" }, ...venue }, event: { title: "", website: "", website_tickets: "", phone: "", soldout: "0", ...extra } });
  const fixture = [
    rec("1", "2027-02-06", "0", { name: "FANFAREZAAL &quot;LEI VAN NAER&quot;", address: "Lisweg 8", city: "Echt", postal: "6102 CW", phone: "+31 6 12345678" }),
    rec("2", "2027-02-07", "0", { name: "STATIONSPLEIN", city: "Roermond" }),
    rec("3", "2027-02-08", "0", { name: "Zaal A", address: "Monseigneur Savelbergweg  100", city: "Roermond", postal: "6001  AB" }),
    rec("4", "2027-02-09", "0", { name: "Zaal B", address: "Oirsbekerweg 90 ", city: "Oirsbeek", postal: " 6439 AD" }),
    rec("5", "2027-02-10", "1", { name: "Villa Geheim", address: "Geheimstraat 1", city: "Plaats", postal: "1234 AB", phone: "0612" }),
    rec("6", "2027-02-11", "0", { name: "Caf&#233; &amp; Zaal", address: "Kerk&amp;straat 2", city: "Venlo", postal: "5911 AA" }),
  ];
  const feed = http.createServer((q, r) => { r.writeHead(200, { "content-type": "application/json" }); r.end(JSON.stringify(fixture)); });
  await new Promise((r) => feed.listen(0, "127.0.0.1", r));
  const out = join(tmpdir(), "promilaasj-sync-test-gigs.js");
  const run = await new Promise((res) => execFile(process.execPath, [join(ROOT, "scripts/sync-gigs.mjs")], { env: { ...process.env, ARTWIN_ICAL_URL: `http://127.0.0.1:${feed.address().port}/`, GIGS_OUT_FILE: out }, encoding: "utf8" }, (err, stdout, stderr) => res({ status: err ? err.code || 1 : 0, stderr })));
  feed.close();
  const txt = await readFile(out, "utf8").catch(() => "");
  const rows = txt ? new Function("window", txt + "; return window.GIGS;")({}) : [];
  const row = (d) => rows.find((g) => g.date === d) || {};
  check(run.status === 0 && rows.length === 6, "sync: voorbeeldfeed wordt omgezet", (run.stderr || "").slice(0, 200));
  check(row("2027-02-06").address === "Lisweg 8" && row("2027-02-06").postal === "6102 CW" && row("2027-02-06").venue === 'FANFAREZAAL "LEI VAN NAER"', "sync: adres, postcode en venue (entities gedecodeerd)", JSON.stringify(row("2027-02-06")));
  check(!("address" in row("2027-02-07")) && !("postal" in row("2027-02-07")), "sync: lege adres/postcode worden niet weggeschreven", JSON.stringify(row("2027-02-07")));
  check(row("2027-02-08").address === "Monseigneur Savelbergweg 100" && row("2027-02-08").postal === "6001 AB" && row("2027-02-09").address === "Oirsbekerweg 90" && row("2027-02-09").postal === "6439 AD", "sync: spaties getrimd en dubbele spaties samengevoegd", JSON.stringify([row("2027-02-08"), row("2027-02-09")]));
  check(JSON.stringify(row("2027-02-10")) === JSON.stringify({ date: "2027-02-10", title: "Besloten feest" }), "sync: besloten feest zonder venue, stad, adres en postcode", JSON.stringify(row("2027-02-10")));
  check(row("2027-02-11").venue === "Café & Zaal" && row("2027-02-11").address === "Kerk&straat 2", "sync: entities in venue en adres gedecodeerd", JSON.stringify(row("2027-02-11")));
  check(!/phone|latitude|longitude|geo|12345678|0612|Geheim/.test(txt.split("window.GIGS")[1] || "x"), "sync: telefoon, coördinaten en privégegevens komen nooit in de uitvoer");
  await rm(out, { force: true });
}

// 4. De echte agenda (assets/js/gigs.js) is netjes ingevuld
{
  const src = await readFile(join(ROOT, "assets/js/gigs.js"), "utf8");
  const gigs = new Function("window", src + "; return window.GIGS;")({});
  const bad = [];
  const warn = [];
  gigs.forEach((g, i) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(g.date || "");
    const d = m && new Date(+m[1], +m[2] - 1, +m[3]);
    if (!d || d.getMonth() !== +m[2] - 1 || d.getDate() !== +m[3]) bad.push(`regel ${i + 1}: datum "${g.date}" is geen echte datum`);
    if (!g.title) bad.push(`regel ${i + 1}: titel ontbreekt`);
    if (g.url && !/^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+/i.test(g.url)) warn.push(`regel ${i + 1} ("${g.title}"): link "${g.url}" is een plaatshouder en wordt genegeerd`);
  });
  warn.forEach((w) => console.log("WARN  gigs.js " + w));
  check(bad.length === 0, `gigs.js: ${gigs.length} optredens, allemaal geldig`, bad.join("; "));
}

// 5. Menu op de telefoon, Spotify- en YouTube-spelers
{
  const { ctx, page, problems } = await open({ width: 390, height: 844 });
  check(await page.isHidden("#menu"), "telefoon: menu is dicht");
  await page.click(".nav-toggle");
  check(await page.isVisible("#menu") && (await page.getAttribute(".nav-toggle", "aria-expanded")) === "true", "telefoon: menu opent");
  await page.click('#menu a[href="#video"]');
  await page.waitForTimeout(300);
  check(await page.isHidden("#menu"), "telefoon: menu sluit na een klik");
  await page.keyboard.press("Escape");
  await ctx.close();
}
{
  const { ctx, page } = await open({ width: 1440, height: 900 });
  const releases = await page.$$eval("[data-spotify]", (n) => n.map((e) => ({ id: e.getAttribute("data-spotify"), title: e.getAttribute("data-title") })));
  check((await page.locator("#muziek iframe").count()) === 0, "Spotify: nog niets geladen voor de klik");
  for (const r of releases) {
    await page.click(`[data-spotify="${r.id}"] .cd`);
    const sp = await page.getAttribute(`[data-spotify="${r.id}"] iframe`, "src");
    check(sp === `https://open.spotify.com/embed/album/${r.id}`, `Spotify: '${r.title}' speelt in de pagina na een klik`, String(sp));
  }
  const cards = await page.locator("#muziek .rel").count();
  check(cards === releases.length && cards > 0, `Spotify: elke uitgave (${cards}) heeft een speler`, `${releases.length} van ${cards}`);
  check(page.url() === BASE, "Spotify: bezoeker blijft op de site");

  check((await page.locator("#feat iframe").count()) === 0, "YouTube: nog niets geladen voor de klik");
  await page.click("#feat-btn");
  check((await page.getAttribute("#feat iframe", "src")).startsWith("https://www.youtube-nocookie.com/embed/gMIfw0KoiA0"), "YouTube: uitgelichte video speelt na een klik");
  await page.click('#playlist [data-yt="O1SFRd0IQ8I"]');
  check((await page.getAttribute("#feat iframe", "src")).includes("O1SFRd0IQ8I"), "YouTube: afspeellijst wisselt van video");
  check((await page.getAttribute('#playlist [data-yt="O1SFRd0IQ8I"]', "class")).includes("is-active") && (await page.textContent("#feat-title")) === "Promo Promilaasj Tour 2020", "YouTube: actieve video is gemarkeerd");
  await ctx.close();
}

// 7. Links: op een laptop in een nieuw tabblad, op telefoon en tablet in hetzelfde tabblad
const EXTERNAL = 'a[href^="https://"]:not([data-yt]):not([data-route])';
async function linkState(page) {
  return page.evaluate((sel) => {
    const ext = [...document.querySelectorAll(sel)];
    const other = [...document.querySelectorAll('a[href^="#"], a[href^="mailto:"], a[href^="tel:"], a[data-yt]')];
    return {
      total: ext.length,
      withTarget: ext.filter((a) => a.target === "_blank").length,
      withoutNoopener: ext.filter((a) => a.target === "_blank" && !a.rel.split(" ").includes("noopener")).length,
      otherWithTarget: other.filter((a) => a.hasAttribute("target")).length,
      unannounced: ext.filter((a) => a.target === "_blank" && !/opent in een nieuw tabblad/.test(a.getAttribute("aria-label") || a.textContent)).length,
    };
  }, EXTERNAL);
}
{
  const { ctx, page } = await open({ width: 1440, height: 900 });
  await ctx.route(/^https:\/\/(?!127\.)/, (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<title>extern</title>" }));
  const st = await linkState(page);
  check(st.total >= 12 && st.withTarget === st.total, `laptop: alle ${st.total} externe links openen in een nieuw tabblad`, `${st.withTarget} van ${st.total}`);
  check(st.withoutNoopener === 0, "laptop: nieuwe tabbladen kunnen de site niet aansturen (rel=noopener)", JSON.stringify(st));
  check(st.otherWithTarget === 0, "laptop: menu (#...), mailto:, tel: en de video-afspeellijst blijven zoals ze zijn");
  check(st.unannounced === 0, "laptop: schermlezers horen dat een link in een nieuw tabblad opent");

  const [popup] = await Promise.all([ctx.waitForEvent("page"), page.click('.nav-social a[href*="facebook.com"]')]);
  await popup.waitForLoadState();
  check(popup.url().includes("facebook.com") && page.url() === BASE, "laptop: klik opent Facebook in een nieuw tabblad, de site blijft open");
  await popup.close();

  const before = ctx.pages().length;
  await page.click('.nav-links a[href="#video"]');
  check(ctx.pages().length === before && page.url() === BASE + "#video", "laptop: menu naar een sectie blijft in hetzelfde tabblad");

  await page.setViewportSize({ width: 700, height: 900 });
  await page.waitForTimeout(200);
  check((await linkState(page)).withTarget === 0, "verkleinen naar tablet-breedte: links weer in hetzelfde tabblad");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(200);
  const back = await linkState(page);
  check(back.withTarget === back.total && back.unannounced === 0, "weer op laptop-breedte: links weer in een nieuw tabblad");
  await ctx.close();
}
for (const w of [900, 390]) {
  const { ctx, page } = await open({ width: w, height: 800 });
  const st = await linkState(page);
  check(st.withTarget === 0, `${w}px (tablet/telefoon): links blijven in hetzelfde tabblad`, `${st.withTarget} met target`);
  await ctx.close();
}

// 6. Toetsenbord: skip-link en tabvolgorde beginnen bij de inhoud
{
  const { ctx, page } = await open({ width: 1440, height: 900 });
  await page.keyboard.press("Tab");
  check((await page.evaluate(() => document.activeElement.className)) === "skip", "toetsenbord: eerste Tab is de 'Naar de inhoud'-link");
  await ctx.close();
}

// 8. Voorpagina: de foto van het podium staat erachter en de tekst blijft goed leesbaar
const lum = ([r, g, b]) => {
  const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const contrast = (l1, l2) => (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);

// Hoe licht is de foto achter een stuk tekst? Verberg de tekst, kijk naar de pixels erachter (90e percentiel).
async function backgroundBehind(page, selector) {
  const box = await page.locator(selector).first().boundingBox();
  const setHidden = (hide) => page.evaluate((h) => document.querySelectorAll(".lp-copy, .single").forEach((e) => { e.style.visibility = h ? "hidden" : ""; }), hide);
  await setHidden(true);
  const png = await page.screenshot({ clip: box });
  await setHidden(false);
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = "data:image/png;base64," + b64;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.width; c.height = img.height;
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    const ls = [];
    for (let i = 0; i < d.length; i += 4) ls.push(0.2126 * f(d[i]) + 0.7152 * f(d[i + 1]) + 0.0722 * f(d[i + 2]));
    ls.sort((a, b) => a - b);
    return ls[Math.floor(ls.length * 0.9)];
  }, png.toString("base64"));
}

{
  const size = (await stat(join(ROOT, "assets/img/hero.webp"))).size;
  check(size <= 250 * 1024, `voorpagina: de achtergrondfoto is licht genoeg (${Math.round(size / 1024)} KB, maximaal 250 KB)`);
}
for (const [w, h] of [[1440, 900], [1024, 768], [390, 844]]) {
  const { ctx, page } = await open({ width: w, height: h });
  await page.waitForFunction(() => getComputedStyle(document.querySelector(".lp-bg")).backgroundImage.includes("hero.webp"));
  await page.waitForTimeout(400);
  const cases = [
    [".lp .lede", lum([226, 226, 230]), 4.5, "gewone tekst"],
    [".lp h1 .line:not(.grad)", 1, 3, "grote titel"],
    [".lp h1 .grad", lum([255, 45, 61]), 3, "grote titel in kleur"],
  ];
  for (const [selector, textLum, needed, what] of cases) {
    const bg = await backgroundBehind(page, selector);
    const ratio = contrast(textLum, bg);
    check(ratio >= needed, `voorpagina ${w}px: ${what} leesbaar over de foto (contrast ${ratio.toFixed(1)}, minimaal ${needed})`);
  }
  await ctx.close();
}

// 9. Spotify-speler voor 'Zin in Dich' in de kaart op de voorpagina
{
  const { ctx, page } = await open({ width: 1440, height: 900 });
  const src = await page.getAttribute(".single iframe.sp-embed", "src");
  check(!!src && src.startsWith("https://open.spotify.com/embed/album/4fjELHN7C06K9lgxeiLwt1"), "Spotify-speler voor 'Zin in Dich' staat in de kaart", String(src));
  check((await page.$("video.cover")) === null, "de teaservideo is vervangen");
  await ctx.close();
}

// Bezoekersteller: paginabezoek en de afgesproken klikken komen als gebeurtenis bij GoatCounter aan
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const hits = [];
  await ctx.addInitScript(() => { window.goatcounter = { allow_local: true }; });
  await ctx.route("https://promilaasj.goatcounter.com/**", (r) => {
    const q = new URL(r.request().url()).searchParams;
    hits.push({ p: q.get("p"), e: q.get("e") === "true" });
    r.fulfill({ status: 200, body: "" });
  });
  await page.goto(BASE, { waitUntil: "load" });
  // links wel laten tellen, maar niet wegnavigeren of downloaden
  await page.evaluate(() => document.addEventListener("click", (e) => { if (e.target.closest("a")) e.preventDefault(); }, true));
  for (const sel of ['#menu a[href="#muziek"]', ".nav-cta", '[data-goatcounter-click="menu-spotify"]', 'a[href*="album/5Ei0aolHJayZut6REOKIDT"]', ".presskit a", 'a[href*="nr1artiesten.nl"]']) await page.click(sel);
  await page.click('[data-spotify="6xRbgZhhXKRBSHjcLOuNRW"] .cd');
  await page.click("#feat-btn");
  await page.click('#playlist [data-yt="NfcCfGOxz0o"]');
  await page.waitForTimeout(300);
  const events = hits.filter((h) => h.e).map((h) => h.p);
  check(hits.some((h) => !h.e && h.p === "/"), "teller: paginabezoek wordt geteld", JSON.stringify(hits));
  const want = ["menu-muziek", "menu-boek-ons", "menu-spotify", "muziek-neet-allein", "presskit-download", "nr1-artiesten", "muziek-limburgs-maedje", "video-promo-promilaasj-2026", "video-vastelaoves-tour-2020"];
  check(JSON.stringify(events) === JSON.stringify(want), "teller: menu, muziek, video, presskit en Nr. 1 Artiesten worden geteld", events.join(", "));
  await ctx.close();
}

await browser.close();
server.close();
console.log(failures ? `\n${failures} test(s) mislukt` : "\nAlles OK");
process.exit(failures ? 1 : 0);
