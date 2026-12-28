{
"use strict";
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");
const D = window.TRNAVA, START = "2027-01-10", END = "2027-01-19";
const LS = {
  get(k, d) { try { return JSON.parse(localStorage.getItem("trnava." + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem("trnava." + k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem("trnava." + k); } catch {} }
};
const pad = n => String(n).padStart(2, "0");
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const day = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d, 12); };
const addDays = (s, n) => { const d = day(s); d.setDate(d.getDate() + n); return iso(d); };
const today = () => iso(new Date());
const longDay = s => day(s).toLocaleDateString("de-AT", { weekday: "long", day: "numeric", month: "long" });

/* ---------- Google Maps ---------- */
// Nimmt auch den ganzen Text, den Google Maps beim Teilen mitschickt.
const mapsLink = s => {
  for (const m of String(s || "").match(/https?:\/\/[^\s<>"']+/g) || []) {
    try {
      const u = new URL(m), h = u.hostname;
      if (h === "maps.app.goo.gl" || (h === "goo.gl" && u.pathname.startsWith("/maps")) || /^maps\.google\.[a-z.]{2,6}$/.test(h) ||
        (/^(www\.)?google\.[a-z.]{2,6}$/.test(h) && u.pathname.startsWith("/maps"))) { u.protocol = "https:"; return u.href; }
    } catch {}
  }
  return "";
};
const coords = s => /^-?\d+\.\d+,\s*-?\d+\.\d+$/.test(s);
const inTown = s => coords(s) || /trnava|slovak|slowak|bratislava|,/i.test(s) ? s : s + ", Trnava";
const search = s => "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(s);
const route = s => "https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(s);
const guideQuery = g => [g.original || g.name, g.adresse].filter(Boolean).join(", ");
const ext = (href, text) => `<a class="btn" target="_blank" rel="noopener noreferrer" href="${esc(href)}">${text}</a>`;
const mapButtons = (q, url) => {
  const link = mapsLink(url);
  return (link || q ? ext(link || search(q), "Google Maps") : "") + (q ? ext(route(q), "Route") : "");
};

/* ---------- Speicher: Firebase oder nur dieses Gerät ---------- */
const EMPTY = { members: {}, messages: {}, events: {}, places: {}, stars: {}, rsvp: {} };
const online = !!window.FIREBASE_CONFIG;
let S = structuredClone(EMPTY), me = null, store = null, connected = !online;
let ghost = false; // true: gespeicherte Kopie sichtbar, noch keine Verbindung

const localStore = () => {
  const save = () => LS.set("local", S);
  S = { ...structuredClone(EMPTY), ...LS.get("local", {}) };
  const walk = p => { const k = p.split("/"), last = k.pop(); let o = S; for (const x of k) o = o[x] ??= {}; return [o, last]; };
  return {
    uid: "ich",
    key: () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
    now: () => Date.now(),
    async set(p, v) { const [o, k] = walk(p); if (v === null) delete o[k]; else o[k] = v; save(); renderAll(); },
    async update(p, v) { const [o, k] = walk(p); o[k] = { ...o[k], ...v }; for (const x in o[k]) if (o[k][x] === null) delete o[k][x]; save(); renderAll(); },
    stop() {}
  };
};

const script = src => new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => no(new Error("Laden fehlgeschlagen")); document.head.append(s); });
let fb;
const firebaseReady = () => fb ??= (async () => {
  for (const n of ["app", "auth", "database"]) await script(`vendor/firebase-${n}-compat.js`);
  firebase.initializeApp(window.FIREBASE_CONFIG);
  return firebase;
})().catch(e => { fb = null; throw e; });

const cloudStore = async code => {
  const f = await firebaseReady();
  await f.auth().authStateReady?.();
  const user = f.auth().currentUser || (await f.auth().signInAnonymously()).user;
  const db = f.database(), root = db.ref("groups/" + code), subs = [];
  const watch = (ref, cb, fail) => { ref.on("value", cb, fail); subs.push(ref); };
  // Der erste Lesezugriff zeigt, ob der Code gilt.
  await new Promise((ok, no) => {
    const timer = setTimeout(() => no(Object.assign(new Error("offline"), { offline: true })), 12000);
    watch(root.child("members"), s => { clearTimeout(timer); S.members = s.val() || {}; ok(); renderAll(); },
      e => { clearTimeout(timer); no(e); });
  }).catch(e => { subs.forEach(r => r.off()); throw e; });
  for (const k of ["events", "places", "stars", "rsvp", "messages"]) {
    const ref = k === "messages" ? root.child(k).orderByChild("ts").limitToLast(300) : root.child(k);
    watch(ref, s => { S[k] = s.val() || {}; LS.set("cache", { code, S }); renderAll(); }, () => toast("Kein Zugriff auf die Gruppe."));
  }
  watch(db.ref(".info/connected"), s => { connected = !!s.val(); renderStatus(); });
  return {
    uid: user.uid,
    key: () => root.push().key,
    now: () => f.database.ServerValue.TIMESTAMP,
    set: (p, v) => root.child(p).set(v),
    update: (p, v) => root.child(p).update(v),
    stop: () => subs.forEach(r => r.off())
  };
};

/* ---------- Gruppe ---------- */
const cleanCode = s => s.trim().toUpperCase().replace(/[^A-Z0-9-]/g, "");
async function join(name, code) {
  store?.stop(); store = null; if (!ghost) S = structuredClone(EMPTY);
  store = online ? await cloudStore(code) : localStore();
  ghost = false; me = { name, code };
  LS.set("me", me);
  if (S.members[store.uid] !== name) await store.set("members/" + store.uid, name);
  renderAll();
}
const joinError = e => e.offline || /network/i.test(e.code || "") ? "Keine Verbindung. Versuch es bitte noch einmal."
  : /permission/i.test(e.code + e.message) ? "Dieser Gruppencode stimmt nicht."
  : /operation-not-allowed|configuration-not-found|admin-restricted/.test(e.code || "") ? "In Firebase ist die anonyme Anmeldung noch nicht eingeschaltet (Anleitung, Schritt 2)."
  : "Das hat nicht geklappt: " + (e.message || e);
function openJoin(err = "") {
  $("j-name").value = me?.name || LS.get("me")?.name || "";
  $("j-code").value = me?.code || LS.get("me")?.code || invite || "";
  $("j-code-row").hidden = !online; $("j-code").required = online;
  $("join-info").textContent = online ? "Kalender, Treffpunkte und Chat sehen nur Leute mit dem Gruppencode."
    : "Die gemeinsame Datenbank ist noch nicht eingerichtet. Einträge bleiben vorerst auf diesem Gerät.";
  $("join-err").textContent = err;
  $("join-more").hidden = !store; $("btn-invite").hidden = !online;
  renderMembers();
  if (!$("dlg-join").open) $("dlg-join").showModal();
}
const renderMembers = () => $("members").textContent = Object.values(S.members).sort((a, b) => a.localeCompare(b, "de")).join(", ");
$("join-form").onsubmit = async e => {
  e.preventDefault();
  const name = $("j-name").value.trim(), code = cleanCode($("j-code").value), b = e.submitter;
  if (!name) return;
  if (online && !code) return $("join-err").textContent = "Bitte den Gruppencode eingeben.";
  if (b) b.disabled = true; $("join-err").textContent = "";
  if (code !== me?.code && code !== LS.get("me")?.code) ghost = false;
  try { await join(name, code); $("dlg-join").close(); }
  catch (x) { $("join-err").textContent = joinError(x); $("join-more").hidden = true; renderAll(); }
  if (b) b.disabled = false;
};
$("btn-profile").onclick = () => openJoin();
$("btn-leave").onclick = () => { store?.stop(); store = me = null; ghost = false; S = structuredClone(EMPTY); LS.del("me"); LS.del("cache"); invite = ""; $("dlg-join").close(); renderAll(); };
$("btn-invite").onclick = async () => {
  const link = location.href.split("#")[0] + "#code-" + me.code;
  try { await navigator.clipboard.writeText(link); toast("Link kopiert. Er enthält den Gruppencode, also nur an die Gruppe schicken."); }
  catch { toast(link); }
};
// Noch einmal auf dieselbe Antwort tippen nimmt sie zurück.
const answer = (id, ok) => { if (needGroup()) return act(store.set(`rsvp/${id}/${store.uid}`, myAnswer(id) === ok ? null : { name: me.name, ok })); };
const needGroup = () => { if (store) return true; openJoin(); return false; };
const act = async p => { try { await p; return true; } catch { toast("Nicht gespeichert. Bitte noch einmal versuchen."); return false; } };

/* ---------- Anzeige ---------- */
let toastT;
function toast(t) { $("toast").textContent = t; clearTimeout(toastT); toastT = setTimeout(() => $("toast").textContent = "", 5000); }
const list = o => Object.entries(o || {}).map(([id, v]) => ({ ...v, id }));
const events = () => list(S.events).filter(e => /^\d{4}-\d\d-\d\d$/.test(e.date)).sort((a, b) => (a.date + (a.time || "99")).localeCompare(b.date + (b.time || "99")));
const guide = () => D.orte;
function known(name) {
  const n = String(name || "").trim().toLowerCase();
  if (!n) return null;
  const p = list(S.places).find(x => String(x.name).toLowerCase() === n);
  if (p) return { q: p.address ? inTown(p.address) : p.url ? "" : inTown(p.name), url: p.url };
  const g = guide().find(x => x.name.toLowerCase() === n);
  return g ? { q: guideQuery(g) } : { q: inTown(name.trim()) };
}
/* Drei Arten von Terminen: uni (gelb), gruppe (grün, wenn man teilnimmt, sonst grau), tipp (ausgegraut) */
const uni = () => D.uni.map(e => ({ ...e, kind: "uni" }));
const agenda = () => [...uni(), ...events().map(e => ({ ...e, kind: "gruppe" }))].sort((a, b) => (a.date + (a.time || "99")).localeCompare(b.date + (b.time || "99")));
const answers = id => {
  const old = Object.entries(S.events[id]?.going || {}).map(([u, name]) => [u, { name, ok: true }]);
  return { ...Object.fromEntries(old), ...S.rsvp[id] };
};
const myAnswer = id => store ? answers(id)[store.uid]?.ok : undefined;
function rsvpHTML(id) {
  const all = Object.values(answers(id)), names = ok => all.filter(x => x.ok === ok).map(x => x.name).join(", "), mine = myAnswer(id);
  return `${names(true) ? `<p class="meta">Dabei: ${esc(names(true))}</p>` : ""}${names(false) ? `<p class="meta">Nicht dabei: ${esc(names(false))}</p>` : ""}
  <div class="row rsvp"><button type="button" data-act="yes" data-id="${esc(id)}" aria-pressed="${mine === true}">Ich nehme teil</button><button type="button" data-act="no" data-id="${esc(id)}" aria-pressed="${mine === false}">Ich nehme nicht teil</button></div>`;
}
const look = (kind, id) => kind === "uni" ? "uni" : myAnswer(id) ? "yes" : kind === "tipp" ? "tip" : "grey";
const LABEL = { uni: "Uni", gruppe: "Freizeit", tipp: "Kulturtipp" };
function eventHTML(e) {
  const k = e.maps ? { q: e.maps } : known(e.place);
  return `<article class="ev ${look(e.kind, e.id)}"><p class="kind">${LABEL[e.kind]}</p><h3>${e.time ? esc(e.time) + " " : ""}${esc(e.title)}</h3>
  ${e.place ? `<p>${esc(e.place)}</p>` : ""}${e.note ? `<p>${esc(e.note)}</p>` : ""}${rsvpHTML(e.id)}
  <div class="row">${mapButtons(mapsLink(e.url) ? "" : k?.q, e.url || k?.url)}${e.kind === "gruppe" ? `<button type="button" class="quiet" data-act="edit-event" data-id="${esc(e.id)}">Ändern</button>` : ""}<button type="button" class="quiet" data-act="ics" data-id="${esc(e.id)}">In meinen Kalender</button></div></article>`;
}
const townHTML = (e, d) => `<article class="ev ${e.bis ? "tip" : look("tipp", e.id)}"><p class="kind">${LABEL.tipp}</p><h3>${e.zeit ? esc(e.zeit) + " " : ""}${esc(e.titel)}</h3><p>${esc(e.ort)}${e.preis ? ", " + esc(e.preis) : ""}</p><p>${esc(e.text)}</p>
  ${e.unsicher ? `<p class="warn">Termin bitte vorher prüfen.</p>` : ""}${e.bis ? "" : rsvpHTML(e.id)}<div class="row">${e.web ? ext(e.web, "Infos") : ""}${ext(search(inTown(e.ort)), "Google Maps")}<button type="button" class="quiet" data-act="from-town" data-id="${esc(e.id)}" data-day="${d}">Für die Gruppe eintragen</button></div></article>`;
const join1 = `<div class="empty"><p>Hier siehst du, was die Gruppe einträgt.</p><button type="button" data-act="join">Zur Gruppe</button></div>`;

function renderStatus() {
  $("status").textContent = !store ? (ghost ? "Offline" : "") : !online ? "Nur auf diesem Gerät" : connected ? "" : "Offline";
  $("btn-profile").textContent = me ? me.name : ghost ? LS.get("me").name : "Zur Gruppe";
}
function renderToday() {
  const t = today(), n = Math.round((day(START) - day(t)) / 864e5);
  $("count").textContent = n > 1 ? `Noch ${n} Tage` : n === 1 ? "Morgen geht’s los" : t <= END ? `Tag ${1 - n} von 10` : "Schön war’s in Trnava";
  const now = new Date(), hm = pad(now.getHours()) + ":" + pad(now.getMinutes());
  const next = agenda().filter(e => e.date > t || (e.date === t && (!e.time || e.time >= hm))).slice(0, 4);
  $("next").innerHTML = next.length ? next.map((e, i) => (i && next[i - 1].date === e.date ? "" : `<p class="meta rate">${e.date === t ? "Heute" : longDay(e.date)}</p>`) + eventHTML(e)).join("") + (!store && !ghost ? join1 : "")
    : `<div class="empty">Nichts mehr geplant.</div>`;
  const from = t < START ? START : t;
  const town = D.events.filter(e => (e.bis || e.datum) >= from).sort((a, b) => a.datum.localeCompare(b.datum));
  const dated = town.filter(e => !e.bis).slice(0, 4);
  $("city").innerHTML = (dated.length ? dated : town.slice(0, 3)).map(e => `<p class="meta rate">${longDay(e.datum < from ? from : e.datum)}</p>` + townHTML(e, e.datum < from ? from : e.datum)).join("") || `<p class="dim">Keine weiteren Termine bekannt.</p>`;
}
function renderDays() {
  const ev = agenda(), set = new Set(ev.map(e => e.date)), t = today(), city = $("show-city").checked;
  for (let d = START; d <= END; d = addDays(d, 1)) set.add(d);
  const running = D.events.filter(e => e.bis);
  const long = (city && running.length ? `<h2>Läuft länger</h2>` + running.map(e => { const d = e.datum > START ? e.datum : START; return townHTML({ ...e, zeit: null, text: e.text + ` Bis ${day(e.bis).toLocaleDateString("de-AT", { day: "numeric", month: "long" })}.` }, d); }).join("") : "");
  $("days").innerHTML = [...set].sort().map(d => {
    const g = ev.filter(e => e.date === d), c = city ? D.events.filter(e => !e.bis && e.datum === d) : [];
    return `<div class="day${d === t ? " now" : ""}"><time datetime="${d}">${day(d).getDate()}<small>${day(d).toLocaleDateString("de-AT", { weekday: "short" })}${d.startsWith("2027-01") ? "" : " " + day(d).toLocaleDateString("de-AT", { month: "short" })}</small></time><div>${g.map(eventHTML).join("")}${c.map(e => townHTML(e, d)).join("")}
    <button type="button" class="quiet" data-act="new-event" data-day="${d}" aria-label="Termin am ${longDay(d)} eintragen">Termin eintragen</button></div></div>`;
  }).join("") + long;
}
function renderPlaces() {
  $("places").innerHTML = !store && !ghost ? join1 : list(S.places).sort((a, b) => String(a.name).localeCompare(b.name, "de")).map(p => {
    const k = known(p.name);
    return `<article class="card"><h3>${esc(p.name)}</h3>${p.address && !coords(p.address) ? `<p>${esc(p.address)}</p>` : ""}${p.note ? `<p>${esc(p.note)}</p>` : ""}<p class="meta">Eingetragen von ${esc(p.by)}</p>
    <div class="row">${mapButtons(k.q, k.url)}<button type="button" data-act="meet" data-name="${esc(p.name)}">Hier treffen</button><button type="button" class="quiet" data-act="edit-place" data-id="${esc(p.id)}">Ändern</button></div></article>`;
  }).join("") || `<div class="empty">Noch keine Treffpunkte. Jeder Eintrag bekommt automatisch einen Google-Maps-Link. Lokale und Sehenswürdigkeiten kannst du unter Entdecken übernehmen.</div>`;
}
const CATS = { alle: "Alles", essen: "Essen", cafe: "Cafés", feiern: "Feiern", sehen: "Sehenswert", ausflug: "Ausflüge", freizeit: "Freizeit", shopping: "Shopping", gruppe: "Gruppe will hin", praktisch: "Praktisch" };
const INFO = { feiern: "Alkohol ist in der Slowakei ab 18. Am Steuer gelten 0,0 Promille.", praktisch: "Online recherchiert. Fahrpläne und Preise bitte vor der Fahrt prüfen.", gruppe: "Was ihr mit „Will ich hin“ markiert habt." };
const NOTE = `Online recherchiert am ${D.stand}. Öffnungszeiten und Preise bitte vor dem Besuch auf der Website prüfen.`;
let cat = CATS[LS.get("cat")] ? LS.get("cat") : "essen";
const stars = id => S.stars[id] || {};
function cardHTML(g) {
  const s = stars(g.id), n = Object.keys(s).length, mine = store && s[store.uid], b = g.bewertung;
  return `<article class="card"><h3>${esc(g.name)}</h3>
  <p class="meta">${[cat === "alle" || cat === "gruppe" ? CATS[g.kat] : "", ...(g.tags || []), g.kat === "essen" || g.kat === "cafe" || g.kat === "feiern" ? g.preis : ""].filter(Boolean).map(esc).join(", ")}</p>
  ${b ? `<p class="rate">${String(b.wert).replace(".", ",")} von 5 <span class="dim">(${esc(b.quelle)}${b.anzahl ? ", " + b.anzahl + " Bewertungen" : ""})</span></p>` : ""}
  <p>${esc(g.text)}</p><p class="meta">${[g.adresse, g.zeiten, g.anreise, /^€+$/.test(g.preis || "") ? "" : g.preis].filter(Boolean).map(esc).join("\n")}</p>
  ${g.unsicher ? `<p class="warn">Bitte vorher prüfen, ob geöffnet ist.</p>` : ""}${n ? `<p class="meta">Wollen hin: ${esc(Object.values(s).join(", "))}</p>` : ""}
  <div class="row"><button type="button" data-act="star" data-id="${esc(g.id)}" aria-pressed="${!!mine}">Will ich hin</button>${mapButtons(guideQuery(g))}<button type="button" class="quiet" data-act="meet" data-name="${esc(g.name)}">Hier treffen</button>${g.web ? `<a target="_blank" rel="noopener noreferrer" href="${esc(g.web)}">Website</a>` : ""}</div></article>`;
}
function renderGuide() {
  const q = $("q").value.trim().toLowerCase();
  const practical = cat === "praktisch" && !q;
  $("cats").querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", !q && b.dataset.cat === cat));
  $("cat-info").textContent = q ? "" : INFO[cat] ?? NOTE;
  if (practical) {
    $("guide").innerHTML = D.praktisch.map(p => `<article class="card"><h3>${esc(p.titel)}</h3><p>${esc(p.text)}</p>${p.web ? `<div class="row">${ext(p.web, "Mehr dazu")}</div>` : ""}</article>`).join("")
      + `<article class="card"><h3>Slowakisch für den Alltag</h3>${D.phrasen.map(p => `<p><b>${esc(p.sk)}</b> <span class="dim">[${esc(p.aussprache)}]</span>\n${esc(p.de)}</p>`).join("")}</article>`;
    return;
  }
  let r = guide().filter(g => q ? q.split(/\s+/).every(w => [g.name, g.original, g.text, g.adresse, CATS[g.kat], ...(g.tags || [])].join(" ").toLowerCase().includes(w)) : cat === "gruppe" ? Object.keys(stars(g.id)).length : cat === "alle" || g.kat === cat);
  if (cat === "gruppe" && !q) r = r.sort((a, b) => Object.keys(stars(b.id)).length - Object.keys(stars(a.id)).length);
  $("guide").innerHTML = r.map(cardHTML).join("") || `<div class="empty">${q ? "Nichts gefunden." : "Noch nichts markiert. Tippt bei einem Lokal oder Ausflug auf „Will ich hin“."}</div>`;
}
const linkify = s => esc(s).replace(/https?:\/\/[^\s<]+?(?=[.,!?)]*(?:\s|$))/g, u => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`);
const unread = () => { const seen = LS.get("seen", 0); return list(S.messages).filter(m => m.ts > seen && m.uid !== store?.uid).length; };
let armed = null;
function renderChat() {
  const box = $("msgs"), atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  let last = "";
  $("chat-form").hidden = !store;
  const ms = list(S.messages).sort((a, b) => a.ts - b.ts);
  box.innerHTML = !store && !ghost ? join1 : ms.map(m => {
    const d = new Date(m.ts), k = iso(d), mine = m.uid === store?.uid;
    const h = (k !== last ? `<div class="date">${k === today() ? "Heute" : longDay(k)}</div>` : "") + `<div class="msg${mine ? " me" : ""}">${mine ? "" : `<b>${esc(m.name)}</b>`}${linkify(m.text)}<small>${pad(d.getHours())}:${pad(d.getMinutes())}${mine ? `<button type="button" class="quiet" data-act="del-msg" data-id="${esc(m.id)}">${armed === m.id ? "Wirklich löschen?" : "Löschen"}</button>` : ""}</small></div>`;
    last = k; return h;
  }).join("") || `<div class="empty">Noch keine Nachrichten. Schreib die erste.</div>`;
  const open = view === "chat";
  if (open && atEnd) box.scrollTop = box.scrollHeight;
  if (open && ms.length && !document.hidden) LS.set("seen", Math.max(...ms.map(m => m.ts)));
  const n = store || ghost ? unread() : 0;
  $("unread").hidden = !n || open; $("unread").textContent = n > 99 ? "99+" : n;
}
function renderAll() {
  renderStatus(); renderToday(); renderDays(); renderPlaces(); renderGuide(); renderChat(); renderMembers();
  $("known").innerHTML = [...list(S.places), ...guide()].map(p => `<option value="${esc(p.name)}">`).join("");
}

/* ---------- Navigation ---------- */
const VIEWS = ["heute", "kalender", "treffpunkte", "chat", "entdecken"];
let view = "heute", invite = "";
function show() {
  const h = decodeURIComponent(location.hash.slice(1));
  if (/^code-/i.test(h)) { invite = cleanCode(h.slice(5)); history.replaceState(null, "", location.pathname); if (online && (me || LS.get("me"))?.code !== invite) setTimeout(() => { openJoin(); $("j-code").value = invite; }); }
  view = VIEWS.includes(h) ? h : "heute";
  for (const v of VIEWS) $(v).hidden = v !== view;
  document.querySelectorAll(".tabs a").forEach(a => a.hash === "#" + view ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"));
  document.querySelector("main").scrollTop = 0;
  if (view === "chat") $("msgs").scrollTop = $("msgs").scrollHeight;
  renderChat();
}
addEventListener("hashchange", show);
document.addEventListener("visibilitychange", () => { if (!document.hidden) { renderToday(); renderChat(); } });
$("cats").innerHTML = Object.entries(CATS).map(([k, v]) => `<button type="button" data-cat="${k}">${v}</button>`).join("");
$("cats").onclick = e => { const b = e.target.closest("button"); if (b) { cat = b.dataset.cat; LS.set("cat", cat); $("q").value = ""; renderGuide(); } };
$("q").oninput = renderGuide;
$("show-city").onchange = renderDays;

/* ---------- Formulare ---------- */
let editing = null, delArmed = false;
const resetDel = (id, on) => { delArmed = false; $(id).hidden = !on; $(id).textContent = "Löschen"; };
function openEvent(v = {}, id = null) {
  if (!needGroup()) return;
  editing = id; resetDel("e-del", !!id); $("e-err").textContent = "";
  $("e-head").textContent = id ? "Termin ändern" : "Termin eintragen";
  const t = today();
  $("e-title").value = v.title || ""; $("e-date").value = v.date || (t >= START && t <= END ? t : START); $("e-time").value = v.time || "";
  $("e-place").value = v.place || ""; $("e-url").value = v.url || ""; $("e-note").value = v.note || "";
  $("dlg-event").showModal();
}
function openPlace(v = {}, id = null) {
  if (!needGroup()) return;
  editing = id; resetDel("p-del", !!id); $("p-err").textContent = "";
  $("p-head").textContent = id ? "Treffpunkt ändern" : "Treffpunkt eintragen";
  for (const k of ["name", "address", "url", "note"]) $("p-" + k).value = v[k] || "";
  $("dlg-place").showModal();
}
async function saveForm(kind, dlg, err, v, urlRaw) {
  const url = mapsLink(urlRaw);
  if (urlRaw.trim() && !url) return $(err).textContent = "Das ist kein Google-Maps-Link. Tipp in Google Maps auf Teilen und füg den Link hier ein.";
  if (url.length > 1000) return $(err).textContent = "Der Link ist zu lang. Nimm bitte den kurzen Link über Teilen.";
  v.url = url;
  for (const k in v) if (!v[k]) v[k] = null;
  const id = editing;
  if (!id) { Object.assign(v, { uid: store.uid, by: me.name }); for (const k in v) if (v[k] === null) delete v[k]; }
  $(dlg).close();
  const key = id || store.key();
  if (await act(id ? store.update(kind + "/" + id, v) : store.set(kind + "/" + key, v)) && !id && kind === "events") answer(key, true);
}
$("event-form").onsubmit = e => { e.preventDefault(); const f = k => $("e-" + k).value.trim(); if (!f("title")) return $("e-err").textContent = "Bitte eintragen, was ihr vorhabt."; saveForm("events", "dlg-event", "e-err", { title: f("title"), date: f("date"), time: f("time"), place: f("place"), note: f("note") }, f("url")); };
$("place-form").onsubmit = e => { e.preventDefault(); const f = k => $("p-" + k).value.trim(); if (!f("name")) return $("p-err").textContent = "Bitte einen Namen eintragen."; saveForm("places", "dlg-place", "p-err", { name: f("name"), address: f("address"), note: f("note") }, f("url")); };
for (const [b, kind, dlg] of [["e-del", "events", "dlg-event"], ["p-del", "places", "dlg-place"]])
  $(b).onclick = () => { if (!delArmed) { delArmed = true; $(b).textContent = "Für alle löschen?"; return; } $(dlg).close(); act(store.set(kind + "/" + editing, null)); };
$("p-geo").onclick = () => {
  if (!navigator.geolocation) return $("p-err").textContent = "Dieses Gerät gibt keinen Standort weiter.";
  $("p-err").textContent = "Standort wird gesucht …";
  navigator.geolocation.getCurrentPosition(p => { $("p-address").value = p.coords.latitude.toFixed(5) + "," + p.coords.longitude.toFixed(5); $("p-url").value = ""; $("p-err").textContent = ""; },
    () => $("p-err").textContent = "Standort nicht verfügbar. Erlaub den Zugriff oder gib eine Adresse ein.", { enableHighAccuracy: true, timeout: 15000 });
};
$("chat-form").onsubmit = async e => {
  e.preventDefault();
  const t = $("chat-text").value.trim();
  if (!t || !needGroup()) return;
  $("chat-text").value = ""; $("msgs").scrollTop = $("msgs").scrollHeight;
  if (!await act(store.set("messages/" + store.key(), { uid: store.uid, name: me.name, text: t, ts: store.now() })) && !$("chat-text").value) $("chat-text").value = t;
};
$("chat-text").onkeydown = e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing && matchMedia("(pointer:fine)").matches) { e.preventDefault(); $("chat-form").requestSubmit(); } };

function ics(e) {
  const t = s => String(s || "").replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/([,;])/g, "\\$1"), d = e.date.replace(/-/g, "");
  const k = e.maps ? { q: e.maps } : known(e.place), link = mapsLink(e.url) || mapsLink(k?.url) || (k?.q ? search(k.q) : "");
  const txt = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Trnava gemeinsam//DE", "BEGIN:VEVENT", "UID:" + e.id + "@trnava-gemeinsam", "DTSTAMP:" + new Date().toISOString().replace(/[-:]|\.\d+/g, ""),
    ...(e.time ? [`DTSTART:${d}T${e.time.replace(":", "")}00`, ...(e.kind === "uni" ? [] : ["DURATION:PT1H"])] : ["DTSTART;VALUE=DATE:" + d]), "SUMMARY:" + t(e.title), "LOCATION:" + t(e.place), "DESCRIPTION:" + t([e.note, link].filter(Boolean).join("\n")), "END:VEVENT", "END:VCALENDAR", ""].join("\r\n");
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([txt], { type: "text/calendar" })); a.download = "termin.ics"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4);
}

document.addEventListener("click", e => {
  const b = e.target.closest("[data-act]"); if (!b) return;
  const { id, name } = b.dataset;
  const toggle = p => { if (needGroup()) act(store.set(`${p}/${store.uid}`, b.getAttribute("aria-pressed") === "true" ? null : me.name)); };
  ({
    join: () => openJoin(),
    close: () => b.closest("dialog").close(),
    "new-event": () => openEvent({ date: b.dataset.day }),
    "edit-event": () => openEvent(S.events[id], id),
    "new-place": () => openPlace(),
    "edit-place": () => openPlace(S.places[id], id),
    meet: () => openEvent({ title: "Treffen", place: name }),
    "from-town": () => { const t = D.events.find(x => x.id === id); openEvent({ title: t.titel.slice(0, 100), date: b.dataset.day, time: t.zeit, place: t.ort }); },
    yes: () => answer(id, true),
    no: () => answer(id, false),
    star: () => toggle("stars/" + id),
    ics: () => ics(agenda().find(x => x.id === id)),
    "del-msg": () => { if (armed === id) { armed = null; act(store.set("messages/" + id, null)); } else { armed = id; renderChat(); } }
  })[b.dataset.act]?.();
});

/* ---------- Start ---------- */
show();
renderAll();
const saved = LS.get("me");
if (saved?.name && (!online || saved.code) && (!invite || invite === saved.code)) {
  // Zuletzt bekannte Einträge sofort zeigen, auch ohne Netz.
  const c = LS.get("cache");
  if (online && c?.code === saved.code) { S = { ...structuredClone(EMPTY), ...c.S }; ghost = true; renderAll(); }
  let busy = false;
  const go = async () => {
    if (store || busy || !LS.get("me")) return;
    busy = true;
    if (online) $("status").textContent = "Verbinde …";
    try { await join(saved.name, saved.code); }
    catch (e) {
      if (e.offline || /network/i.test(e.code || "") || !navigator.onLine) { renderStatus(); $("status").textContent = "Offline"; setTimeout(go, 20000); }
      else { ghost = false; S = structuredClone(EMPTY); renderAll(); openJoin(joinError(e)); }
    }
    busy = false;
  };
  addEventListener("online", go);
  go();
}
if ("serviceWorker" in navigator && isSecureContext) navigator.serviceWorker.register("sw.js");
}
