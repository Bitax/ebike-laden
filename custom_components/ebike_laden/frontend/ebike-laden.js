/* E-Bike Laden – Oberfläche (App-Seite und Dashboard-Karte) für Home Assistant.
   Beide sprechen über ebike_laden/* mit dem Hintergrunddienst. */
{
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const nf = (v, d = 0) => Number(v).toLocaleString("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d });
const eur = v => nf(v, 2) + " €";
const kwh = wh => nf(wh / 1000, 2) + " kWh";
const clock = t => new Date(t).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
const day = t => new Date(t).toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "short" });
const dur = ms => { const m = Math.max(0, Math.round(ms / 6e4)), h = Math.floor(m / 60); return h ? `${h} h ${String(m % 60).padStart(2, "0")} min` : `${m} min`; };
const num = s => { const v = parseFloat(String(s).replace(",", ".")); return Number.isFinite(v) ? v : NaN; };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

const REASON = {
  ziel: ["Ladeziel erreicht", "ok"], voll: ["Akku voll", "ok"], hand: ["Von Hand gestoppt", "mut"],
  aus: ["Steckdose wurde ausgeschaltet", "warn"], strom: ["Kein Strom mehr geflossen", "warn"],
  zeit: ["Höchstzeit erreicht", "warn"], offline: ["Steckdose nicht erreichbar", "bad"],
};
const TARGETS = [[80, "Schont den Akku", "t1"], [90, "Etwas mehr Reserve", "t2"], [100, "Für lange Touren", "t3"]];

const ic = (d, s = 22) => `<svg class="ic" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const I = {
  bolt: '<path d="M13 2.5 5 13.5h6L10 21.5l9-12h-6.2z"/>',
  list: '<path d="M12 7v5l3.2 2M4.5 12a7.5 7.5 0 1 0 2.4-5.5M4 4.5v3.6h3.6"/>',
  stat: '<path d="M5 20v-7M12 20V5M19 20v-10"/>',
  gear: '<path d="M4 7h9M17.5 7H20M4 17h2.500M11 17h9"/><circle cx="15.200" cy="7" r="2.300"/><circle cx="8.800" cy="17" r="2.300"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  bat: '<rect x="3" y="7.500" width="15.500" height="9" rx="2.200"/><path d="M21.200 10.800v2.400M6.500 10.500v3M10 10.500v3"/>',
  plug: '<path d="M8.500 3v5M15.500 3v5M6 8h12v3.500a6 6 0 0 1-12 0zM12 17.500V21"/>',
  stop: '<rect x="7" y="7" width="10" height="10" rx="2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>',
  x: '<path d="m6 6 12 12M18 6 6 18"/>', edit: '<path d="m5 19 1-4L16 5l3 3L9 18zM14 7l3 3"/>',
  go: '<path d="m9 5 7 7-7 7"/>',
};

const socColor = s => s < 15 ? "var(--bad)" : s < 35 ? "var(--o)" : "var(--g)";

/* Eigene Zeichnungen. Je Typ: Räder [x, y, r, Reifenbreite], Rahmenrohre [Pfad, Breite], Akku, Kurbel, Stromanschluss */
const COLORS = [["Weiß", "#f2f3f1"], ["Silber", "#b4bcc0"], ["Grau", "#7b858a"], ["Anthrazit", "#3d464b"], ["Schwarz", "#1b1e20"], ["Rot", "#d1242b"], ["Weinrot", "#7c1f33"], ["Koralle", "#f0695a"], ["Orange", "#ee7a16"], ["Kupfer", "#a85a32"], ["Gold", "#c79a2c"], ["Gelb", "#f5cc1d"], ["Limette", "#a4cf2a"], ["Grün", "#2f9a45"], ["Dunkelgrün", "#1d5237"], ["Petrol", "#2b7d6b"], ["Mint", "#8fdcc0"], ["Türkis", "#18a7b5"], ["Hellblau", "#7fbfe8"], ["Blau", "#2166c9"], ["Dunkelblau", "#1d2f63"], ["Violett", "#6a3fb0"], ["Flieder", "#b79be0"], ["Pink", "#dd2f86"], ["Rosa", "#f4aac4"], ["Beige", "#d8c7a3"], ["Braun", "#6d4a33"]];
const T = "var(--tyre)", R = "var(--rim)", S = "var(--frame2)", ln = (d, c, w, x = "") => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${x}/>`;
const fender = (x, y, r, a, b) => { const P = t => `${(x + r * Math.cos(t * Math.PI / 180)).toFixed(1)} ${(y + r * Math.sin(t * Math.PI / 180)).toFixed(1)}`; return `M${P(a)}A${r} ${r} 0 0 1 ${P(b)}`; };
const rack = (x, y) => ln(`M${x} ${y}H${x + 84}M94 170 ${x + 22} ${y}`, T, 5);
const BIKES = {
  mtb: { n: "MTB", w: [[94, 166, 59, 12, 1], [326, 166, 59, 12, 1]], crank: [188, 168], port: [170, 134], bat: "M208 146 264 90",
    back: ln("M94 166 168 101M94 166 188 170", S, 8) + ln("M287 96 326 166", S, 11) + ln("M279 82 299 118", R, 8) + ln("M157 78 148 44", T, 6),
    f: [["M157 78 183 160", 12], ["M160 88C200 88 240 78 270 68", 11], ["M268 60 280 84", 16], ["M274 80 190 164", 27]],
    top: ln("M168 101 211 121", T, 8) + `<path d="M178 106 200 116" stroke="var(--o)" stroke-width="10" stroke-dasharray="2 3"/>` + ln("M268 60 264 46 282 40M264 46 252 44", T, 6) + ln("M124 41C138 37 154 40 172 43", T, 9) },
  trekking: { n: "Trekkingrad", w: [[94, 168, 57, 7], [328, 168, 57, 7]], crank: [190, 172], port: [172, 130], bat: "M213 149 267 98",
    back: ln("M94 168 163 90M94 168 190 174", S, 7) + ln("M289 104 328 168", S, 9) + ln("M158 76 151 46", T, 6) + rack(70, 98),
    f: [["M158 74 188 168", 11], ["M161 86 276 72", 10], ["M272 58 286 98", 14], ["M279 88 194 168", 24], [fender(94, 168, 65, 175, 305), 5], [fender(328, 168, 65, 215, 350), 5]],
    top: ln("M272 58 268 40M248 40 272 38", T, 6) + ln("M128 44C142 40 156 42 172 45", T, 9) + `<circle cx="292" cy="72" r="7" fill="#f7d774" stroke="${T}" stroke-width="3"/>` },
  tief: { n: "Tiefeinsteiger", w: [[94, 168, 57, 8], [328, 168, 57, 8]], crank: [192, 174], port: [74, 92], bat: "M78 92H146",
    back: ln("M94 168 160 96M94 168 190 176", S, 7) + ln("M292 100 328 168", S, 9) + ln("M154 76 146 42", T, 6) + rack(70, 103),
    f: [["M154 74 190 170", 12], ["M282 76C262 122 236 162 192 174", 23], ["M276 52 291 98", 15], [fender(94, 168, 65, 175, 305), 5], [fender(328, 168, 65, 215, 350), 5]],
    top: ln("M276 52 271 30M271 30C258 26 246 30 236 35", T, 6) + ln("M122 40C136 34 154 38 170 42", T, 11) + `<circle cx="297" cy="66" r="7" fill="#f7d774" stroke="${T}" stroke-width="3"/>` },
  holland: { n: "Hollandrad", w: [[92, 166, 60, 7], [330, 166, 60, 7]], crank: [192, 174], port: [68, 86], bat: "M72 86H140",
    back: ln("M92 166 160 92M92 166 190 176", S, 6) + ln("M290 96C298 130 312 146 330 166", S, 8) + ln("M152 70 145 38", T, 6) + rack(64, 97) + `<path d="M92 166 44 130A60 60 0 0 1 134 124Z" fill="var(--frame)" opacity=".35"/>`,
    f: [["M152 68 191 172", 10], ["M280 60C262 92 222 120 178 128", 9], ["M286 84C268 122 238 162 192 174", 11], ["M276 48 290 96", 13], [fender(92, 166, 68, 178, 300), 6], [fender(330, 166, 68, 212, 352), 6], ["M100 170 190 174", 17]],
    top: ln("M276 48 270 22M270 22C252 12 236 24 220 36", T, 6) + ln("M118 36C132 29 152 34 166 38", "#8a5a36", 11) + ln("M296 46h46l-6 34h-34zM298 57h42M301 68h37M312 46l2 34M326 46l-2 34", "#a9794a", 3.5) },
  kinder: { n: "Kinderrad", w: [[122, 186, 40, 9], [298, 186, 40, 9]], crank: [206, 188], port: [196, 160], bat: "M222 166 258 128",
    back: ln("M122 186 178 120M122 186 206 188", S, 7) + ln("M273 128 298 186", S, 9) + ln("M176 102 171 82", T, 6) + ln("M122 186 92 40", T, 2.5) + `<path d="M92 40 58 52 96 66Z" fill="var(--o)"/>`,
    f: [["M176 102 204 182", 11], ["M180 128C214 138 244 126 264 106", 9], ["M258 88 272 124", 14], ["M266 120 208 182", 23], [fender(122, 186, 47, 185, 310), 5], [fender(298, 186, 47, 215, 345), 5]],
    top: ln("M258 88 252 62M232 60 258 56", T, 6) + ln("M152 80C164 76 178 78 190 81", T, 10) + `<circle cx="246" cy="53" r="5" fill="#f5cc1d"/>` },
  lasten: { n: "Lastenrad", w: [[78, 170, 55, 8], [368, 188, 37, 8]], crank: [160, 178], port: [146, 136], bat: "M172 158 205 112",
    back: ln("M78 170 134 98M78 170 160 178", S, 7) + ln("M346 150 368 188", S, 9) + ln("M130 78 123 46", T, 6),
    f: [["M130 76 158 174", 11], ["M134 92 212 80", 9], ["M206 62 218 98", 13], ["M212 94 163 172", 22], ["M162 180 300 188 340 146", 11], [fender(78, 170, 63, 180, 305), 5]],
    top: `<path d="M226 92H338L322 172H238Z" fill="#b98550" stroke="#7d5530" stroke-width="4" stroke-linejoin="round"/>` + ln("M232 118H333M236 144H328", "#7d5530", 2.5) + ln("M206 62 201 38M178 42C186 34 196 34 206 36", T, 6) + ln("M100 45C114 40 130 42 144 45", T, 9) },
};
const hex = c => /^#[0-9a-f]{6}$/i.test(c) ? c : "#2b7d6b";

/* Wo der Akku sitzt. Ohne Auswahl gilt, was zum Fahrradtyp passt */
const SPOTS = [["unterrohr", "Unterrohr"], ["rahmen", "Im Rahmen"], ["gepaeck", "Gepäckträger"], ["sitzrohr", "Sitzrohr"], ["doppel", "Doppelakku"]];
const DOWN = { mtb: "M208 146 264 90", trekking: "M213 149 267 98", tief: "M272 100C260 126 244 148 220 164", holland: "M276 104C262 130 246 150 222 164", kinder: "M222 166 258 128", lasten: "M172 158 205 112" };
const ON_RACK = { mtb: "M80 90H146", trekking: "M80 92H148", tief: "M78 92H146", holland: "M72 86H140", kinder: "M104 128H158", lasten: "M62 96H128" };
// Gepäckträger für Räder, die keinen gezeichnet haben: x, y, Radachse x, y, Länge
const RACK = { mtb: [70, 96, 94, 166, 84], kinder: [98, 134, 122, 186, 66], lasten: [54, 102, 78, 170, 80] };
const spotOf = b => SPOTS.some(x => x[0] === b.spot) ? b.spot : b.type === "tief" || b.type === "holland" ? "gepaeck" : "unterrohr";
const seatSpot = B => {
  const [x1, y1, x2, y2] = B.f[0][0].match(/[\d.]+/g).map(Number), l = Math.hypot(x2 - x1, y2 - y1), nx = -(y2 - y1) / l * 14, ny = (x2 - x1) / l * 14;
  const at = t => `${(x1 + (x2 - x1) * t + nx).toFixed(1)} ${(y1 + (y2 - y1) * t + ny).toFixed(1)}`;
  return `M${at(.74)} ${at(.3)}`;
};
const bike = (soc, charging, b = {}) => {
  const type = BIKES[b.type] ? b.type : "mtb", B = BIKES[type], [cx, cy] = B.crank, sp = spotOf(b);
  const cells = sp === "gepaeck" ? [ON_RACK[type]] : sp === "sitzrohr" ? [seatSpot(B)] : sp === "doppel" ? [DOWN[type], ON_RACK[type]] : [DOWN[type]];
  const rk = (sp === "gepaeck" || sp === "doppel") && RACK[type], rackLn = rk ? ln(`M${rk[0]} ${rk[1]}H${rk[0] + rk[4]}M${rk[2]} ${rk[3]} ${rk[0] + 22} ${rk[1]}`, T, 5) : "";
  const [px, py] = cells[0] === B.bat ? B.port : cells[0].match(/[\d.]+/g).slice(0, 2).map(Number), cable = `M-10 226C${px - 120} 190 ${px - 60} ${py - 10} ${px} ${py}`;
  const lvl = `class="lvl" pathLength="100" style="stroke-dasharray:${soc > 0 ? Math.max(1, soc).toFixed(1) : 0} 200"`;
  const cell = d => sp === "rahmen" ? ln(d, "var(--cell)", 10) + ln(d, socColor(soc), 6, lvl) : ln(d, "var(--edge)", 18) + ln(d, "var(--cell)", 15) + ln(d, socColor(soc), 9, lvl);
  const wheel = ([x, y, r, t, k]) => `${k ? `<circle cx="${x}" cy="${y}" r="${r + .5}" fill="none" stroke="${T}" stroke-width="3.5" stroke-dasharray="4 3.500"/>` : ""}<circle cx="${x}" cy="${y}" r="${r - t / 2}" fill="none" stroke="${T}" stroke-width="${k ? t - 3 : t}"/><circle cx="${x}" cy="${y}" r="${r - t - 1}" fill="none" stroke="${R}" stroke-width="3"/><path d="${Array.from({ length: 14 }, (_, i) => `M${x} ${y}L${(x + (r - t) * Math.cos(i * Math.PI / 7)).toFixed(1)} ${(y + (r - t) * Math.sin(i * Math.PI / 7)).toFixed(1)}`).join("")}" stroke="var(--spoke)" stroke-width="1"/><circle cx="${x}" cy="${y}" r="${r * .26}" fill="none" stroke="${R}" stroke-width="2.500" stroke-dasharray="5 2"/><circle cx="${x}" cy="${y}" r="5" fill="${T}"/>`;
  return `<svg class="bike" viewBox="0 0 420 246" role="img" aria-label="${B.n}, Akku bei ${Math.round(soc)} Prozent" style="--frame:${hex(b.color)}"><ellipse cx="216" cy="228" rx="184" ry="7" fill="var(--shade)"/>
  ${B.w.map(wheel).join("")}${B.back}${rackLn}${B.f.map(([d, w]) => ln(d, "var(--edge)", w + 3)).join("")}${B.f.map(([d, w]) => ln(d, "var(--frame)", w)).join("")}
  ${cells.map(cell).join("")}
  ${B.top}<circle cx="${cx}" cy="${cy}" r="18" fill="var(--motor)"/><circle cx="${cx}" cy="${cy}" r="12" fill="none" stroke="${R}" stroke-width="2.500" stroke-dasharray="3 2"/>${ln(`M${cx} ${cy}l20 18h12M${cx} ${cy}l-20 -18h-12`, T, 5)}
  ${charging ? ln(cable, "var(--g)", 4) + ln(cable, "var(--card)", 2, 'class="flow" stroke-dasharray="5 15"') : ""}</svg>`;
};

/* ── Eigenes Fahrradbild: unten bündig, mindestens im Querformat, damit hohe Bilder die Seite nicht sprengen ── */
const geo = m => { const W = Math.max(m.w, m.h * 1.4), iw = m.w * m.size, ih = m.h * m.size; return { W, H: m.h, iw, ih, ox: (W - iw) / 2, oy: m.h - ih, k: W / 420 }; };
const photo = (url, m, soc, charging, key, edit) => {
  const { W, H, iw, ih, ox, oy, k } = geo(m), P = m.pts.map(([x, y]) => [ox + x * iw, oy + y * ih]), pp = P.map(p => p.map(v => v.toFixed(1)).join(",")).join(" ");
  const ys = P.map(p => p[1]), lo = Math.max(...ys), y = lo - (lo - Math.min(...ys)) * clamp(soc, 0, 100) / 100, c = socColor(soc);
  return `<svg class="bike pic${edit ? " ed" : ""}" viewBox="0 0 ${W.toFixed(0)} ${H}" role="img" aria-label="${edit ? "Bild mit Akku-Markierung" : `Fahrrad, Akku bei ${Math.round(soc)} Prozent`}">
  <defs><clipPath id="${key}c"><polygon points="${pp}"/></clipPath><filter id="${key}g" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${(4 * k).toFixed(1)}"/></filter></defs>
  <ellipse cx="${(W / 2).toFixed(1)}" cy="${(H - 5 * k).toFixed(1)}" rx="${(iw * .44).toFixed(1)}" ry="${(7 * k).toFixed(1)}" fill="var(--shade)"/><image href="${url}" x="${ox.toFixed(1)}" y="${oy.toFixed(1)}" width="${iw.toFixed(1)}" height="${ih.toFixed(1)}"/>
  <rect clip-path="url(#${key}c)" x="0" y="${y.toFixed(1)}" width="${W.toFixed(0)}" height="${H}" fill="${c}" opacity="${m.alpha}" class="lvl"/>
  ${charging && !edit ? `<polygon points="${pp}" fill="none" stroke="var(--g)" stroke-width="${(7 * k).toFixed(1)}" filter="url(#${key}g)" class="glow"/>` : ""}
  ${edit ? `<polygon points="${pp}" fill="none" stroke="var(--pri)" stroke-width="${(2.5 * k).toFixed(1)}" stroke-dasharray="${(8 * k).toFixed(1)} ${(5 * k).toFixed(1)}" stroke-linejoin="round"/>${P.map(([x, y], i) => `<circle data-h="${i}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(11 * k).toFixed(1)}" fill="#fff" stroke="var(--pri)" stroke-width="${(4 * k).toFixed(1)}" aria-label="Ecke ${i + 1} vom Akku"/>`).join("")}`
    : `<polygon points="${pp}" fill="none" stroke="${c}" stroke-opacity="${Math.max(.45, m.alpha)}" stroke-width="${(2.2 * k).toFixed(1)}" stroke-linejoin="round"/>`}</svg>`;
};
const pick = m => ({ w: m.w, h: m.h, pts: m.pts, size: m.size, alpha: m.alpha }); // nur was beim Speichern zählt
const IMGS = {}; // geladene Bilder je Akku, von App und Karten gemeinsam genutzt

/* Weißen Hintergrund vom Rand aus durchsichtig machen, dazu rein weiße Lücken im Rahmen. Kleine weiße Stellen am Rad bleiben stehen */
const clearWhite = (px, w, h) => {
  const white = i => Math.min(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]) > 226, done = new Uint8Array(w * h), st = [];
  for (let x = 0; x < w; x++) st.push(x, (h - 1) * w + x); for (let y = 0; y < h; y++) st.push(y * w, y * w + w - 1);
  const pure = i => Math.min(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]) > 247;
  for (let y = 4; y < h - 4; y += 2) for (let x = 4; x < w - 4; x += 2) { const i = y * w + x; if (pure(i) && pure(i - 4) && pure(i + 4) && pure(i - 4 * w) && pure(i + 4 * w) && pure(i - 4 * w - 4) && pure(i + 4 * w + 4)) st.push(i); }
  while (st.length) { const i = st.pop(); if (done[i] || !white(i)) continue; done[i] = 1; px[i * 4 + 3] = 0; const x = i % w; if (x > 0) st.push(i - 1); if (x < w - 1) st.push(i + 1); if (i >= w) st.push(i - w); if (i < w * (h - 1)) st.push(i + w); }
  for (let i = 0; i < w * h; i++) if (!done[i]) { const x = i % w; if ((x > 0 && done[i - 1]) || (x < w - 1 && done[i + 1]) || (i >= w && done[i - w]) || (i < w * (h - 1) && done[i + w])) { const m = Math.min(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]); px[i * 4 + 3] = clamp((255 - m) * 4, 40, 255); } }
};
const whiteEdges = (px, w, h) => { let n = 0, t = 0; const chk = i => { t++; if (Math.min(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]) > 226) n++; }; for (let x = 0; x < w; x += 3) { chk(x); chk((h - 1) * w + x); } for (let y = 0; y < h; y += 3) { chk(y * w); chk(y * w + w - 1); } return n / t > .85; };

/* ── Restzeit: gelernte Ladeleistung je 5-%-Schritt, beim Laden an die aktuelle Leistung angepasst ── */
const fore = (b, from, to, ratio = 1) => {
  const out = [[0, from, b.curve[Math.min(19, from / 5 | 0)] * ratio]]; let t = 0, p = from;
  while (p < to - 1e-6) { const n = Math.min(to, Math.floor(p + 1 + 1e-9)), w = b.curve[Math.min(19, p / 5 | 0)] * ratio; t += (n - p) / 100 * b.wh / b.eff / w * 36e5; p = n; const i = Math.min(19, Math.max(0, p / 5 - .5)), a = Math.floor(i), z = Math.min(19, a + 1); out.push([t, p, (b.curve[a] + (b.curve[z] - b.curve[a]) * (i - a)) * ratio]); }
  return out;
};
const L = 40, RR = 10;

const bars = soc => `<span class="bars" aria-hidden="true">${[0, 1, 2, 3, 4].map(i => `<i style="--f:${clamp((soc - i * 20) * 5, 0, 100)}%;--bc:${socColor(soc)}"></i>`).join("")}</span>`;

/* DOM angleichen statt neu zu bauen: Regler und Textfelder behalten so den Fokus */
const morph = (a, b) => {
  const A = [...a.childNodes], B = [...b.childNodes];
  B.forEach((n, i) => {
    const o = A[i];
    if (!o) return a.appendChild(n);
    if (o.nodeType !== n.nodeType || o.nodeName !== n.nodeName || (o.dataset?.k !== n.dataset?.k)) return o.replaceWith(n);
    if (n.nodeType !== 1) { if (o.data !== n.data) o.data = n.data; return; }
    for (const t of [...o.attributes]) if (!n.hasAttribute(t.name)) o.removeAttribute(t.name);
    for (const t of n.attributes) if (o.getAttribute(t.name) !== t.value) o.setAttribute(t.name, t.value);
    morph(o, n);
    if (n.nodeName === "INPUT") { const v = n.getAttribute("value") ?? ""; if (o.type === "checkbox") o.checked = n.hasAttribute("checked"); else if (o.value !== v) o.value = v; }
    if (n.nodeName === "SELECT") { const v = n.querySelector("[selected]")?.value ?? ""; if (o.value !== v) o.value = v; }
  });
  A.slice(B.length).forEach(n => n.remove());
};

const BASE = `
:host{display:block;font:16px/1.45 -apple-system,BlinkMacSystemFont,"SF Pro Text",system-ui,"Segoe UI",sans-serif;font-variant-numeric:tabular-nums;color:var(--ink);
--bg:#f1f3f2;--card:#fff;--ink:#15191b;--mut:#5c6669;--line:#e1e5e4;--soft:#eef1f0;--pri:#17624f;--onpri:#fff;
--g:#1b8150;--b:#1f6fb2;--o:#b25a00;--v:#7a4bb5;--bad:#c2332b;
--tyre:#20262a;--rim:#59646a;--spoke:#aeb7ba;--frame:#2b7d6b;--edge:color-mix(in srgb,var(--frame) 72%,#000);--frame2:#8f9a9e;--cell:#20262a;--motor:#3a4348;--shade:#0000001a;--hill:#e3e8e6}
:host([dark]){--bg:#0e1213;--card:#1a2021;--ink:#f0f4f3;--mut:#9eabab;--line:#2c3536;--soft:#252d2e;--pri:#5fd0a6;--onpri:#06231a;
--g:#55cf8c;--b:#6db6f2;--o:#f2a24d;--v:#bd98f0;--bad:#ff8078;
--tyre:#59656a;--rim:#8d9a9f;--spoke:#465156;--edge:color-mix(in srgb,var(--frame) 66%,#fff);--frame2:#808d92;--cell:#0e1213;--motor:#2d3639;--shade:#00000066;--hill:#171d1e}
*{box-sizing:border-box;min-width:0}h1,h2,h3,p{margin:0}
button,input,select{font:inherit;color:inherit}button{cursor:pointer;border:0;background:none;padding:0;-webkit-tap-highlight-color:transparent}
button:focus-visible,input:focus-visible,select:focus-visible{outline:3px solid var(--b);outline-offset:2px}button:disabled{opacity:.4;cursor:default}
.ic{flex:none;display:block}.mut{color:var(--mut)}.ok{color:var(--g)}.warn{color:var(--o)}.bad{color:var(--bad)}
.row{display:flex;align-items:center;gap:10px}.sp{justify-content:space-between}.grow{flex:1}
.bars{display:inline-flex;gap:3px}.bars i{width:7px;height:18px;border-radius:2px;background:linear-gradient(to top,var(--bc) var(--f),var(--line) 0)}
.bike{--edge:color-mix(in srgb,var(--frame) 72%,#000);display:block;width:100%;overflow:visible}:host([dark]) .bike{--edge:color-mix(in srgb,var(--frame) 66%,#fff)}.lvl{transition:stroke-dasharray .4s,y .4s}.glow{animation:gw 1.6s ease-in-out infinite alternate}@keyframes gw{from{opacity:.2}to{opacity:.9}}.flow{animation:fl 1.2s linear infinite}@keyframes fl{to{stroke-dashoffset:-20}}
input[type=range]{-webkit-appearance:none;appearance:none;width:100%;height:44px;margin:0;background:none;cursor:pointer}
input[type=range]::-webkit-slider-runnable-track{height:12px;border-radius:6px;background:linear-gradient(to right,var(--rc,var(--g)) var(--p),var(--line) 0)}
input[type=range]::-moz-range-track{height:12px;border-radius:6px;background:linear-gradient(to right,var(--rc,var(--g)) var(--p),var(--line) 0)}
input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:28px;height:28px;margin-top:-8px;border-radius:50%;background:#fff;border:1px solid #0002;box-shadow:0 2px 6px #0004}
input[type=range]::-moz-range-thumb{width:28px;height:28px;border-radius:50%;background:#fff;border:1px solid #0002;box-shadow:0 2px 6px #0004}
.step{flex:none;width:44px;height:44px;border-radius:50%;background:var(--soft);display:grid;place-items:center}
.chips{display:flex;flex-wrap:wrap;gap:8px}.chip{min-height:44px;padding:6px 14px;border-radius:14px;background:var(--soft);text-align:left;line-height:1.25;border:2px solid transparent}
.chip small{display:block;font-size:13px;color:var(--mut)}.chip[aria-pressed=true]{border-color:var(--pri);background:var(--card)}
.tg{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}.tg button{--c:var(--g);min-height:54px;border-radius:12px;background:color-mix(in srgb,var(--c) 17%,var(--card));color:var(--c);font-weight:700;font-size:16px;border:2px solid transparent}
.tg button[aria-pressed=true]{background:var(--c);color:var(--card)}.tg .t2{--c:var(--b)}.tg .t3{--c:var(--o)}.tg .t4{--c:var(--v)}
.btn{min-height:50px;padding:0 20px;border-radius:14px;background:var(--pri);color:var(--onpri);font-weight:650;display:inline-flex;align-items:center;justify-content:center;gap:8px}
.btn.sec{background:var(--soft);color:var(--ink)}.btn.red{background:var(--bad);color:var(--card)}
.prog{position:relative;height:14px;border-radius:7px;background:var(--line);overflow:hidden}.prog i{position:absolute;inset-block:0;border-radius:7px}
.err{color:var(--bad);font-size:15px}
.cv{touch-action:pan-y;cursor:crosshair;display:block;width:100%}.cv text{font-size:13px;fill:var(--mut)}.cv .h{fill:var(--ink);font-weight:650;font-size:14px}.cvr{min-height:24px;font-weight:650}
@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}`;

class Base extends HTMLElement {
  constructor() { super(); this.attachShadow({ mode: "open" }); this.cw = {}; this.ui = { soc: {}, target: null, custom: 85, isCustom: false, err: "" }; this._bound = false; }
  set hass(h) {
    this._hass = h; this.toggleAttribute("dark", this.isDark());
    this.link();
  }
  get hass() { return this._hass; }
  /* Dauerhafte Verbindung zum Hintergrunddienst. Ist er noch nicht bereit, alle 5 Sekunden neu versuchen */
  link() {
    if (this._sub || !this._hass || !this.isConnected) return;
    const my = this._sub = {};
    this._hass.connection.subscribeMessage(s => { if (this._sub !== my) return; this.s = { history: [], ...this.s, ...s }; this._t0 = s.now; this._rx = performance.now(); this.draw(); }, { type: "ebike_laden/subscribe" })
      .then(u => { if (this._sub === my) this._un = u; else u(); }, () => { if (this._sub !== my) return; this._wait = setTimeout(() => { this._sub = null; this.link(); }, 5000); if (!this.s) this.shadowRoot.innerHTML = `<p style="padding:20px;font:16px system-ui">E-Bike Laden startet noch oder ist nicht eingerichtet.</p>`; });
  }
  connectedCallback() { this.link(); if (this.s) this.draw(); clearInterval(this._iv); this._iv = setInterval(() => this.s && this.draw(), 20000); }
  disconnectedCallback() { const u = this._un; this._un = this._sub = null; clearTimeout(this._wait); clearInterval(this._iv); u?.(); }
  isDark() { const t = this.s?.settings.theme; return t === "dunkel" || (t !== "hell" && !!this._hass?.themes?.darkMode); }
  async call(type, data = {}) { try { this.ui.err = ""; const r = await this._hass.callWS({ type: "ebike_laden/" + type, ...data }); this.draw(); return r ?? true; } catch (e) { this.ui.err = e.message || "Das hat nicht geklappt."; this.draw(); return false; } }
  adv(k) { const g = this.s.settings; return !!g.advanced && g[k] !== false; }
  /* Eigenes Bild nur bei Erweiterter Anzeige. Bis es geladen ist, steht die Zeichnung da */
  img(b) {
    return b?.img?.show && this.adv("images") ? this.imgUrl(b) : null;
  }
  imgUrl(b) {
    const m = b.img, c = IMGS[b.id];
    if (c?.v !== m.v && c?.p !== m.v) {
      IMGS[b.id] = { ...c, p: m.v };
      this._hass.callWS({ type: "ebike_laden/image", item: b.id }).then(r => { IMGS[b.id] = { v: r.v, url: r.data }; this.draw(); }, () => {});
    }
    return c?.url || null;
  }
  pic(b, soc, charging, key) { const u = this.img(b); return u ? photo(u, b.img, soc, charging, key) : bike(soc, charging, b); }
  bat() { const b = this.s.batteries; const w = this.cfg?.akku; return b.find(x => x.id === this.ui.bat) || (w && b.find(x => x.id === w || x.name.toLowerCase() === String(w).trim().toLowerCase())) || b.find(x => this.s.sessions.some(q => q.battery === x.id)) || b.find(x => x.id === this.s.settings.default_battery) || b[0]; }
  ses(b = this.bat()) { return b && this.s.sessions.find(x => x.battery === b.id); }
  busy(id) { return this.s.sessions.find(x => x.socket === id); }
  sock() { const l = this.s.sockets, w = this.cfg?.steckdose; return l.find(x => x.id === this.ui.sock) || (w && l.find(x => (x.id === w || x.name.toLowerCase() === String(w).trim().toLowerCase()) && !this.busy(x.id))) || l.find(x => !this.busy(x.id)) || l[0]; }
  soc(b = this.bat()) { return this.ses(b)?.soc ?? this.ui.soc[b.id] ?? Math.round(b.soc); }
  target() { const q = this.ses(); if (q && !this.ui.isCustom) return q.target; return this.ui.isCustom ? this.ui.custom : this.ui.target ?? this.s.settings.default_target; }
  calc(b = this.bat(), k = this.sock()) {
    const t = this.target(), n = Math.max(0, t - this.soc(b)) / 100 * b.wh, w = n / b.eff;
    return { t, n, w, ms: n > 0 ? fore(b, this.soc(b), t).at(-1)[0] : 0, cost: w / 1000 * this.s.settings.price };
  }
  draw() {
    if (!this.s || !this.shadowRoot) return;
    this.s.now = this._t0 + performance.now() - this._rx;
    this.toggleAttribute("dark", this.isDark());
    const t = document.createElement("div"); t.innerHTML = `<style>${BASE}${this.css}</style>` + this.html();
    morph(this.shadowRoot, t);
    for (const x of this.shadowRoot.querySelectorAll("[data-curve]")) { const w = Math.round(x.clientWidth); if (w > 60 && Math.abs(w - (this.cw[x.dataset.curve] || 0)) > 1) { this.cw[x.dataset.curve] = w; clearTimeout(this._rw); this._rw = setTimeout(() => this.draw()); } }
    if (!this._bound) {
      this._bound = true; const r = this.shadowRoot;
      r.addEventListener("click", e => { const x = e.target.closest?.("[data-a]"); if (x && !x.disabled) this.act(x.dataset.a, x.dataset.v, x); });
      r.addEventListener("input", e => { const x = e.target; if (x.dataset.i) { this.input(x.dataset.i, x.type === "checkbox" ? x.checked : x.value, x); this.draw(); } });
      const mv = e => { const x = e.target.closest?.("[data-curve]"); if (!x) { if (this.ui.cur) { this.ui.cur = null; this.draw(); } return; } const q = x.getBoundingClientRect(); this.ui.cur = { id: x.dataset.curve, f: clamp((e.clientX - q.left - L) / (q.width - L - RR), 0, 1) }; this.draw(); };
      r.addEventListener("pointermove", mv); r.addEventListener("pointerdown", mv); r.addEventListener("focusout", () => setTimeout(() => this.draw())); this.addEventListener("pointerleave", () => { if (this.ui.cur) { this.ui.cur = null; this.draw(); } });
      r.addEventListener("keydown", e => { if (e.key === "Escape" && this.ui.sheet) { this.ui.sheet = null; this.draw(); } });
    }
  }
  input(k, v) { const b = this.bat(); if (k === "soc") this.ui.soc[b.id] = +v; if (k === "custom") this.ui.custom = +v; this.ui.err = ""; }
  act(a, v) {
    const u = this.ui, b = this.bat(); u.err = "";
    if (a === "bat") { u.bat = v; u.isCustom = false; }
    if (a === "sock") u.sock = v;
    if (a === "step") u.soc[b.id] = clamp(this.soc() + +v, 0, 100);
    if (a === "tg") { if (v === "x") { u.isCustom = true; } else { u.isCustom = false; u.target = +v; if (this.ses()) return this.call("set_target", { session: this.ses().id, target: +v }); } }
    if (a === "setcustom") { const q = this.ses(); return this.call("set_target", { session: q.id, target: u.custom }).then(ok => { if (ok) { u.isCustom = false; this.draw(); } }); }
    if (a === "start") return this.start();
    if (a === "stop") { const q = this.ses(); u.sheet = null; return q && this.call("stop", { session: q.id }); }
    this.draw();
  }
  async start() {
    const b = this.bat(), k = this.sock();
    if (!b || !k) { this.ui.err = !b ? "Leg zuerst in den Einstellungen einen Akku an." : "Leg zuerst in den Einstellungen eine Steckdose an."; return this.draw(); }
    const ok = await this.call("start", { battery: b.id, socket: k.id, soc: this.soc(), target: this.target() });
    if (ok) { delete this.ui.soc[b.id]; this.ui.isCustom = false; this.ui.sock = null; this.draw(); }
  }
  targets() {
    const t = this.target(), c = this.ui.isCustom || !TARGETS.some(x => x[0] === t);
    const cv = this.ui.isCustom ? this.ui.custom : t;
    return `<div class="tg" role="group" aria-label="Ladeziel">${TARGETS.map(([p, n, k]) => `<button class="${k}" data-a="tg" data-v="${p}" aria-pressed="${!c && t === p}" aria-label="${p} Prozent, ${n}">${p} %</button>`).join("")}
    <button class="t4" data-a="tg" data-v="x" aria-pressed="${c}">${c ? cv + " %" : "Eigenes"}</button></div>
    ${this.ui.isCustom ? `<div class="row"><input id="custom" type="range" min="10" max="99" data-i="custom" value="${this.ui.custom}" style="--p:${(this.ui.custom - 10) / 89 * 100}%;--rc:var(--v)" aria-label="Eigenes Ladeziel in Prozent">${this.ses() ? `<button class="btn sec" data-a="setcustom">Übernehmen</button>` : ""}</div>` : ""}`;
  }
  socInput() {
    const s = this.soc();
    return `<div class="row"><button class="step" data-a="step" data-v="-1" aria-label="1 Prozent weniger">${ic(I.minus)}</button><input id="soc" type="range" min="0" max="100" data-i="soc" value="${s}" style="--p:${s}%;--rc:${socColor(s)}" aria-label="Aktueller Akkustand in Prozent"><button class="step" data-a="step" data-v="1" aria-label="1 Prozent mehr">${ic(I.plus)}</button></div>`;
  }
  eta(q) { const b = this.s.batteries.find(x => x.id === q.battery); return q.watts > 10 ? fore(b, q.soc, q.target, q.ratio).at(-1)[0] : null; }
  /* Ladekurve: oben Leistung, unten Akkustand, gleiche Zeitachse. pts/fc: [ms, %, W] */
  curve(id, start, pts, fc, target) {
    if (pts.length < 2 && fc.length < 2) return "";
    const W = this.cw[id] || 320, H = 268, all = pts.concat(fc), tm = Math.max(6e4, all.at(-1)[0]), mw = Math.max(50, ...all.map(p => p[2])) * 1.08, st = mw > 400 ? 200 : mw > 160 ? 100 : 50, X = t => L + t / tm * (W - L - RR);
    const A = w => 126 - w / mw * 96, B = v => 240 - v / 100 * 72, path = (l, f, k) => l.map((p, i) => `${i ? "L" : "M"}${X(p[0]).toFixed(1)} ${f(p[k]).toFixed(1)}`).join("");
    const now = pts.at(-1) || fc[0], cu = this.ui.cur?.id === id ? this.ui.cur.f * tm : null, at = cu == null ? now : all.reduce((a, p) => Math.abs(p[0] - cu) < Math.abs(a[0] - cu) ? p : a), isF = cu != null && fc.length && at[0] > (pts.at(-1)?.[0] ?? -1);
    const grid = (y, t) => `<path d="M${L} ${y}H${W - RR}" stroke="var(--line)"/><text x="${L - 7}" y="${y + 4}" text-anchor="end">${t}</text>`, ws = []; for (let w = 0; w <= mw; w += st) ws.push(w);
    const dot = (f, k, c) => `<circle cx="${X(at[0]).toFixed(1)}" cy="${f(at[k]).toFixed(1)}" r="5" fill="${c}" stroke="var(--card)" stroke-width="2"/>`;
    return `<div data-k="cv"><p class="cvr">${clock(start + at[0])} Uhr: ${nf(at[2])} W, ${nf(at[1])} %${isF ? " <span class=\"mut\">(Vorhersage)</span>" : ""}</p><svg class="cv" data-curve="${id}" viewBox="0 0 ${W} ${H}" height="${H}" role="img" aria-label="Ladekurve von ${Math.round(all[0][1])} bis ${Math.round(all.at(-1)[1])} Prozent, ${clock(start)} bis ${clock(start + tm)} Uhr, höchste Leistung ${nf(Math.max(...all.map(p => p[2])))} Watt">
    <text class="h" x="0" y="14">Leistung in Watt</text>${ws.map(w => grid(A(w), w)).join("")}<text class="h" x="0" y="152">Akkustand in %</text>${[0, 50, 100].map(v => grid(B(v), v)).join("")}
    ${target && target < 100 ? `<path d="M${L} ${B(target)}H${W - RR}" stroke="var(--mut)" stroke-dasharray="2 4"/><text x="${W - RR}" y="${B(target) - 5}" text-anchor="end">Ziel ${target} %</text>` : ""}
    ${pts.length > 1 ? `<path d="${path(pts, A, 2)}L${X(now[0]).toFixed(1)} 126L${X(pts[0][0]).toFixed(1)} 126Z" fill="var(--b)" opacity=".13"/>` : ""}
    ${[[A, 2, "var(--b)"], [B, 1, "var(--g)"]].map(([f, k, c]) => `<path d="${path(pts, f, k)}" fill="none" stroke="${c}" stroke-width="2" stroke-linejoin="round"/><path d="${path(fc, f, k)}" fill="none" stroke="${c}" stroke-width="2" stroke-dasharray="5 5"/>`).join("")}
    <path d="M${X(at[0]).toFixed(1)} 24V126M${X(at[0]).toFixed(1)} 162V240" stroke="var(--mut)"/>${dot(A, 2, "var(--b)")}${dot(B, 1, "var(--g)")}
    <text x="${L}" y="262">${clock(start)}</text><text x="${(L + W - RR) / 2}" y="262" text-anchor="middle">${clock(start + tm / 2)}</text><text x="${W - RR}" y="262" text-anchor="end">${clock(start + tm)}</text></svg></div>`;
  }
  liveCurve(q, b) { const t = this.s.now - q.start, p = q.pts.map(x => [x[0] * 6e4, Math.min(100, q.start_soc + x[1] * b.eff / b.wh * 100), x[2]]); if (q.watts > 10) p.push([t, q.soc, q.watts]); return this.curve("live", q.start, p, q.watts > 10 ? fore(b, q.soc, q.target, q.ratio).map(x => [x[0] + t, x[1], x[2]]) : [], q.target); }
  pastCurve(h, id) { const P = h.pts ?? this.ui.pts?.[h.id]; if (!(P?.length > 1)) return ""; const e = h.real_soc ?? h.end_soc, z = P.at(-1)[1] || 1; return this.curve(id, h.start, P.map(x => [x[0] * 6e4, h.start_soc + (e - h.start_soc) * x[1] / z, x[2]]), [], null); }
  miss(h) { return h?.pred ? Math.round(Math.abs(h.end - h.start - h.pred) / 6e4) : null; }
}

/* ───────────── App-Seite ───────────── */
class Panel extends Base {
  css = `
:host{background:var(--bg);min-height:100vh;min-height:100dvh;display:flex;flex-direction:column}
.w{container-type:inline-size;max-width:1040px;width:100%;margin:0 auto;flex:1;padding:env(safe-area-inset-top) 16px 28px}
header{display:flex;align-items:center;justify-content:space-between;padding:12px 0 4px}header h1{font-size:17px;font-weight:650}
.rd{width:44px;height:44px;border-radius:50%;background:var(--card);display:grid;place-items:center}
.hero{text-align:center;position:relative}.hero .bike{width:min(100%,430px);margin:2px auto 0}
.hero:before{content:"";position:absolute;top:96px;height:150px;left:-16px;right:-16px;background:var(--hill);clip-path:polygon(0 55%,14% 22%,27% 48%,44% 4%,60% 42%,76% 14%,100% 50%,100% 100%,0 100%)}.hero>*{position:relative}
.pill{display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:650;padding:3px 11px;border-radius:20px;margin-top:5px;background:color-mix(in srgb,var(--pc) 18%,var(--card));color:var(--pc)}
.vals{display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:6px 18px;margin-top:8px;font-size:17px}.vals b{font-size:26px;letter-spacing:-.02em}
.card{background:var(--card);border-radius:18px;padding:16px;display:grid;gap:12px;align-content:start}.card h3{font-size:16px;font-weight:650}
.g{display:grid;gap:12px;margin-top:18px}.big{font-size:40px;font-weight:700;letter-spacing:-.03em;line-height:1}
.sum{display:grid;grid-template-columns:repeat(auto-fit,minmax(92px,1fr));gap:10px}.sum div span{display:block;font-size:13px;color:var(--mut)}.sum b{font-size:18px}
.lead h2{font-size:26px;letter-spacing:-.02em;line-height:1.15}.lead p{color:var(--mut);margin-top:3px}
nav{position:sticky;z-index:5;bottom:calc(14px + env(safe-area-inset-bottom));margin-bottom:calc(14px + env(safe-area-inset-bottom));display:flex;justify-content:center;gap:10px;pointer-events:none;padding:0 16px}
nav>*{pointer-events:auto}nav .tabs{display:flex;background:var(--card);border-radius:34px;padding:5px;box-shadow:0 6px 26px #0003;border:1px solid var(--line);flex:0 1 330px}
nav .tabs button{flex:1;min-height:54px;border-radius:28px;font-size:13px;display:grid;justify-items:center;align-content:center;gap:1px;color:var(--mut)}nav .tabs [aria-current=page]{background:var(--soft);color:var(--ink);font-weight:650}
.fab{width:66px;height:66px;border-radius:50%;background:var(--pri);color:var(--onpri);display:grid;place-items:center;box-shadow:0 6px 26px #0004;flex:none}.fab.on{background:var(--bad);color:var(--card)}
.it{display:flex;gap:12px;align-items:center;width:100%;text-align:left;min-height:56px;padding:10px 0;border-top:1px solid var(--line)}.it:first-of-type{border:0}.it small{display:block;color:var(--mut);font-size:14px}
.sh{position:fixed;z-index:20;inset:0;background:#0008;display:grid;align-items:end;justify-items:center}.sh>div{background:var(--card);width:min(100%,540px);max-height:88vh;overflow:auto;border-radius:24px 24px 0 0;padding:20px 20px calc(24px + env(safe-area-inset-bottom));display:grid;gap:14px}
.sh h2{font-size:21px}label{display:grid;gap:5px;font-size:15px;color:var(--mut)}input[type=text],select{height:50px;width:100%;border-radius:12px;border:1px solid var(--line);background:var(--bg);padding:0 14px;font-size:16px;color:var(--ink)}
.sw{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:48px;font-size:16px;color:var(--ink)}.sw input{appearance:none;-webkit-appearance:none;width:52px;height:32px;border-radius:16px;background:var(--line);position:relative;margin:0;flex:none;cursor:pointer;transition:.2s}.sw input:after{content:"";position:absolute;width:26px;height:26px;border-radius:50%;left:3px;top:3px;background:#fff;box-shadow:0 1px 4px #0005;transition:.2s}.sw input:checked{background:var(--g)}.sw input:checked:after{left:23px}
.ch{display:flex;align-items:end;gap:8px;height:190px}.ch div{flex:1;height:100%;text-align:center;font-size:13px;color:var(--mut)}.ch i{background:var(--pri);border-radius:7px 7px 2px 2px;min-height:2px}.ch b{color:var(--ink)}
.ch div{display:flex;flex-direction:column;justify-content:flex-end;gap:4px}.ch i{align-self:stretch}
.pk{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:16px}.pk button{display:flex;align-items:center;gap:8px;min-height:60px;padding:6px 10px;border-radius:16px;background:var(--card);border:2px solid transparent;text-align:left;line-height:1.25}.pk [aria-pressed=true]{border-color:var(--pri)}.pk .mb{width:52px}.pk b{font-size:15px;font-weight:650;display:block;overflow-wrap:anywhere}.pk small{font-size:13px;color:var(--mut)}.btn.nx{width:100%;margin-top:8px;background:var(--card)}p.nx{margin-top:8px;font-size:15px}
.two{display:grid;grid-template-columns:1fr 1fr;gap:10px}.mb{width:64px;flex:none}.pv{width:min(260px,80%);margin:-6px auto 0}.lb{font-size:15px;color:var(--mut);margin-bottom:6px}
.bt{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}.bt button{border-radius:14px;background:var(--soft);padding:8px 6px;font-size:13px;border:2px solid transparent}.bt [aria-pressed=true]{border-color:var(--pri);font-weight:650}.bt .bike{margin-bottom:3px}
.sc{display:grid;grid-template-columns:repeat(auto-fill,minmax(44px,1fr));gap:6px;margin-bottom:6px}.sc button,.own{height:44px;display:grid;place-items:center;border-radius:12px;border:2px solid transparent}.sc button:before,.own:before{content:"";width:32px;height:32px;border-radius:50%;background:var(--sw);box-shadow:inset 0 0 0 1px #8886}.sc [aria-pressed=true],.own.on{border-color:var(--ink)}
.own{position:relative;cursor:pointer}.own:before{background:conic-gradient(red,#ff0,#0c0,#0cf,#00f,#f0f,red)}.own input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}.own:focus-within{outline:3px solid var(--b)}h2.pg{font-size:28px;letter-spacing:-.02em;margin-top:14px}
@container(min-width:820px){.home{display:grid;grid-template-columns:1fr 1fr;gap:28px;align-items:start}.home .left{position:sticky;top:8px}.g.c2{grid-template-columns:1fr 1fr;align-items:start}.hero .bike{width:100%;max-width:480px}.hero:before{inset-inline:0;border-radius:20px}}
.sub{display:grid;border-left:3px solid var(--line);padding-left:12px;margin-left:2px}
.ow{display:grid;place-items:center;height:62px;color:var(--mut);margin-bottom:3px}.ow .bike{max-height:62px}.pv.pp{width:min(340px,100%)}
.drop{position:relative;display:flex;align-items:center;gap:12px;padding:14px;border:2px dashed var(--line);border-radius:16px;background:var(--bg);color:var(--ink);cursor:pointer}.drop b{display:block;overflow-wrap:anywhere}.drop small{display:block;color:var(--mut);font-size:14px}.drop .ok{font-weight:650}
.drop input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}.drop:focus-within{outline:3px solid var(--b)}
.stage{position:relative;border-radius:18px;background:var(--bg);overflow:hidden;padding:10px 10px 4px}.stage:before{content:"";position:absolute;left:0;right:0;bottom:0;height:70%;background:var(--hill);clip-path:polygon(0 55%,14% 22%,27% 48%,44% 4%,60% 42%,76% 14%,100% 50%,100% 100%,0 100%)}.stage>*{position:relative}
.ed{touch-action:none}.ed [data-h]{cursor:grab}.hint{display:flex;gap:10px;align-items:center;padding:12px;border-radius:14px;background:color-mix(in srgb,var(--g) 14%,var(--card));color:var(--ink);font-size:15px}
@media(min-width:700px){.sh{align-items:center}.sh>div{border-radius:24px}}`;

  set narrow(v) { if (this._narrow !== v) { this._narrow = v; if (this.s) this.draw(); } }
  html() {
    const u = this.ui, tab = u.tab || "laden", q = this.ses();
    const page = { laden: () => this.home(), verlauf: () => this.history(), statistik: () => this.stats(), einstellungen: () => this.settings() }[tab]();
    const tb = [["laden", "Laden", I.bolt], ["verlauf", "Verlauf", I.list], ["statistik", "Statistik", I.stat]];
    return `<div class="w"><header>${this._narrow || this._hass?.dockedSidebar === "always_hidden" ? `<button class="rd" data-a="menu" aria-label="Menü von Home Assistant öffnen">${ic(I.menu)}</button>` : `<button class="rd" data-a="sheet" data-v="akkus" aria-label="Akku wechseln">${ic(I.bat)}</button>`}<h1>E-Bike Laden</h1><button class="rd" data-a="tab" data-v="einstellungen" aria-label="Einstellungen">${ic(I.gear)}</button></header><main data-k="${tab}">${page}</main></div>
    <nav aria-label="Bereiche"><div class="tabs">${tb.map(([k, n, i]) => `<button data-a="tab" data-v="${k}"${tab === k ? ' aria-current="page"' : ""}>${ic(i)}${n}</button>`).join("")}</div>
    <button class="fab ${q ? "on" : ""}" data-a="${q ? "sheet" : "start"}" data-v="stop" aria-label="${q ? "Laden stoppen" : "Laden starten"}">${ic(q ? I.stop : I.bolt, 30)}</button></nav>${u.sheet ? this.sheet() : "<i hidden></i>"}`;
  }

  home() {
    const s = this.s, b = this.bat();
    if (!b) return `<div class="card" style="margin-top:20px"><h3>Noch kein Akku angelegt</h3><p class="mut">Trag den Namen und die Kapazität deines Akkus ein, dann kann es losgehen.</p><button class="btn" data-a="editbat">Akku anlegen</button></div>`;
    const q = this.ses(b), soc = this.soc(b), k = q ? s.sockets.find(x => x.id === q.socket) : this.sock(), c = this.calc(b, k), left = q && this.eta(q);
    const last = s.history.find(h => h.battery === b.id);
    const st = q ? (q.offline ? ["Steckdose antwortet nicht", "var(--bad)"] : ["Lädt", "var(--g)"]) : ["Bereit", "var(--b)"];
    const free = !this.busy(k?.id);
    return `<div class="home"><section class="hero left"><div>${esc(b.bike || b.name)}</div><span class="pill" style="--pc:${st[1]}">${ic(q ? I.bolt : I.bat, 15)}${st[0]}</span>${this.pic(b, soc, q && q.watts > 10, "hero")}
    <div class="vals"><span class="row">${bars(soc)}<b>${Math.floor(soc)} %</b></span><span class="mut">${q ? (left != null ? `noch ${dur(left)}` : "warte auf Strom") : `${esc(b.name)}, ${nf(b.wh)} Wh`}</span></div>${this.picker(b, q)}</section>
    <section class="g">
    <div class="lead"><h2>${q ? `Lädt bis ${q.target} %` : "Startklar"}</h2><p>${q ? (left != null ? `${esc(b.name)} ist gegen ${clock(s.now + left)} Uhr fertig. Du kannst die App schließen.` : "Prüf, ob das Ladegerät in Steckdose und Akku steckt.") : "Akkustand vom Bike eintragen, Ziel wählen, starten."}</p></div>
    ${u_err(this.ui.err)}
    ${q ? `<div class="card" data-k="run"><div class="row sp"><span class="big">${nf(q.soc, 1)} %</span><span class="mut">${nf(q.watts)} W</span></div>
      <div class="prog"><i style="left:${q.start_soc}%;width:${Math.max(1, q.target - q.start_soc)}%;background:color-mix(in srgb,var(--g) 30%,var(--line))"></i><i style="left:0;width:${q.start_soc}%;background:var(--mut);opacity:.45"></i><i style="left:${q.start_soc}%;width:${Math.max(0, q.soc - q.start_soc)}%;background:var(--g)"></i></div>
      <div class="sum"><div><span>Aus der Steckdose</span><b>${nf(q.wh)} Wh</b></div><div><span>Läuft seit</span><b>${dur(s.now - q.start)}</b></div><div><span>Kosten</span><b>${eur(q.wh / 1000 * s.settings.price)}</b></div></div>
      <p class="mut">Gestartet um ${clock(q.start)} Uhr bei ${q.start_soc} %, Steckdose „${esc(k?.name)}“</p></div>`
      : `<div class="card" data-k="soc"><div class="row sp"><h3>Akkustand jetzt</h3><span class="big">${soc} %</span></div>${this.socInput()}</div>`}
    <div class="card" data-k="tg"><h3>Ladeziel</h3>${this.targets()}</div>
    ${q && this.adv("curve") ? `<div class="card" data-k="kurve"><h3>Ladekurve</h3>${this.liveCurve(q, b)}<p class="mut">Durchgezogen ist gemessen, gestrichelt ist die Vorhersage. ${this.learned(b)}</p></div>` : ""}
    ${q ? `<button class="btn red" data-a="sheet" data-v="stop" data-k="stop">${ic(I.stop)}Laden stoppen</button>` : `<div class="card" data-k="where"><h3>Steckdose</h3><div class="chips">${s.sockets.map(x => `<button class="chip" data-a="sock" data-v="${x.id}" aria-pressed="${x.id === k?.id}" ${this.busy(x.id) ? "disabled" : ""}>${esc(x.name)}<small>${this.busy(x.id) ? "belegt" : x.online ? "frei" : "nicht erreichbar"}</small></button>`).join("") || `<button class="btn sec" data-a="editsock">Steckdose anlegen</button>`}</div></div>
    ${c.n > 0 ? `<div class="card" data-k="pre"><div class="sum"><div><span>In den Akku</span><b>${nf(c.n)} Wh</b></div><div><span>Dauer etwa</span><b>${dur(c.ms)}</b></div><div><span>Fertig gegen</span><b>${clock(s.now + c.ms)}</b></div><div><span>Kosten</span><b>${eur(c.cost)}</b></div></div><button class="btn" data-a="start" ${free ? "" : "disabled"}>${ic(I.bolt)}Laden bis ${c.t} % starten</button></div>` : `<div class="card" data-k="pre"><p>Der Akku ist schon bei ${soc} %. Wähl ein höheres Ladeziel, wenn du trotzdem laden willst.</p></div>`}`}
    ${last && !q ? `<div class="card" data-k="last"><h3>Letzte Ladung</h3>${this.entry(last)}${this.adv("curve") && last.pts?.length > 1 ? this.pastCurve(last, "last") + `<p class="mut">${this.learned(b)}</p>` : ""}</div>` : ""}
    </section></div>`;
  }
  picker(b, q) {
    const s = this.s; if (s.batteries.length < 2) return "";
    const next = q && s.batteries.find(x => !this.ses(x)), free = s.sockets.some(x => x.online && !this.busy(x.id));
    return `<div class="pk" role="group" aria-label="Akku wählen">${s.batteries.map(x => { const z = this.ses(x), v = z?.soc ?? x.soc; return `<button data-a="bat" data-v="${x.id}" aria-pressed="${x.id === b.id}"><span class="mb">${this.pic(x, v, 0, "pk" + x.id)}</span><span><b>${esc(x.name)}</b><small>${Math.floor(v)} %, <span class="${z ? "ok" : ""}">${z ? "lädt" : "bereit"}</span></small></span></button>`; }).join("")}</div>
    ${next ? free ? `<button class="btn sec nx" data-a="bat" data-v="${next.id}">${ic(I.plus)}${esc(next.name)} auch laden</button>` : `<p class="mut nx">Für ${esc(next.name)} ist gerade keine Steckdose frei.</p>` : ""}`;
  }
  learned(b) {
    const m = this.miss(this.s.history.find(h => h.battery === b.id && h.pred && h.has_pts));
    return b.learned ? `Die Restzeit lernt aus ${b.learned === 1 ? "der letzten Ladung" : `den letzten ${b.learned} Ladungen`}.${m != null ? ` Zuletzt lag sie ${m ? `${m} min` : "weniger als 1 min"} daneben.` : ""}` : "Die Restzeit ist noch geschätzt. Nach der ersten Ladung wird sie genauer.";
  }
  batChips() { return this.s.batteries.map(x => `<button class="chip" data-a="bat" data-v="${x.id}" aria-pressed="${x.id === this.bat().id}">${esc(x.name)}<small>${nf(x.wh)} Wh, ${this.ses(x) ? "lädt" : "zuletzt"} ${Math.floor(this.ses(x)?.soc ?? x.soc)} %</small></button>`).join(""); }
  entry(h) {
    const b = this.s.batteries.find(x => x.id === h.battery), r = REASON[h.reason] || REASON.hand;
    return `<button class="it" data-a="open" data-v="${h.id}"><span class="grow">${Math.round(h.start_soc)} % → ${Math.round(h.real_soc ?? h.end_soc)} %<small>${day(h.start)}, ${clock(h.start)} Uhr, ${esc(b?.name ?? h.battery_name)}</small><small class="${r[1]}">${r[0]}</small></span><span style="text-align:right">${kwh(h.wh)}<small>${eur(h.cost)}, ${dur(h.end - h.start)}</small></span>${ic(I.go, 18)}</button>`;
  }
  history() {
    const f = this.ui.filter, l = this.s.history.filter(h => !f || h.battery === f), m = {};
    l.forEach(h => (m[new Date(h.start).toLocaleDateString("de-DE", { month: "long", year: "numeric" })] ??= []).push(h));
    return `<h2 class="pg">Verlauf</h2><div class="g"><div class="chips"><button class="chip" data-a="filter" data-v="" aria-pressed="${!f}">Alle Akkus</button>${this.s.batteries.map(b => `<button class="chip" data-a="filter" data-v="${b.id}" aria-pressed="${f === b.id}">${esc(b.name)}</button>`).join("")}</div>
    ${Object.entries(m).map(([k, v]) => `<div class="card"><div class="row sp"><h3>${k}</h3><span class="mut">${kwh(v.reduce((a, h) => a + h.wh, 0))}, ${eur(v.reduce((a, h) => a + h.cost, 0))}</span></div><div>${v.map(h => this.entry(h)).join("")}</div></div>`).join("") || `<div class="card"><p>Noch keine Ladung. Sobald du die erste beendest, steht sie hier.</p></div>`}</div>`;
  }
  stats() {
    const s = this.s, H = s.history, now = new Date(s.now), sum = (l, k) => l.reduce((a, h) => a + h[k], 0);
    const ms = Array.from({ length: 6 }, (_, i) => { const d = new Date(now.getFullYear(), now.getMonth() - 5 + i, 1), e = new Date(d.getFullYear(), d.getMonth() + 1, 1); return { n: d.toLocaleDateString("de-DE", { month: "short" }), v: sum(H.filter(h => h.start >= +d && h.start < +e), "wh") }; });
    const mx = Math.max(1, ...ms.map(x => x.v)), y = H.filter(h => new Date(h.start).getFullYear() === now.getFullYear());
    return `<h2 class="pg">Statistik</h2><div class="g c2"><div class="card"><h3>Strom pro Monat in kWh</h3><div class="ch" role="img" aria-label="${ms.map(x => `${x.n}: ${kwh(x.v)}`).join(", ")}">${ms.map(x => `<div><b>${nf(x.v / 1000, 1)}</b><i style="height:${x.v / mx * 140}px"></i>${x.n}</div>`).join("")}</div></div>
    <div class="card"><h3>Dieses Jahr</h3><div class="sum"><div><span>Ladungen</span><b>${y.length}</b></div><div><span>Strom</span><b>${kwh(sum(y, "wh"))}</b></div><div><span>Kosten</span><b>${eur(sum(y, "cost"))}</b></div><div><span>Pro Ladung</span><b>${y.length ? eur(sum(y, "cost") / y.length) : "–"}</b></div></div></div>
    ${s.batteries.map(b => { const l = H.filter(h => h.battery === b.id), z = l.reduce((a, h) => a + ((h.real_soc ?? h.end_soc) - h.start_soc) / 100, 0); return `<div class="card"><div class="row sp"><h3>${esc(b.name)}</h3><span class="mut">${nf(b.wh)} Wh</span></div><div class="sum"><div><span>Ladungen</span><b>${l.length}</b></div><div><span>Volle Zyklen</span><b>${nf(z, 1)}</b></div><div><span>Wirkungsgrad</span><b>${nf(b.eff * 100)} %</b></div></div></div>`; }).join("")}</div>`;
  }
  settings() {
    const s = this.s, g = s.settings, u = this.ui, v = (k, d) => u.draft?.[k] ?? d;
    return `<h2 class="pg">Einstellungen</h2>${u_err(u.sheet ? "" : u.err)}<div class="g c2">
    <div class="card"><h3>Akkus</h3><div>${s.batteries.map(b => `<button class="it" data-a="editbat" data-v="${b.id}"><span class="mb">${this.pic(b, b.soc, 0, "ls" + b.id)}</span><span class="grow">${esc(b.name)}<small>${b.bike ? esc(b.bike) + ", " : ""}${nf(b.wh)} Wh, Wirkungsgrad ${nf(b.eff * 100)} %${b.id === g.default_battery ? ", Standard" : ""}</small></span>${ic(I.edit, 18)}</button>`).join("")}</div><button class="btn sec" data-a="editbat">${ic(I.plus)}Akku hinzufügen</button></div>
    <div class="card"><h3>Steckdosen</h3><div>${s.sockets.map(b => `<button class="it" data-a="editsock" data-v="${b.id}">${ic(I.plug)}<span class="grow">${esc(b.name)}<small>${b.energy ? "misst mit kWh-Zähler" : "rechnet mit Watt-Werten"}${b.online ? "" : ", nicht erreichbar"}</small></span>${ic(I.edit, 18)}</button>`).join("")}</div><button class="btn sec" data-a="editsock">${ic(I.plus)}Steckdose hinzufügen</button></div>
    <div class="card"><h3>Laden</h3><label>Standard-Ladeziel<select id="dt" data-i="set:default_target">${[70, 75, 80, 85, 90, 95, 100].map(x => `<option value="${x}"${g.default_target === x ? " selected" : ""}>${x} %</option>`).join("")}</select></label>
      <label>Spätestens ausschalten nach<select id="mh" data-i="set:max_hours">${[4, 6, 8, 10, 12].map(x => `<option value="${x}"${g.max_hours === x ? " selected" : ""}>${x} Stunden</option>`).join("")}</select></label>
      <label>Strompreis in € pro kWh<input id="pr" type="text" inputmode="decimal" data-i="txt:price" value="${esc(v("price", nf(g.price, 2)))}"></label></div>
    <div class="card"><h3>Allgemein</h3><label>Darstellung<select id="th" data-i="set:theme">${[["auto", "Automatisch"], ["hell", "Hell"], ["dunkel", "Dunkel"]].map(x => `<option value="${x[0]}"${g.theme === x[0] ? " selected" : ""}>${x[1]}</option>`).join("")}</select></label>
      <label>Nachricht, wenn der Akku fertig ist<select id="nt" data-i="set:notify"><option value=""${g.notify ? "" : " selected"}>Nur in Home Assistant</option>${s.notifiers.map(x => `<option value="${esc(x.id)}"${g.notify === x.id ? " selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label></div>
    <div class="card"><h3>Erweiterte Anzeige</h3><label class="sw"><b>Erweiterte Anzeige</b><input id="adv" type="checkbox" data-i="set:advanced"${g.advanced ? " checked" : ""}></label>
      ${g.advanced ? `<div class="sub" data-k="sub"><label class="sw">Ladekurve anzeigen<input id="cur" type="checkbox" data-i="set:curve"${g.curve !== false ? " checked" : ""}></label><label class="sw">Eigene Fahrradbilder<input id="imgs" type="checkbox" data-i="set:images"${g.images !== false ? " checked" : ""}></label></div>` : ""}
      <p class="mut">Die Ladekurve zeigt unter der Ladung, wie viel Watt fließen, wie der Akku steigt und wie genau die Restzeit war. Mit eigenen Fahrradbildern fügst du bei jedem Akku ein Bild von deinem Rad ein. Ist die Erweiterte Anzeige aus, zeigt die App die Zeichnungen. Deine Bilder bleiben gespeichert.</p></div></div>`;
  }
  sheet() {
    const u = this.ui, d = u.sheet, s = this.s, f = d.f || {};
    const t = (k, l, x = "") => `<label>${l}<input id="f-${k}" type="text" data-i="f:${k}" value="${esc(f[k])}" ${x}></label>`;
    const sel = (k, l, kind, opt) => `<label>${l}<select id="f-${k}" data-i="f:${k}">${`<option value=""${f[k] ? "" : " selected"}>${opt}</option>`}${(u.ents || []).filter(e => e.kind === kind).map(e => `<option value="${esc(e.id)}"${f[k] === e.id ? " selected" : ""}>${esc(e.name)}</option>`).join("")}${f[k] && !(u.ents || []).some(e => e.id === f[k]) ? `<option value="${esc(f[k])}" selected>${esc(f[k])}</option>` : ""}</select></label>`;
    let h = "";
    if (d.t === "stop") { const q = this.ses(); h = `<h2>Laden jetzt stoppen?</h2><p class="mut">Die Steckdose geht sofort aus. Der Akku steht ungefähr bei ${Math.floor(q?.soc ?? 0)} %.</p><div class="two"><button class="btn sec" data-a="close">Weiter laden</button><button class="btn red" data-a="stop">Stoppen</button></div>`; }
    if (d.t === "akkus") h = `<h2>Akku wählen</h2><div class="chips">${s.batteries.length ? this.batChips() : "<p>Noch kein Akku angelegt.</p>"}</div><button class="btn sec" data-a="editbat">${ic(I.plus)}Akku hinzufügen</button>`;
    if (d.t === "bat") {
      const own = this.adv("images"), im = this.draftImg(f), ph = own && f.photo && im;
      h = `<h2>${f.id ? "Akku bearbeiten" : "Neuer Akku"}</h2><div class="pv${ph ? " pp" : ""}">${ph ? photo(im.url, im.m, f.soc ?? 80, 0, "pv") : bike(f.soc ?? 80, 0, f)}</div>${t("name", "Name des Akkus", 'maxlength="40" placeholder="z. B. Zweitakku"')}${t("bike", "Name des Bikes", 'maxlength="40" placeholder="z. B. Cube ONE44"')}
      <div role="group" aria-label="Fahrradbild"><p class="lb">Fahrradbild</p><div class="bt">${own ? `<button data-a="btype" data-v="photo" aria-pressed="${!!f.photo}"><span class="ow">${im ? photo(im.url, im.m, 80, 0, "tl") : ic('<rect x="3" y="6.5" width="18" height="13" rx="2.5"/><circle cx="12" cy="13" r="3.5"/><path d="M8.5 6.5 10 4h4l1.5 2.5"/>', 28)}</span>Eigenes Bild</button>` : ""}${Object.entries(BIKES).map(([k, x]) => `<button data-a="btype" data-v="${k}" aria-pressed="${!f.photo && f.type === k}">${bike(80, 0, { type: k, color: f.color, spot: f.type === k ? f.spot : null })}${x.n}</button>`).join("")}</div></div>
      ${ph ? `<div class="two"><button class="btn sec" data-a="editimg">Bild ändern</button><button class="btn sec" data-a="editimg">Akku neu markieren</button></div>`
        : `<div role="group" aria-label="Wo sitzt der Akku?"><p class="lb">Wo sitzt der Akku?</p><div class="chips">${SPOTS.map(([k, n]) => `<button class="chip" data-a="bspot" data-v="${k}" aria-pressed="${spotOf(f) === k}">${n}</button>`).join("")}</div></div>`}
      <div role="group" aria-label="Farbe"><p class="lb">Farbe: ${COLORS.find(x => x[1] === f.color)?.[0] || "eigene"}</p><div class="sc">${COLORS.map(([n, c]) => `<button data-a="bcol" data-v="${c}" style="--sw:${c}" aria-label="${n}" title="${n}" aria-pressed="${f.color === c}"></button>`).join("")}<label class="own${COLORS.some(x => x[1] === f.color) ? "" : " on"}" title="Eigene Farbe"><input id="f-color" type="color" data-i="f:color" value="${hex(f.color)}" aria-label="Eigene Farbe wählen"></label></div><p class="mut" style="font-size:14px">Mit dem bunten Feld am Ende mischst du jede andere Farbe.${ph ? " Die Farbe gilt für die Zeichnung, wenn die Erweiterte Anzeige aus ist." : ""}</p></div>${t("wh", "Kapazität in Wh", 'inputmode="numeric" placeholder="steht auf dem Akku, z. B. 800"')}${t("eff", "Wirkungsgrad beim Laden in %", 'inputmode="decimal"')}<p class="mut">Den Wirkungsgrad passt die App an, wenn du nach dem Laden den echten Stand einträgst.</p><label class="sw">Als Standard-Akku verwenden<input id="f-def" type="checkbox" data-i="f:def"${f.def ? " checked" : ""}></label>${this.foot("savebat", "delbat", f, "Akku")}`;
    }
    if (d.t === "img") {
      const m = d.m;
      h = `<h2>Eigenes Bild</h2><label class="drop">${ic('<path d="M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>', 26)}<span class="grow"><b>${esc(d.name || (d.url ? "Gespeichertes Bild" : "Bild auswählen"))}</b><small>PNG ohne Hintergrund sieht am besten aus. JPG geht auch.</small></span><span class="ok">${d.url ? "Ändern" : "Wählen"}</span><input id="f-file" type="file" accept="image/png,image/jpeg,image/webp" data-i="file" aria-label="Bild auswählen"></label>
      ${d.busy ? `<p class="mut">Bild wird vorbereitet …</p>` : ""}
      ${d.url ? `<p class="lb" style="margin-bottom:-6px">So sieht es in der App aus</p><div class="stage">${photo(d.url, m, 60, 0, "ed", true)}</div>
        <p class="hint">${ic(I.edit, 18)}<span>Zieh die vier Punkte auf die Ecken vom Akku.</span></p>
        <label class="sw">Weißen Hintergrund ausblenden<input id="f-white" type="checkbox" data-i="white"${d.white ? " checked" : ""}${d.orig ? "" : " disabled"}></label>
        <p class="mut" style="margin-top:-10px;font-size:14px">${d.orig ? "Für Fotos und JPGs mit weißem Hintergrund. Ein PNG ohne Hintergrund braucht das nicht." : "Geht direkt nach dem Auswählen eines Bildes."}</p>
        <label>Größe: ${Math.round(m.size * 100)} %<input id="f-size" type="range" min="40" max="100" data-i="isize" value="${Math.round(m.size * 100)}" style="--p:${(m.size * 100 - 40) / 60 * 100}%"></label>
        <label>Deckkraft der Akku-Füllung: ${Math.round(m.alpha * 100)} %<input id="f-alpha" type="range" min="10" max="100" data-i="ialpha" value="${Math.round(m.alpha * 100)}" style="--p:${(m.alpha * 100 - 10) / 90 * 100}%"></label>` : ""}
      <div class="two"><button class="btn sec" data-a="imgback">Abbrechen</button><button class="btn" data-a="imgok" ${d.url && !d.busy ? "" : "disabled"}>Übernehmen</button></div>
      ${d.had ? `<button class="btn sec bad" data-a="${d.sure ? "imgdel" : "sure"}">${d.sure ? "Wirklich entfernen" : "Bild entfernen"}</button>` : ""}`;
    }
    if (d.t === "sock") h = `<h2>${f.id ? "Steckdose bearbeiten" : "Neue Steckdose"}</h2>${t("name", "Name", 'maxlength="40" placeholder="z. B. Garage"')}${sel("switch", "Schalter", "switch", "Bitte wählen")}${sel("power", "Leistung in Watt", "power", "Bitte wählen")}${sel("energy", "kWh-Zähler", "energy", "Keiner, mit Watt rechnen")}${this.foot("savesock", "delsock", f, "Steckdose")}`;
    if (d.t === "entry") {
      const x = s.history.find(y => y.id === d.id); if (!x) return "<i hidden></i>"; const r = REASON[x.reason], v = num(f.real);
      h = `<h2>${day(x.start)}, ${clock(x.start)} bis ${clock(x.end)} Uhr</h2><p class="${r[1]}">${r[0]}</p><div class="sum"><div><span>Akkustand</span><b>${Math.round(x.start_soc)} → ${Math.round(x.real_soc ?? x.end_soc)} %</b></div><div><span>Strom</span><b>${kwh(x.wh)}</b></div><div><span>Kosten</span><b>${eur(x.cost)}</b></div><div><span>Dauer</span><b>${dur(x.end - x.start)}</b></div></div>
      ${this.adv("curve") ? this.pastCurve(x, "entry") + (x.pred ? `<p class="mut">Beim Start vorhergesagt: ${dur(x.pred)}. Gebraucht: ${dur(x.end - x.start)}.</p>` : "") : ""}
      ${x.real_soc != null ? `<p class="mut">Am Bike abgelesen: ${x.real_soc} %, gerechnet waren ${Math.round(x.end_soc)} %.</p>` : s.history.find(y => y.battery === x.battery) === x && s.batteries.some(b => b.id === x.battery) && !s.sessions.some(q => q.battery === x.battery) ? `${t("real", "Was zeigt dein Bike jetzt an? (%)", 'inputmode="numeric" placeholder="z. B. ' + Math.round(x.end_soc) + '"')}<p class="mut">Damit rechnet die nächste Ladung genauer.</p><button class="btn" data-a="calib" data-v="${x.id}" ${v >= 0 && v <= 100 ? "" : "disabled"}>Stand übernehmen</button>` : ""}
      <button class="btn sec bad" data-a="${d.sure ? "delentry" : "sure"}" data-v="${x.id}">${d.sure ? "Wirklich aus dem Verlauf löschen" : "Aus dem Verlauf löschen"}</button>`;
    }
    return `<div class="sh" data-a="bg"><div role="dialog" aria-modal="true" aria-label="${d.t === "akkus" ? "Akku wählen" : d.t === "img" ? "Eigenes Bild" : "Details"}" data-a="none" data-k="${d.t}"><div class="row sp" style="margin-bottom:-8px"><span></span><button class="step" data-a="close" aria-label="Schließen">${ic(I.x)}</button></div>${u_err(u.err)}${h}</div></div>`;
  }
  /* Bild im Akku-Formular: frisch bearbeitet oder das gespeicherte */
  draftImg(f) {
    if (f.img) return f.img;
    const b = this.s.batteries.find(x => x.id === f.id), url = b?.img && this.imgUrl(b);
    return url ? { url, m: b.img } : null;
  }
  editImg() {
    const u = this.ui, f = u.sheet.f, im = this.draftImg(f), had = !!(f.img?.saved ?? this.s.batteries.find(x => x.id === f.id)?.img);
    u.sheet = { t: "img", back: u.sheet, url: im?.url, m: im ? { ...im.m, pts: im.m.pts.map(p => [...p]) } : null, had: had && !!im, crop: null };
    u.err = ""; this.draw();
  }
  async loadFile(file) {
    const d = this.ui.sheet; if (!file || d?.t !== "img") return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { this.ui.err = "Nur PNG-, JPG- oder WebP-Bilder gehen."; return this.draw(); }
    d.busy = true; this.draw();
    try {
      const bmp = await createImageBitmap(file), sc = Math.min(1, 1400 / Math.max(bmp.width, bmp.height)), c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(bmp.width * sc)); c.height = Math.max(1, Math.round(bmp.height * sc)); c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
      const px = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
      d.orig = c; d.name = file.name; d.white = file.type !== "image/png" && whiteEdges(px, c.width, c.height); d.crop = null; d.m = null;
      this.prepare();
    } catch (e) { this.ui.err = "Das Bild ließ sich nicht öffnen. Versuch ein anderes."; }
    d.busy = false; this.draw();
  }
  /* Hintergrund ausblenden, auf das Rad zuschneiden und klein genug zum Speichern machen */
  prepare() {
    const d = this.ui.sheet, o = d.orig, w = o.width, h = o.height, px = new Uint8ClampedArray(o.getContext("2d").getImageData(0, 0, w, h).data);
    if (d.white) clearWhite(px, w, h);
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px[(y * w + x) * 4 + 3] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) { x0 = y0 = 0; x1 = w - 1; y1 = h - 1; }
    const cw = x1 - x0 + 1, ch = y1 - y0 + 1, full = document.createElement("canvas");
    full.width = w; full.height = h; full.getContext("2d").putImageData(new ImageData(px, w, h), 0, 0);
    let sc = 1, url;
    for (let i = 0; i < 6; i++) {
      const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(cw * sc)); c.height = Math.max(1, Math.round(ch * sc));
      c.getContext("2d").drawImage(full, x0, y0, cw, ch, 0, 0, c.width, c.height);
      url = c.toDataURL("image/webp", .9); if (!url.startsWith("data:image/webp")) url = c.toDataURL("image/png");
      if (url.length < 3.9e6) { d.size = [c.width, c.height]; break; }
      sc *= .75;
    }
    // Punkte bleiben an derselben Stelle im Bild, auch wenn sich der Zuschnitt ändert
    const old = d.crop, pts = d.m?.pts && old ? d.m.pts.map(([x, y]) => [clamp((old[0] + x * old[2] - x0) / cw, 0, 1), clamp((old[1] + y * old[3] - y0) / ch, 0, 1)]) : [[.45, .3], [.6, .3], [.55, .68], [.4, .68]];
    d.crop = [x0, y0, cw, ch]; d.url = d.data = url;
    d.m = { w: d.size[0], h: d.size[1], pts, size: d.m?.size ?? 1, alpha: d.m?.alpha ?? .6, show: true };
  }
  drag(e) {
    const g = this._drag, d = this.ui.sheet, svg = this.shadowRoot.querySelector("svg.ed"); if (g == null || !svg || d?.t !== "img") return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse()), { iw, ih, ox, oy } = geo(d.m);
    d.m.pts[g] = [+clamp((p.x - ox) / iw, 0, 1).toFixed(4), +clamp((p.y - oy) / ih, 0, 1).toFixed(4)]; this.draw();
  }
  draw() {
    super.draw();
    if (this._pd || !this.shadowRoot) return; this._pd = true; const r = this.shadowRoot;
    r.addEventListener("pointerdown", e => { const x = e.target.closest?.("[data-h]"); if (!x) return; e.preventDefault(); this._drag = +x.dataset.h; try { x.setPointerCapture(e.pointerId); } catch {} });
    r.addEventListener("pointermove", e => { if (this._drag != null) { e.preventDefault(); this.drag(e); } });
    const up = () => { this._drag = null; }; r.addEventListener("pointerup", up); r.addEventListener("pointercancel", up);
  }
  foot(save, del, f, n) { return `<button class="btn" data-a="${save}">${n} speichern</button>${f.id ? `<button class="btn sec bad" data-a="${this.ui.sheet.sure ? del : "sure"}" data-v="${f.id}">${this.ui.sheet.sure ? `Wirklich löschen` : `${n} löschen`}</button>` : ""}`; }
  input(k, v, el) {
    const u = this.ui, [p, n] = k.split(":");
    if (k === "file") { this.loadFile(el.files?.[0]); return; }
    if (k === "white") { u.sheet.white = v; this.prepare(); return; }
    if (k === "isize" || k === "ialpha") { u.sheet.m[k === "isize" ? "size" : "alpha"] = +v / 100; return; }
    if (p === "f") { u.sheet.f = { ...u.sheet.f, [n]: v }; u.err = ""; if (n === "switch" && v) { const l = u.ents || [], s = l.find(e => e.id === v), m = kind => l.find(e => e.kind === kind && e.group === s?.group)?.id || ""; u.sheet.f.power = m("power") || u.sheet.f.power; u.sheet.f.energy = m("energy"); u.sheet.f.name ||= s?.device || s?.name || ""; } return; }
    if (p === "set") return void this.call("settings", { [n]: typeof v === "boolean" || n === "theme" || n === "notify" ? v : +v });
    if (p === "txt") { (u.draft ??= {})[n] = v; if (!el._c) { el._c = 1; el.addEventListener("change", () => { const w = n === "price" ? num(el.value) : el.value.trim(); u.draft = null; if (n === "price" ? w >= 0 && w < 5 : w) this.call("settings", { [n]: w }); else { u.err = n === "price" ? "Trag den Strompreis als Zahl ein, z. B. 0,35." : "Der Name darf nicht leer sein."; this.draw(); } }); } return; }
    super.input(k, v);
  }
  async act(a, v, el) {
    const u = this.ui, f = u.sheet?.f;
    if (a === "none") return;
    if ((a === "bg" || a === "close" || a === "imgback") && u.sheet?.t === "img") { u.sheet = u.sheet.back; u.err = ""; return this.draw(); }
    if (a === "bg" || a === "close") { u.sheet = null; u.err = ""; return this.draw(); }
    if (a === "imgok") { const d = u.sheet, f = d.back.f; f.img = { url: d.url, data: d.data || null, m: d.m, saved: d.had }; f.photo = true; u.sheet = d.back; return this.draw(); }
    if (a === "imgdel") { const d = u.sheet, f = d.back.f; if (f.id && this.s.batteries.find(x => x.id === f.id)?.img && !(await this.call("delete_image", { item: f.id }))) return; f.img = null; f.photo = false; u.sheet = d.back; return this.draw(); }
    if (a === "editimg") return this.editImg();
    if (a === "bspot") { f.spot = v; return this.draw(); }
    const open = x => { u.sheet = x; u.err = ""; this.draw(); requestAnimationFrame(() => this.shadowRoot.querySelector("[role=dialog] button")?.focus({ preventScroll: true })); };
    if (a === "tab") { u.tab = v; u.err = ""; this.draw(); return (this.closest("[data-scroll]") || window).scrollTo(0, 0); }
    if (a === "menu") return this.dispatchEvent(new CustomEvent("hass-toggle-menu", { bubbles: true, composed: true }));
    if (a === "filter") { u.filter = v; return this.draw(); }
    if (a === "sheet") return open({ t: v });
    if (a === "open") { const h = this.s.history.find(x => x.id === v); if (h?.has_pts && !h.pts && !u.pts?.[v]) this.call("points", { item: v }).then(p => { if (Array.isArray(p)) { (u.pts ??= {})[v] = p; this.draw(); } }); return open({ t: "entry", id: v, f: {} }); }
    if (a === "btype" && v === "photo") { f.photo = true; return this.draftImg(f) ? this.draw() : this.editImg(); }
    if (a === "btype") { if (f.type !== v) f.spot = null; f.type = v; f.photo = false; return this.draw(); }
    if (a === "bcol") { f.color = v; return this.draw(); }
    if (a === "sure") { u.sheet.sure = true; return this.draw(); }
    if (a === "editbat") { const b = this.s.batteries.find(x => x.id === v); return open({ t: "bat", f: b ? { id: b.id, name: b.name, bike: b.bike || "", type: b.type, color: b.color, spot: b.spot ?? null, photo: !!b.img?.show && this.adv("images"), soc: b.soc, wh: String(b.wh), eff: nf(b.eff * 100, 0), def: b.id === this.s.settings.default_battery } : { name: "", bike: "", type: "mtb", color: "#2b7d6b", spot: null, photo: false, wh: "", eff: "88", def: !this.s.batteries.length } }); }
    if (a === "editsock") { this.call("entities").then(l => { if (Array.isArray(l)) { u.ents = l; this.draw(); } }); const b = this.s.sockets.find(x => x.id === v); return open({ t: "sock", f: b ? { id: b.id, name: b.name, switch: b.switch, power: b.power, energy: b.energy || "" } : {} }); }
    const done = async (t, d) => { if (await this.call(t, d)) { u.sheet = null; this.draw(); } };
    if (a === "savebat") {
      const id = await this.call("save_battery", { item: f.id, name: (f.name || "").trim(), bike: (f.bike || "").trim(), bike_type: f.type, color: f.color, wh: num(f.wh), eff: num(f.eff) / 100, standard: !!f.def, spot: f.spot || null });
      if (!id) return;
      const item = typeof id === "string" ? id : f.id, old = this.s.batteries.find(x => x.id === item)?.img, im = f.img;
      // Bild nur schicken, wenn es neu ist. Sonst reicht die Lage des Akkus und ob es angezeigt wird
      if ((im || (old && this.adv("images") && old.show !== !!f.photo)) && !(await this.call("save_image", { item, data: im?.data || null, ...pick(im ? im.m : old), show: !!f.photo }))) { if (!f.id) f.id = item; return; }
      if (im?.data && !IMGS[item]?.url) IMGS[item] = { ...IMGS[item], url: im.url };
      u.sheet = null; return this.draw();
    }
    if (a === "savesock") return done("save_socket", { item: f.id, name: (f.name || "").trim(), switch: f.switch, power: f.power, energy: f.energy || null });
    if (a === "delbat") return done("delete_battery", { item: v }); if (a === "delsock") return done("delete_socket", { item: v }); if (a === "delentry") return done("delete_entry", { item: v });
    if (a === "calib") return done("calibrate", { item: v, soc: num(f.real) });
    if (a === "bat") u.sheet = null;
    if (a === "start") { u.tab = "laden"; await this.start(); return (this.closest("[data-scroll]") || window).scrollTo(0, 0); }
    super.act(a, v, el);
  }
}
const u_err = e => e ? `<p class="err" role="alert" data-k="err">${esc(e)}</p>` : "";

/* ───────────── Dashboard-Karte ───────────── */
class Card extends Base {
  constructor() { super(); this.cfg = { stil: "glas", groesse: "gross" }; }
  setConfig(c) { this.cfg = { stil: "glas", groesse: "gross", ...c }; this.setAttribute("stil", this.cfg.stil); if (this.s) this.draw(); }
  getCardSize() { return this.cfg.groesse === "klein" ? 2 : 6; }
  getGridOptions() { return this.cfg.groesse === "klein" ? { columns: 6, rows: "auto", min_columns: 6 } : { columns: 12, rows: "auto", min_columns: 6 }; }
  static getStubConfig() { return { stil: "glas", groesse: "gross" }; }
  static getConfigForm() { return { schema: [{ name: "groesse", selector: { select: { mode: "dropdown", options: [{ value: "gross", label: "Groß, mit Bedienung" }, { value: "klein", label: "Klein, nur Anzeige" }] } } }, { name: "stil", selector: { select: { mode: "dropdown", options: [{ value: "glas", label: "Glas dunkel" }, { value: "auto", label: "Wie Home Assistant" }] } } }, { name: "akku", selector: { text: {} } }], computeLabel: s => ({ groesse: "Größe", stil: "Aussehen", akku: "Akku (Name, leer = automatisch)" })[s.name] }; }
  isDark() { return this.cfg.stil === "glas" || !!this._hass?.themes?.darkMode; }
  css = `
.k{background:var(--card);border:1px solid var(--line);border-radius:22px;padding:16px;display:grid;gap:14px;height:100%;align-content:start}
:host([stil=glas]){--card:#141c20;--soft:#ffffff17;--line:#ffffff24}:host([stil=glas]) .k{background:linear-gradient(160deg,#ffffff1c,#ffffff0a);box-shadow:inset 0 1px 0 #ffffff2b,0 12px 34px #0006;-webkit-backdrop-filter:blur(18px);backdrop-filter:blur(18px)}
:host([stil=glas]) .chip[aria-pressed=true]{background:#ffffff26}
.hd{display:flex;align-items:center;gap:10px;width:100%;text-align:left;min-height:44px}.hd b{font-size:17px;display:block;line-height:1.25}.hd small{color:var(--mut);font-size:14px}
.mid{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);gap:12px;align-items:center}.big{font-size:46px;font-weight:700;letter-spacing:-.03em;line-height:1}.mid small{font-size:14px;color:var(--mut);display:block;margin-top:5px}
.chip{min-height:44px;padding:4px 12px;font-size:15px}.btn{width:100%}
.mini{display:grid;gap:10px;width:100%;text-align:left}.mini .big{font-size:30px;white-space:nowrap}`;
  html() {
    const s = this.s, b = this.bat(); if (!b) return `<div class="k"><button class="hd" data-a="app"><b>E-Bike Laden</b></button><p>Leg in der App zuerst einen Akku an.</p></div>`;
    const q = this.ses(b), soc = this.soc(b), k = q ? s.sockets.find(x => x.id === q.socket) : this.sock(), c = this.calc(b, k), left = q && this.eta(q), n = Math.floor(soc);
    const sub = q ? (left != null ? `bis ${q.target} %, noch ${dur(left)}` : "warte auf Strom") : "Bereit";
    if (this.cfg.groesse === "klein") return `<div class="k"><button class="mini" data-a="app" aria-label="E-Bike Laden öffnen"><span class="row sp"><span>${esc(b.name)}</span><span class="${q ? "ok" : "mut"}">${ic(q ? I.bolt : I.bat)}</span></span><span class="row sp"><span class="big">${n} %</span><span style="width:62px;flex:none">${this.pic(b, soc, 0, "mi")}</span></span><span class="prog"><i style="left:0;width:${soc}%;background:${socColor(soc)}"></i></span><span class="mut">${sub}</span></button></div>`;
    return `<div class="k"><button class="hd" data-a="app" aria-label="E-Bike Laden öffnen"><span class="grow"><b>${esc(b.bike || b.name)}</b><small class="${q ? "ok" : ""}">${q ? `Lädt an „${esc(k?.name)}“` : "Bereit"}</small></span>${ic(I.go, 20)}</button>
    <div class="mid">${this.pic(b, soc, q && q.watts > 10, "cd")}<div><span class="big">${n} %</span><small>${q ? (left != null ? `noch ${dur(left)}, fertig ${clock(s.now + left)}` : "Ladegerät eingesteckt?") : c.n > 0 ? `bis ${c.t} % etwa ${dur(c.ms)}, fertig ${clock(s.now + c.ms)}` : "Ziel ist schon erreicht"}</small></div></div>
    ${s.batteries.length > 1 ? `<div class="chips" role="group" aria-label="Akku" data-k="b">${s.batteries.map(x => `<button class="chip" data-a="bat" data-v="${x.id}" aria-pressed="${x.id === b.id}">${esc(x.name)}${this.ses(x) ? ", lädt" : ""}</button>`).join("")}</div>` : ""}
    ${q ? `<div class="prog" data-k="p"><i style="left:0;width:${q.soc}%;background:var(--g)"></i><i style="left:calc(${q.target}% - 2px);width:3px;background:var(--ink)"></i></div><p class="mut" data-k="i">${nf(q.watts)} W, ${nf(q.wh)} Wh geladen, ${eur(q.wh / 1000 * s.settings.price)}</p>`
      : `<div data-k="s">${this.socInput()}</div>`}
    ${this.targets()}
    ${!q && s.sockets.length > 1 ? `<div class="chips" role="group" aria-label="Steckdose" data-k="k">${s.sockets.map(x => `<button class="chip" data-a="sock" data-v="${x.id}" aria-pressed="${x.id === k?.id}" ${this.busy(x.id) ? "disabled" : ""}>${esc(x.name)}</button>`).join("")}</div>` : ""}
    ${u_err(this.ui.err)}
    ${q ? (this.ui.ask ? `<div class="row" data-k="ask"><button class="btn sec" data-a="noask">Weiter laden</button><button class="btn red" data-a="stop">Stoppen</button></div>` : `<button class="btn red" data-a="ask" data-k="st">${ic(I.stop)}Laden stoppen</button>`) : `<button class="btn" data-a="start" data-k="go" ${c.n > 0 && !this.busy(k?.id) ? "" : "disabled"}>${ic(I.bolt)}Laden bis ${c.t} % starten</button>`}</div>`;
  }
  act(a, v, el) {
    if (a === "app") { history.pushState(null, "", "/ebike-laden"); window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } })); return; }
    if (a === "ask" || a === "noask") { this.ui.ask = a === "ask"; return this.draw(); }
    if (a === "stop") this.ui.ask = false;
    super.act(a, v, el);
  }
}
customElements.get("ebike-laden-panel") || customElements.define("ebike-laden-panel", Panel);
customElements.get("ebike-laden-card") || customElements.define("ebike-laden-card", Card);
(window.customCards ||= []).push({ type: "ebike-laden-card", name: "E-Bike Laden", description: "Akkustand, Ladeziel und Start/Stopp für dein E-Bike", preview: true });
}
