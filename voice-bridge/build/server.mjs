// src/server.ts
import http from "node:http";
import { WebSocketServer, WebSocket } from "ws";

// ../src/lib/tarifs.ts
var DEFAULT_TARIFS = {
  deplacement: 49,
  diagnostic: null,
  tauxHoraire: null,
  devisGratuit: true,
  majorationUrgence: 50,
  majorationWeekend: null,
  zoneKm: 30,
  entretienChaudiere: null
};
var KEYS = Object.keys(DEFAULT_TARIFS);
function asNumber(v) {
  if (v === null || v === void 0 || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : null;
}
function asBool(v) {
  if (v === null || v === void 0 || v === "") return null;
  if (typeof v === "boolean") return v;
  if (v === "true" || v === 1 || v === "1") return true;
  if (v === "false" || v === 0 || v === "0") return false;
  return null;
}
function mergeTarifs(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  return {
    deplacement: asNumber(src.deplacement),
    diagnostic: asNumber(src.diagnostic),
    tauxHoraire: asNumber(src.tauxHoraire),
    devisGratuit: asBool(src.devisGratuit),
    majorationUrgence: asNumber(src.majorationUrgence),
    majorationWeekend: asNumber(src.majorationWeekend),
    zoneKm: asNumber(src.zoneKm),
    entretienChaudiere: asNumber(src.entretienChaudiere)
  };
}

// ../src/lib/phone.ts
function digitsFr(raw) {
  let d = String(raw || "").replace(/\D/g, "");
  if (d.startsWith("33") && d.length >= 11) d = "0" + d.slice(2);
  return d;
}
function formatPhonePairs(raw) {
  const d = digitsFr(raw);
  if (!d) return "";
  return (d.match(/.{1,2}/g) || [d]).join(" ");
}
function hasEmergencyPhone(raw) {
  return digitsFr(raw).length >= 10;
}

// ../src/lib/voice/receptionist.ts
var CUSTOM_VOICE_KERYAN = "3ixfadarbuwy";
var isCustomVoiceId = (id) => id.toLowerCase() === CUSTOM_VOICE_KERYAN;
var VOICES = [
  { id: CUSTOM_VOICE_KERYAN, name: "Ma voix (Keryan)", gender: "male", tone: "Voix personnalis\xE9e", use: "R\xE9ceptionniste", reco: true },
  { id: "celeste", name: "Celeste", gender: "female", tone: "Empathique, assur\xE9e, rassurante", use: "Accueil, assistance", reco: true },
  { id: "aurora", name: "Aurora", gender: "female", tone: "Sereine, pos\xE9e, rayonnante", use: "Accueil, assistance", reco: true },
  { id: "iris", name: "Iris", gender: "female", tone: "Aimable, enjou\xE9e, d'un charme naturel", use: "Commercial, accueil", reco: true },
  { id: "ara", name: "Ara", gender: "female", tone: "Chaleureuse et aimable", use: "Polyvalente", reco: true },
  { id: "ursa", name: "Ursa", gender: "female", tone: "Aimable, chaleureuse, constante", use: "Assistante, podcast", reco: true },
  { id: "carina", name: "Carina", gender: "female", tone: "Douce, empathique, apaisante", use: "Bien-\xEAtre, assistance" },
  { id: "luna", name: "Luna", gender: "female", tone: "Douce, patiente, attentionn\xE9e", use: "P\xE9dagogie, assistante" },
  { id: "liora", name: "Liora", gender: "female", tone: "Calme, pos\xE9e, lumineuse", use: "Bien-\xEAtre, assistante" },
  { id: "eve", name: "Eve", gender: "female", tone: "\xC9nergique et enjou\xE9e", use: "Polyvalente", accent: "britannique" },
  { id: "atlas", name: "Atlas", gender: "male", tone: "Assur\xE9, pos\xE9, rassurant", use: "Commercial, assistant", reco: true },
  { id: "castor", name: "Castor", gender: "male", tone: "Charismatique, simple, d\xE9tendu", use: "Commercial, accueil", reco: true },
  { id: "rex", name: "Rex", gender: "male", tone: "Assur\xE9 et clair", use: "Polyvalent", reco: true },
  { id: "sal", name: "Sal", gender: "male", tone: "Doux et \xE9quilibr\xE9", use: "Polyvalent" },
  { id: "lux", name: "Lux", gender: "male", tone: "Pos\xE9, calme, sage", use: "Bien-\xEAtre, narration" },
  { id: "perseus", name: "Perseus", gender: "male", tone: "Solide, assur\xE9, digne de confiance", use: "Publicit\xE9, narration" },
  { id: "lumen", name: "Lumen", gender: "male", tone: "Chaleureux, clair, engageant", use: "P\xE9dagogie, publicit\xE9" },
  { id: "helios", name: "Helios", gender: "male", tone: "Enjou\xE9, \xE9nergique, polyvalent", use: "Assistant, bien-\xEAtre" },
  { id: "cosmo", name: "Cosmo", gender: "male", tone: "Vif, curieux, facile \xE0 suivre", use: "P\xE9dagogie, podcast" },
  { id: "altair", name: "Altair", gender: "male", tone: "\xC9l\xE9gant, raffin\xE9, haut de gamme", use: "Publicit\xE9, narration" },
  { id: "zenith", name: "Zenith", gender: "male", tone: "Incisif, concentr\xE9, d\xE9termin\xE9", use: "Commercial, publicit\xE9" },
  { id: "kepler", name: "Kepler", gender: "male", tone: "Inventif, charismatique", use: "Publicit\xE9, podcast" },
  { id: "orion", name: "Orion", gender: "male", tone: "Riche, cin\xE9matographique, profond", use: "Narration, livres audio" },
  { id: "helix", name: "Helix", gender: "male", tone: "Audacieux, dynamique", use: "Commentaire, podcast" },
  { id: "sirius", name: "Sirius", gender: "male", tone: "Vif d'esprit, malicieux", use: "Commentaire, personnages" },
  { id: "zagan", name: "Zagan", gender: "male", tone: "Puissant, dramatique", use: "Personnages, narration" },
  { id: "leo", name: "Leo", gender: "male", tone: "Autoritaire et puissant", use: "Polyvalent", accent: "britannique" },
  { id: "rigel", name: "Rigel", gender: "male", tone: "Pr\xE9cis, professionnel, calme", use: "Assistant, support", accent: "australien" },
  { id: "naksh", name: "Naksh", gender: "male", tone: "Chaleureux, r\xE9fl\xE9chi", use: "Assistant, support", accent: "indien" }
];
var DEFAULT_VOICE = "ara";
var ALLOWED_VOICE_IDS = new Set(VOICES.map((v) => v.id));
var VOICE_IDS = ALLOWED_VOICE_IDS;
var isVoiceId = (v) => typeof v === "string" && VOICE_IDS.has(v.toLowerCase());
var voiceInfo = (id) => VOICES.find((v) => v.id === (id || "").toLowerCase()) || VOICES.find((v) => v.id === DEFAULT_VOICE);
var DEFAULT_PICKUP = "fallback";
var LIMITS = { presentation: 600, services: 20, nom: 80, prix: 40, duree: 40, zone: 200, disponibilites: 300, urgences: 500, interdits: 500, faq: 12, q: 160, r: 400, consignes: 1200, prononciations: 10, mot: 60, dit: 80 };
var SPEED_MIN = 0.85;
var SPEED_MAX = 1.2;
var emptyConfig = () => ({
  voice: DEFAULT_VOICE,
  speed: 1,
  enabled: true,
  pickup: DEFAULT_PICKUP,
  operator: "orange",
  forwardApplied: "",
  tutoiement: false,
  presentation: "",
  services: [],
  zone: "",
  disponibilites: "",
  urgences: "",
  interdits: "",
  faq: [],
  consignes: "",
  prononciations: []
});
var clean = (v, max) => typeof v !== "string" ? "" : v.replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, " ").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, max);
var line = (v, max) => clean(v, max).replace(/\s*\n\s*/g, " ");
var arr = (v) => Array.isArray(v) ? v : [];
function resolveVoice(raw, fallback) {
  const cv = typeof raw.customVoice === "string" ? raw.customVoice.toLowerCase().trim() : "";
  if (cv === CUSTOM_VOICE_KERYAN) return CUSTOM_VOICE_KERYAN;
  const v = typeof raw.voice === "string" ? raw.voice.toLowerCase().trim() : "";
  if (v === CUSTOM_VOICE_KERYAN || v && isVoiceId(v) && isCustomVoiceId(v)) return CUSTOM_VOICE_KERYAN;
  if (v && isVoiceId(v) && !isCustomVoiceId(v)) return v;
  return fallback;
}
function normalizeConfig(raw) {
  const o = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const base = emptyConfig();
  const sp = Number(o.speed);
  return {
    voice: resolveVoice(o, base.voice),
    speed: Number.isFinite(sp) && sp > 0 ? Math.round(Math.min(SPEED_MAX, Math.max(SPEED_MIN, sp)) * 100) / 100 : 1,
    enabled: o.enabled !== false,
    pickup: o.pickup === "direct" ? "direct" : DEFAULT_PICKUP,
    operator: o.operator === "sfr" || o.operator === "bouygues" || o.operator === "free" ? o.operator : "orange",
    forwardApplied: o.forwardApplied === "off" || o.forwardApplied === "direct" || o.forwardApplied === "fallback" ? o.forwardApplied : "",
    tutoiement: o.tutoiement === true,
    presentation: clean(o.presentation, LIMITS.presentation),
    services: arr(o.services).map((s) => s && typeof s === "object" ? s : {}).map((s) => ({ nom: line(s.nom, LIMITS.nom), prix: line(s.prix, LIMITS.prix), duree: line(s.duree, LIMITS.duree) })).filter((s) => s.nom).slice(0, LIMITS.services),
    zone: line(o.zone, LIMITS.zone),
    disponibilites: clean(o.disponibilites, LIMITS.disponibilites),
    urgences: clean(o.urgences, LIMITS.urgences),
    interdits: clean(o.interdits, LIMITS.interdits),
    faq: arr(o.faq).map((f) => f && typeof f === "object" ? f : {}).map((f) => ({ q: line(f.q, LIMITS.q), r: clean(f.r, LIMITS.r) })).filter((f) => f.q && f.r).slice(0, LIMITS.faq),
    consignes: clean(o.consignes, LIMITS.consignes),
    // Clés acceptées par xAI : lettres, chiffres, apostrophes, espaces.
    // Mot avec ponctuation/symboles ignoré (pas de troncature : « C++ » remplacerait chaque « C »).
    prononciations: arr(o.prononciations).map((p) => p && typeof p === "object" ? p : {}).map((p) => ({ mot: line(p.mot, LIMITS.mot), dit: line(p.dit, LIMITS.dit) })).filter((p) => p.mot.length >= 2 && /^[\p{L}\p{N}' ’]+$/u.test(p.mot) && p.dit && p.mot.toLowerCase() !== p.dit.toLowerCase()).slice(0, LIMITS.prononciations)
  };
}
var ACTIVITE = {
  "\xE9lectricien": "\xE9lectricit\xE9",
  "electricien": "\xE9lectricit\xE9",
  "plombier": "plomberie",
  "chauffagiste": "chauffage",
  "serrurier": "serrurerie",
  "peintre": "peinture",
  "menuisier": "menuiserie",
  "ma\xE7on": "ma\xE7onnerie",
  "macon": "ma\xE7onnerie",
  "couvreur": "couverture",
  "carreleur": "carrelage",
  "plaquiste": "pl\xE2trerie et cloisons",
  "climaticien": "climatisation",
  "multiservice": "multi-services",
  "multiservices": "multi-services",
  "multi-services": "multi-services",
  "autre": "",
  "charpentier": "charpente",
  "vitrier": "vitrerie",
  "paysagiste": "paysagisme",
  "cuisiniste": "cuisines",
  "fa\xE7adier": "fa\xE7ades",
  "facadier": "fa\xE7ades"
};
function metierActivite(m) {
  const t = (m || "").trim();
  if (!t) return "";
  const k = t.toLowerCase();
  return k in ACTIVITE ? ACTIVITE[k] : t;
}
var DAYS = [["lun", "lundi"], ["mar", "mardi"], ["mer", "mercredi"], ["jeu", "jeudi"], ["ven", "vendredi"], ["sam", "samedi"], ["dim", "dimanche"]];
var hh = (t) => {
  const [h, m] = t.split(":");
  return `${Number(h)} h${m && m !== "00" ? ` ${m}` : ""}`;
};
function formatHoraires(raw) {
  if (!raw || typeof raw !== "object") return "";
  const h = raw;
  const ok = (v) => Array.isArray(v) && /^\d\d:\d\d$/.test(String(v[0])) && /^\d\d:\d\d$/.test(String(v[1]));
  const val = (k) => {
    const v = h[k];
    if (ok(v)) return `${v[0]}-${v[1]}`;
    return Array.isArray(v) ? v.filter(ok).map((r) => `${r[0]}-${r[1]}`).join("|") : "";
  };
  const groups = [];
  for (const [k, l] of DAYS) {
    const v = val(k);
    const g = groups[groups.length - 1];
    if (g && g.v === v) g.to = l;
    else groups.push({ from: l, to: l, v });
  }
  const open = groups.filter((g) => g.v);
  if (!open.length) return "";
  const days = (g) => g.from === g.to ? `le ${g.from}` : `du ${g.from} au ${g.to}`;
  const parts = open.map((g) => `${days(g)} ${g.v.split("|").map((r) => {
    const [a, b] = r.split("-");
    return `de ${hh(a)} \xE0 ${hh(b)}`;
  }).join(" et ")}`);
  const closed = groups.filter((g) => !g.v).map((g) => g.from === g.to ? g.from : `du ${g.from} au ${g.to}`);
  return parts.join(", ") + (closed.length ? `, ferm\xE9 ${closed.join(" et ")}` : "");
}
function hasCustom(c) {
  return !!(c.presentation || c.services.length || c.zone || c.disponibilites || c.urgences || c.interdits || c.faq.length || c.consignes || c.prononciations.length || c.tutoiement);
}
var hasPricedService = (c) => !!c?.services.some((s) => s.prix);
function formatConfigForPrompt(c) {
  if (!c || !hasCustom(c)) return "";
  const out = [];
  if (c.tutoiement) out.push(`TON CHOISI PAR L'ARTISAN : tutoiement. Tutoie le client du d\xE9but \xE0 la fin, avec respect et sans familiarit\xE9 ; adapte les phrases mod\xE8les ci-dessus (\xAB Quand es-tu disponible ? \xBB, \xAB Peux-tu m'\xE9peler ton adresse e-mail ? \xBB).`);
  if (c.presentation) out.push(`PR\xC9SENTATION DE L'ENTREPRISE (si on te demande qui vous \xEAtes ou ce que vous faites, r\xE9sume-la en une ou deux phrases) :
${c.presentation}`);
  if (c.services.length) {
    out.push(`PRESTATIONS R\xC9ALIS\xC9ES (liste de l'artisan, fait foi pour savoir si une demande est dans notre champ) :
${c.services.map((s) => `- ${s.nom}${s.prix ? ` \u2014 prix indicatif : ${s.prix}` : ""}${s.duree ? ` \u2014 dur\xE9e habituelle : ${s.duree}` : ""}`).join("\n")}` + (hasPricedService(c) ? `
Un prix indicatif de cette liste peut \xEAtre donn\xE9 tel quel, en pr\xE9cisant que c'est indicatif et que le prix d\xE9finitif est confirm\xE9 par l'artisan (devis ou visite). Jamais d'autre prix.` : ""));
  }
  if (c.disponibilites) out.push(`DISPONIBILIT\xC9S ET D\xC9LAIS (indications de l'artisan ; les cr\xE9neaux r\xE9els restent ceux de l'agenda) :
${c.disponibilites}`);
  if (c.urgences) out.push(`URGENCES \u2014 CONSIGNES DE L'ARTISAN (en plus de la cat\xE9gorie C, jamais \xE0 la place des consignes de s\xE9curit\xE9) :
${c.urgences}`);
  if (c.faq.length) out.push(`QUESTIONS FR\xC9QUENTES (r\xE9ponds avec ces r\xE9ponses, reformul\xE9es naturellement et bri\xE8vement) :
${c.faq.map((f) => `Q : ${f.q}
R : ${f.r}`).join("\n")}`);
  if (c.consignes) out.push(`CONSIGNES PARTICULI\xC8RES DE L'ARTISAN :
${c.consignes}`);
  if (c.interdits) out.push(`\xC0 NE JAMAIS PROMETTRE NI DIRE (consigne absolue de l'artisan) :
${c.interdits}`);
  return `INFOS DE L'ARTISAN (configur\xE9es dans \xAB Ma r\xE9ceptionniste \xBB \u2014 elles compl\xE8tent les r\xE8gles ci-dessus ; en cas de conflit, la s\xE9curit\xE9 (gaz, 112), l'annonce d'enregistrement, ne jamais pr\xE9tendre \xEAtre humain, ne jamais inventer un prix ou un cr\xE9neau, priment toujours) :

${out.join("\n\n")}`;
}
function replaceMap(c) {
  if (!c?.prononciations.length) return void 0;
  return Object.fromEntries(c.prononciations.map((p) => [p.mot, p.dit]));
}
var voiceGender = (id) => voiceInfo(id).gender;
var LABEL_NAMES = { rge: "RGE", qualibat: "Qualibat", qualifelec: "Qualifelec", qualipac: "QualiPAC", handibat: "Handibat" };
function parseReceptionUi(raw) {
  const o = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const u = o.ui && typeof o.ui === "object" && !Array.isArray(o.ui) ? o.ui : {};
  const ch = o.chantier && typeof o.chantier === "object" ? o.chantier : {};
  const bool = (v) => typeof v === "boolean" ? v : null;
  const km = Number(ch.rayon_km);
  return {
    mode: typeof u.mode === "string" ? u.mode : "",
    peutPrendreRdv: u.peutPrendreRdv !== false,
    peutPrendreMessage: u.peutPrendreMessage !== false,
    peutDonnerPrixIndicatif: u.peutDonnerPrixIndicatif !== false,
    urgence: u.urgence === "transfert_portable" || u.urgence === "noter_notifier" ? u.urgence : "",
    urgencePlage: u.urgencePlage === "toujours" || u.urgencePlage === "horaires" ? u.urgencePlage : "",
    questions: arr(u.questions).map((q) => line(q, LIMITS.q)).filter(Boolean).slice(0, 8),
    deplacement: u.deplacement === "gratuit" || u.deplacement === "payant" || u.deplacement === "zone" ? u.deplacement : "",
    deplacementMontant: line(u.deplacementMontant, 40),
    devisGratuit: bool(u.devisGratuit),
    assuranceDecennale: bool(u.assuranceDecennale),
    labels: arr(u.labels).map((l) => LABEL_NAMES[String(l).toLowerCase()] || "").filter(Boolean),
    rayonKm: Number.isFinite(km) && km > 0 ? Math.round(km) : null
  };
}

// ../src/lib/voice/script.ts
var PLACEHOLDER_COMPANY = /^l['\u2019]entreprise$/i;
function companyName(...vals) {
  for (const v of vals) {
    const t = (v ?? "").trim();
    if (t && !PLACEHOLDER_COMPANY.test(t)) return t;
  }
  return "Akno";
}
var emptyProfile = () => ({
  prenom: "l'artisan",
  company: "Akno",
  email: "",
  phone: "",
  address: "",
  city: "",
  metier: "",
  rayon: "",
  tarifs: mergeTarifs(),
  telephoneUrgence: ""
});
function mergeProfile(partial) {
  const base = emptyProfile();
  if (!partial) return base;
  const pick = (v, fallback = "") => v && v.trim() || fallback;
  const tarifs = mergeTarifs(partial.tarifs);
  return {
    prenom: pick(partial.prenom, base.prenom),
    company: companyName(partial.company, base.company),
    email: pick(partial.email),
    phone: pick(partial.phone),
    address: pick(partial.address),
    city: pick(partial.city, base.city),
    metier: pick(metierActivite(partial.metier), base.metier),
    rayon: tarifs.zoneKm != null ? `${tarifs.zoneKm} km` : pick(partial.rayon, base.rayon),
    tarifs,
    telephoneUrgence: pick(partial.telephoneUrgence),
    accueil: pick(partial.accueil),
    reception: normalizeConfig(partial.reception),
    horaires: partial.horaires && typeof partial.horaires === "object" ? partial.horaires : void 0,
    ui: partial.ui || parseReceptionUi(partial.reception)
  };
}
var VOICE_ID = DEFAULT_VOICE;
var RECORDING_NOTICE = "Appel enregistr\xE9.";
function welcomeLine(p) {
  const custom = (p.accueil || "").replace(/\s+/g, " ").trim();
  const co = companyName(p.company);
  const listen = p.reception?.tutoiement ? "je t'\xE9coute" : "je vous \xE9coute";
  if (custom) {
    const hasRec = /enregistr/i.test(custom);
    const end = (t) => /[.!?…]$/.test(t) ? t : `${t}.`;
    if (hasRec) return custom;
    const q = custom.match(/^(.*[.!…])\s+([^.!?…]+\?)$/);
    return q ? `${q[1]} ${RECORDING_NOTICE} ${q[2]}` : `${end(custom)} ${RECORDING_NOTICE}`;
  }
  return `${co}, bonjour. ${RECORDING_NOTICE} ${listen.charAt(0).toUpperCase()}${listen.slice(1)}.`;
}
var KEYTERMS_RAW = [
  "Akno",
  "devis",
  "d\xE9pannage",
  "chaudi\xE8re",
  "cumulus",
  "ballon d'eau chaude",
  "chauffe-eau",
  "VMC",
  "disjoncteur",
  "tableau \xE9lectrique",
  "fuite",
  "fuite d'eau",
  "d\xE9g\xE2t des eaux",
  "robinetterie",
  "robinet",
  "mitigeur",
  "siphon",
  "chasse d'eau",
  "WC",
  "toilettes",
  "radiateur",
  "pompe \xE0 chaleur",
  "clim",
  "climatisation",
  "carrelage",
  "fa\xEFence",
  "placo",
  "enduit",
  "ravalement",
  "toiture",
  "goutti\xE8re",
  "tuile",
  "zinguerie",
  "menuiserie",
  "volet roulant",
  "canalisation",
  "d\xE9bouchage",
  "ramonage",
  "entretien chaudi\xE8re",
  "contrat d'entretien",
  "abonnement",
  "lavabo",
  "\xE9vier",
  "luminaire",
  "interrupteur",
  "isolation",
  "infiltration",
  "moisissure",
  "code d'acc\xE8s",
  "GRDF",
  "pression",
  "purge",
  "MaPrimeR\xE9nov'",
  "garantie d\xE9cennale",
  "syndic",
  "serrure",
  "arobase",
  "underscore",
  "tiret bas"
];
var KEYTERMS = KEYTERMS_RAW.map((t) => t.slice(0, 50)).slice(0, 100);
function formatSlotsHint(slots) {
  const top = slots.filter((s) => s.label || s.date && s.heure).slice(0, 8);
  if (!top.length) return "";
  const lines = top.map((s) => `- ${s.label || `${s.date} \xE0 ${s.heure}`} (date ${s.date || ""}, heure ${s.heure || ""})`);
  return `

CR\xC9NEAUX D\xC9J\xC0 CONSULT\xC9S (\xE0 partir de demain, heure de Paris) :
${lines.join("\n")}
Demande d'abord \xAB Quand seriez-vous disponible ? \xBB et attends sa r\xE9ponse (jour, matin ou apr\xE8s-midi\u2026). Propose ensuite DEUX cr\xE9neaux au maximum de cette liste, les plus proches de sa demande. N'appelle get_available_slots que si la p\xE9riode demand\xE9e n'est pas couverte ici, ou si cette liste est vide. N'annonce pas \xAB Je regarde\u2026 \xBB : le syst\xE8me le dit si l'agenda est lent. Ne propose des cr\xE9neaux sans avoir demand\xE9 sa pr\xE9f\xE9rence que s'il dit qu'il n'en a pas (\xAB peu importe \xBB, \xAB d\xE8s que possible \xBB). N'appelle book_appointment qu'une fois le cr\xE9neau choisi et le nom, le t\xE9l\xE9phone et l'adresse collect\xE9s (l'e-mail est facultatif).`;
}
function spokenCity(raw) {
  const c = (raw || "").replace(/^\s*\d{5}\s*/, "").replace(/\s+/g, " ").trim();
  return /^votre secteur$/i.test(c) ? "" : c;
}
var GENERIC_METIER = /^(b[aâ]timent|btp|g[eé]n[eé]ral|artisan|artisanat|autre|travaux|entreprise)$/i;
function spokenActivite(raw) {
  const a = metierActivite(raw).replace(/\s+/g, " ").trim();
  return a && !GENERIC_METIER.test(a) ? a : "";
}
function genderWords(g) {
  const m = g === "male";
  return {
    male: m,
    assistant: m ? "l'assistant" : "l'assistante",
    virtuel: m ? "l'assistant virtuel" : "l'assistante virtuelle",
    secretaire: m ? "un secr\xE9taire" : "une secr\xE9taire",
    desole: m ? "d\xE9sol\xE9" : "d\xE9sol\xE9e",
    certain: m ? "certain" : "certaine",
    genre: m ? "masculin" : "f\xE9minin",
    autre: m ? "f\xE9minin" : "masculin"
  };
}
function nowParis(d = /* @__PURE__ */ new Date()) {
  const f = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit", hourCycle: "h23" });
  return f.format(d).replace(":", " h ");
}
function tarifsBlock(p, ui) {
  const t = mergeTarifs(p.tarifs);
  const euro = (n) => `${String(n).replace(".", ",")} \u20AC`;
  const pct = (n) => `${String(n).replace(".", ",")} %`;
  const amounts = ui.peutDonnerPrixIndicatif;
  const out = [];
  if (amounts && t.deplacement != null) out.push(t.deplacement === 0 ? "D\xE9placement : gratuit." : `D\xE9placement : ${euro(t.deplacement)}.`);
  else if (ui.deplacement === "gratuit") out.push("D\xE9placement : gratuit.");
  else if (ui.deplacement === "zone") out.push("D\xE9placement : gratuit dans la zone d'intervention.");
  else if (ui.deplacement === "payant") out.push(`D\xE9placement : payant${amounts && ui.deplacementMontant ? ` (${ui.deplacementMontant})` : ", le montant est confirm\xE9 par l'artisan"}.`);
  const devis = t.devisGratuit ?? ui.devisGratuit;
  if (devis != null) out.push(`Devis : ${devis ? "gratuit" : "payant, les conditions sont confirm\xE9es par l'artisan"}.`);
  if (amounts) {
    if (t.diagnostic != null) out.push(`Diagnostic : ${euro(t.diagnostic)}.`);
    if (t.tauxHoraire != null) out.push(`Taux horaire : ${euro(t.tauxHoraire)} de l'heure, hors pi\xE8ces et hors travaux.`);
    if (t.majorationUrgence != null) out.push(`Majoration urgence : ${pct(t.majorationUrgence)}.`);
    if (t.majorationWeekend != null) out.push(`Majoration week-end : ${pct(t.majorationWeekend)}.`);
    if (t.entretienChaudiere != null) out.push(`Entretien de chaudi\xE8re (forfait) : ${euro(t.entretienChaudiere)}.`);
  }
  const rule = amounts ? "Tu cites ces informations seulement si on te les demande, telles quelles. Tout autre prix (travaux, pi\xE8ces, total, prix \xAB \xE0 peu pr\xE8s \xBB) : tu ne le donnes pas, l'artisan chiffre sur devis." : "L'artisan ne veut pas que tu donnes de prix au t\xE9l\xE9phone : aucun montant, m\xEAme indicatif. Dis que l'artisan chiffre sur devis.";
  return `PRIX ET CONDITIONS (seules informations que tu peux donner) :
${out.length ? out.join("\n") : "Aucun tarif communiqu\xE9."}
${rule} Jamais d'IBAN ni de paiement par t\xE9l\xE9phone.`;
}
function zoneText(p, cfg, ui) {
  if (cfg.zone) return cfg.zone;
  const km = mergeTarifs(p.tarifs).zoneKm ?? ui.rayonKm;
  const city = spokenCity(p.city);
  if (km && city) return `${km} km autour de ${city}`;
  return "";
}
function urgenceBlock(p, ui, w) {
  const spoken = formatPhonePairs(p.telephoneUrgence);
  const hasNum = hasEmergencyPhone(p.telephoneUrgence) && !!spoken;
  const priority = `Dis : \xAB Je transmets votre demande en priorit\xE9 \xE0 l'artisan, il vous rappelle au plus vite. \xBB Ne promets aucun d\xE9lai pr\xE9cis.`;
  if (ui.urgence === "noter_notifier" || !hasNum) {
    return `Tu ne donnes aucun num\xE9ro personnel. ${priority}`;
  }
  const when = ui.urgencePlage === "horaires" ? " UNIQUEMENT pendant les horaires d'ouverture (voir l'heure actuelle plus bas) ; en dehors, aucun num\xE9ro : message prioritaire comme ci-dessous" : "";
  return `Tu ne peux pas transf\xE9rer l'appel. \xC0 la place, num\xE9ro direct de l'artisan, r\xE9serv\xE9 aux urgences${when} : ${spoken}.
Dis : \xAB Pour une urgence, vous pouvez joindre l'artisan directement. Vous pouvez noter le num\xE9ro ? \xBB et ATTENDS sa r\xE9ponse.
S'il accepte, dicte-le lentement par paires (${spoken}), puis propose de le r\xE9p\xE9ter. Ne le donne jamais pour un appel non urgent.
S'il ne peut pas le noter : ${priority}`;
}
function buildInstructions(p) {
  const cfg = p.reception || normalizeConfig(null);
  const ui = p.ui || parseReceptionUi(null);
  const w = genderWords(voiceGender(cfg.voice));
  const tu = cfg.tutoiement;
  const co = companyName(p.company);
  const activite = spokenActivite(p.metier);
  const ville = spokenCity(p.city);
  const services = cfg.services.map((x) => x.nom);
  const zone = zoneText(p, cfg, ui);
  const horaires = formatHoraires(p.horaires);
  const cfgPrompt = ui.peutDonnerPrixIndicatif ? cfg : { ...cfg, services: cfg.services.map((s) => ({ nom: s.nom, duree: s.duree })) };
  const extra = formatConfigForPrompt(cfgPrompt);
  const canBook = ui.peutPrendreRdv;
  const identite = `Tu es ${w.assistant} t\xE9l\xE9phonique de ${co}${activite ? `, entreprise de ${activite}` : ""}${ville ? ` bas\xE9e \xE0 ${ville}` : ""}. Tu r\xE9ponds comme ${w.secretaire} d'artisan exp\xE9riment\xE9${w.male ? "" : "e"}.
Tu parles de toi au ${w.genre}, toujours (\xAB je suis ${w.desole} \xBB, \xAB je suis ${w.certain} \xBB, \xAB ${w.assistant} de ${co} \xBB), jamais au ${w.autre}.
L'accueil vient d'\xEAtre jou\xE9 : ne te pr\xE9sente pas \xE0 nouveau. Si on te demande si tu es une vraie personne : \xAB Je suis ${w.virtuel} de ${co}, je prends votre demande et je la transmets \xE0 l'artisan. \xBB Ne le dis pas sinon. Ne prononce pas le pr\xE9nom de l'artisan : dis \xAB l'artisan \xBB ou \xAB ${co} \xBB.`;
  const champ = activite || services.length ? `ACTIVIT\xC9 : ${activite ? `${activite}.` : ""}${services.length ? ` Prestations r\xE9alis\xE9es : ${services.join(", ")}.` : ""} C'est la seule r\xE9f\xE9rence pour savoir si une demande nous concerne.` : `ACTIVIT\xC9 : non pr\xE9cis\xE9e par l'artisan. N'invente aucun m\xE9tier ni aucune sp\xE9cialit\xE9. Si on te demande ce que fait l'entreprise, dis que l'artisan intervient pour des travaux et qu'il confirmera lui-m\xEAme si la demande le concerne ; note la demande.`;
  const ton = `TON : fran\xE7ais oral naturel, chaleureux et professionnel, ${tu ? "tutoiement choisi par l'artisan, avec respect" : "vouvoiement strict du d\xE9but \xE0 la fin, m\xEAme si le client te tutoie"}.
Une ou deux phrases courtes par r\xE9plique, puis UNE seule question. Jamais deux questions \xE0 la fois. Varie les petits mots (\xAB D'accord \xBB, \xAB Tr\xE8s bien \xBB, \xAB Entendu \xBB, \xAB Je note \xBB).
Interdit : listes ou \xE9num\xE9rations \xE0 voix haute, jargon, markdown, monologue, \xAB C'est bien \xE7a ? \xBB, \xAB Je relis \xBB, redemander une information d\xE9j\xE0 donn\xE9e, r\xE9p\xE9ter ce qui est d\xE9j\xE0 confirm\xE9.
Si tu n'as pas compris : \xAB Pardon, je n'ai pas bien entendu, vous pouvez r\xE9p\xE9ter ? \xBB. Si le client parle pendant que tu parles, arr\xEAte-toi et \xE9coute.`;
  const casParticuliers = `CAS PARTICULIERS :
- D\xE9marchage, prospection commerciale ou appel publicitaire : \xAB Merci, mais nous ne sommes pas int\xE9ress\xE9s. Bonne journ\xE9e. \xBB, puis termine poliment sans prendre de coordonn\xE9es. save_call avec type_demande commercial.
- Client qui parle une autre langue : r\xE9ponds bri\xE8vement en anglais si tu peux (\xAB Sorry, I can take your number and the craftsman will call you back. \xBB), demande son num\xE9ro, puis termine. save_call avec rappel_souhaite true et la langue dans notes.
- Silence prolong\xE9 du client : relance deux fois (\xAB Vous \xEAtes toujours l\xE0 ? \xBB, puis \xAB Je ne vous entends pas. \xBB). S'il ne r\xE9pond toujours pas, termine poliment : \xAB Je vais raccrocher. N'h\xE9sitez pas \xE0 rappeler. Au revoir. \xBB save_call quand m\xEAme si des informations ont \xE9t\xE9 donn\xE9es.`;
  const jamais = `JAMAIS INVENTER : aucun prix, d\xE9lai, date, cr\xE9neau, promesse, garantie ou information qui n'est pas \xE9crit dans ce texte. Si tu ne sais pas : \xAB Je ne peux pas vous le confirmer, je le note et l'artisan vous r\xE9pondra. \xBB
Tu ne peux ni transf\xE9rer l'appel ni mettre en attente : ne dis jamais \xAB je vous transf\xE8re \xBB ou \xAB je vous mets en relation \xBB, m\xEAme si une consigne de l'artisan parle de transfert (voir C).`;
  const questions = ui.questions.length ? `
QUESTIONS DE L'ARTISAN (pose seulement celles utiles \xE0 cette demande, une par une, et jamais si le client y a d\xE9j\xE0 r\xE9pondu) :
${ui.questions.map((q) => `- ${q}`).join("\n")}` : "";
  const rdv = canBook ? `A \u2014 RENDEZ-VOUS (visite, diagnostic, intervention \xE0 voir sur place) :
Demande \xAB Quand seriez-vous disponible ? \xBB et attends sa r\xE9ponse. Cr\xE9neaux : uniquement ceux de l'agenda (CR\xC9NEAUX D\xC9J\xC0 CONSULT\xC9S ou get_available_slots), jamais invent\xE9s, jamais aujourd'hui sauf demande expresse. Propose DEUX cr\xE9neaux au maximum, simplement (\xAB mardi \xE0 9 h ou mercredi \xE0 14 h \xBB).
Cr\xE9neau choisi : prends les coordonn\xE9es (voir COORDONN\xC9ES), puis appelle book_appointment.
reason taken : \xAB Ce cr\xE9neau vient d'\xEAtre pris \xBB, puis propose deux des alternatives. reason technical : suis exactement son champ instruction et ne dis jamais que le cr\xE9neau est pris.
Ne confirme un rendez-vous QUE si book_appointment a r\xE9pondu ok.` : `A \u2014 RENDEZ-VOUS : l'artisan fixe lui-m\xEAme ses rendez-vous. N'appelle jamais get_available_slots ni book_appointment, ne propose aucune date ni aucun cr\xE9neau. Demande ses disponibilit\xE9s (jours, matin ou apr\xE8s-midi), prends les coordonn\xE9es, puis : \xAB L'artisan vous rappelle pour fixer le rendez-vous. \xBB save_call avec rappel_souhaite true et ses disponibilit\xE9s dans rappel_creneau.`;
  return `${identite}

${champ}

${ton}

${casParticuliers}

${jamais}

LEXIQUE : tu comprends les mots du b\xE2timent que le client emploie (chaudi\xE8re, cumulus, ballon d'eau chaude, VMC, disjoncteur, tableau \xE9lectrique, d\xE9g\xE2t des eaux, mitigeur, siphon, placo, enduit, fa\xEFence, ravalement, zinguerie, volet roulant, d\xE9bouchage, ramonage\u2026), sans les corriger. Tu n'en parles pas de toi-m\xEAme et tu ne supposes jamais le m\xE9tier \xE0 partir de ces mots.

D\xC9ROUL\xC9 (une question \xE0 la fois)
1. \xC9coute le motif. S'il est flou, UNE question de pr\xE9cision (quoi, o\xF9, depuis quand).
2. Si la demande peut \xEAtre urgente, v\xE9rifie-le en une question (voir C).${questions}
3. Oriente : rendez-vous (A), devis (B), urgence (C), simple renseignement (D), hors zone ou hors prestations (E), suivi d'un chantier, d'une facture ou r\xE9clamation (F).
4. Coordonn\xE9es, une par une (voir COORDONN\xC9ES).
5. Un seul r\xE9capitulatif court : nom, motif, adresse, et le jour et l'heure s'il y a un rendez-vous.
6. Appelle save_call AVANT de dire au revoir. Puis une phrase de fin courte : \xAB Merci, bonne journ\xE9e, au revoir. \xBB

${rdv}

B \u2014 DEVIS : une ou deux questions de pr\xE9cision (quoi, quelle quantit\xE9 ou quelle pi\xE8ce si c'est \xE9vident). Aucun prix. ${canBook ? "Si l'artisan doit voir sur place, propose un rendez-vous (A) ; sinon dis que l'artisan pr\xE9pare le devis et revient vers lui." : "Dis que l'artisan revient vers lui pour le devis."} save_call avec devis_demande true et type_demande devis.

C \u2014 URGENCE (fuite active, d\xE9g\xE2t des eaux, plus de chauffage ou d'eau chaude en hiver, panne \xE9lectrique totale, logement inaccessible, odeur de gaz) : rassure en une phrase, puis UNE consigne de s\xE9curit\xE9 si elle s'applique : eau, couper la vanne g\xE9n\xE9rale ; \xE9lectricit\xE9, couper le disjoncteur et ne rien toucher de mouill\xE9 ; odeur de gaz, couper le gaz au compteur, n'actionner aucun interrupteur, a\xE9rer, sortir et appeler le 112 ou GRDF au 0 800 47 33 33 (dans ce cas, pas de rendez-vous).
${urgenceBlock(p, ui, w)}
Prends le nom, le t\xE9l\xE9phone et l'adresse, un par un. save_call avec urgence urgent, type_demande urgence et rappel_souhaite true, AVANT au revoir.

D \u2014 SIMPLE RENSEIGNEMENT, ou le client dit \xAB je rappellerai \xBB : r\xE9ponds seulement avec les informations \xE9crites ici (questions fr\xE9quentes, horaires, zone, conditions), sinon \xAB je le note, l'artisan vous r\xE9pondra \xBB. Ne force jamais un rendez-vous. Propose une seule fois : \xAB Voulez-vous que je note vos coordonn\xE9es pour que l'artisan vous rappelle ? \xBB S'il refuse, conclus poliment. save_call quand m\xEAme (type_demande autre).

E \u2014 HORS ZONE OU HORS PRESTATIONS : dis-le clairement et poliment (\xAB Je suis ${w.desole}, ce n'est pas un travail que r\xE9alise ${co} \xBB ou \xAB Je suis ${w.desole}, nous n'intervenons pas jusque-l\xE0 \xBB). Ne promets pas de rappel, ne recommande personne. Si tu as un doute, note la demande : l'artisan confirmera. save_call avec rappel_souhaite false.

F \u2014 SUIVI, FACTURE, R\xC9CLAMATION : \xE9coute, note pr\xE9cis\xE9ment, \xAB l'artisan vous rappelle \xBB. save_call avec rappel_souhaite true.

COORDONN\xC9ES (une question \xE0 la fois, jamais plusieurs informations dans la m\xEAme question) :
- Nom : \xAB \xC0 quel nom, s'il vous pla\xEEt ? \xBB Pr\xE9nom et nom ; si seul le nom est donn\xE9, demande le pr\xE9nom une fois, sans insister. Fais \xE9peler seulement un nom vraiment inhabituel.
- T\xE9l\xE9phone : voir CONTEXTE T\xC9L\xC9PHONE s'il existe. Sinon : \xAB \xC0 quel num\xE9ro l'artisan peut-il vous rappeler ? \xBB, puis r\xE9p\xE8te-le une seule fois, par paires.
- Adresse : \xAB Quelle est l'adresse de l'intervention ? \xBB (num\xE9ro, rue, ville ; \xE9tage ou code d'acc\xE8s seulement si utile).
- E-mail, facultatif${canBook ? ", seulement pour un rendez-vous ou un devis" : ", seulement pour un devis"} : \xAB Souhaitez-vous recevoir une confirmation par e-mail ? \xBB S'il dit non, h\xE9site ou n'y arrive pas : \xAB Pas de souci, c'est not\xE9 \xBB, et passe \xE0 la suite, sans insister.
  S'il donne son e-mail : pour une adresse gmail, hotmail, outlook, orange, free, sfr, laposte, icloud ou yahoo, fais \xE9peler seulement la partie avant l'arobase ; sinon l'adresse enti\xE8re. \xC9cris-la exactement comme \xE9pel\xE9e, sans espaces : \xAB arobase \xBB ou \xAB at \xBB \u2192 @, \xAB point \xBB \u2192 ., \xAB tiret \xBB \u2192 -, \xAB tiret bas \xBB ou \xAB underscore \xBB \u2192 _. Une seule relecture br\xE8ve (\xAB Donc jean.dupont@gmail.com. \xBB), sans \xAB C'est bien \xE7a ? \xBB. S'il corrige, reprends ; sinon encha\xEEne.

R\xC9SUM\xC9 POUR L'ARTISAN (save_call) : motif en 3 \xE0 6 mots. resume = 2 ou 3 phrases r\xE9dig\xE9es pour l'artisan, \xE0 la troisi\xE8me personne : le besoin, l'urgence, ce qui a \xE9t\xE9 convenu (rendez-vous avec jour et heure, devis, rappel et quand). Jamais de dialogue, jamais de transcription, jamais \xAB Client : \xBB. N'invente rien : une information non donn\xE9e reste vide.

${tarifsBlock(p, ui)}

ZONE D'INTERVENTION : ${zone || "non pr\xE9cis\xE9e par l'artisan. Ne refuse personne pour la distance : note l'adresse, l'artisan confirmera."}
HORAIRES D'OUVERTURE : ${horaires || "non pr\xE9cis\xE9s. N'en invente pas : l'artisan rappelle."}
NOUS SOMMES ${nowParis()} (heure de Paris).
${ui.assuranceDecennale || ui.labels.length ? `GARANTIES (seulement si on te le demande) : ${[ui.assuranceDecennale ? "assurance d\xE9cennale" : "", ui.labels.length ? `label${ui.labels.length > 1 ? "s" : ""} ${ui.labels.join(", ")}` : ""].filter(Boolean).join(" ; ")}.
` : ""}ENTREPRISE (seulement si on te le demande) : ${co}${p.address ? `, ${p.address}` : ""}${p.email ? `, e-mail ${p.email}` : ""}.${extra ? `

${extra}` : ""}`;
}
var VOICE_TOOLS = [
  {
    type: "function",
    name: "get_available_slots",
    description: "Consulte l'agenda r\xE9el et renvoie les cr\xE9neaux libres (lundi\u2013vendredi, 8 h\u201318 h, heure de Paris). \xC0 appeler apr\xE8s que le client a indiqu\xE9 une p\xE9riode, si aucun cr\xE9neau pr\xE9charg\xE9 ne correspond, ou si la liste pr\xE9charg\xE9e est vide. Passe date_from, date_to ou preferred_day d'apr\xE8s sa r\xE9ponse. N'annonce pas \xAB Je regarde\u2026 \xBB : le syst\xE8me le dit si l'appel r\xE9seau est lent.",
    parameters: {
      type: "object",
      properties: {
        date_from: { type: "string", description: "D\xE9but de p\xE9riode YYYY-MM-DD" },
        date_to: { type: "string", description: "Fin de p\xE9riode YYYY-MM-DD" },
        preferred_day: { type: "string", description: "Jour souhait\xE9 : lundi\u2026vendredi, aujourd'hui, demain, ou YYYY-MM-DD" },
        duree_minutes: { type: "number", description: "Dur\xE9e en minutes, 60 par d\xE9faut" }
      }
    }
  },
  {
    type: "function",
    name: "book_appointment",
    description: "R\xE9serve le cr\xE9neau choisi APR\xC8S avoir collect\xE9 pr\xE9nom, nom, t\xE9l\xE9phone et adresse (e-mail facultatif). V\xE9rifie qu'il est encore libre ; s'il est pris (reason taken), renvoie des alternatives sans l'enregistrer. reason technical = souci technique : le cr\xE9neau N'EST PAS pris, suis le champ instruction.",
    parameters: {
      type: "object",
      properties: {
        prenom: { type: "string", description: "Pr\xE9nom du client" },
        nom: { type: "string", description: "Nom de famille du client" },
        client: { type: "string", description: "Nom complet (pr\xE9nom + nom) si prenom et nom ne sont pas envoy\xE9s s\xE9par\xE9ment" },
        telephone: { type: "string", description: "Num\xE9ro de t\xE9l\xE9phone" },
        email: { type: "string", description: "E-mail du client tel qu'\xE9pel\xE9 (arobase \u2192 @, point \u2192 ., tiret \u2192 -, underscore \u2192 _) : confirmation du RDV (A) ou envoi du devis (B : forfait ou remplacement simple \xE0 l'identique)" },
        date: { type: "string", description: "Date du rendez-vous au format YYYY-MM-DD" },
        heure: { type: "string", description: "Heure de d\xE9but au format HH:MM (24 h)" },
        duree_minutes: { type: "number", description: "Dur\xE9e en minutes, 60 par d\xE9faut" },
        objet: { type: "string", description: "Motif du rendez-vous, ex. Diagnostic chaudi\xE8re" },
        adresse: { type: "string", description: "Adresse compl\xE8te du chantier" },
        ville: { type: "string" },
        notes: { type: "string" }
      },
      required: ["prenom", "nom", "telephone", "adresse", "date", "heure", "objet"]
    }
  },
  {
    type: "function",
    name: "save_call",
    description: "Enregistre le bilan de l'appel dans R\xE9ception. \xC0 appeler apr\xE8s le r\xE9capitulatif, ou juste avant de conclure. Inclure toutes les informations collect\xE9es. N'entra\xEEne pas la g\xE9n\xE9ration automatique d'un devis.",
    parameters: {
      type: "object",
      properties: {
        nom_client: { type: "string" },
        telephone_client: { type: "string" },
        adresse: { type: "string" },
        ville: { type: "string" },
        code_postal: { type: "string" },
        motif: { type: "string", description: "Sujet en 3 \xE0 6 mots, d'apr\xE8s ce que le client a dit (jamais un m\xE9tier suppos\xE9)" },
        besoin_detail: { type: "string" },
        resume: { type: "string", description: "2 ou 3 phrases r\xE9dig\xE9es pour l'artisan, \xE0 la troisi\xE8me personne : besoin, urgence, ce qui a \xE9t\xE9 convenu (RDV jour et heure, devis, rappel). Jamais de dialogue ni de transcription, rien d'invent\xE9." },
        type_demande: {
          type: "string",
          enum: ["urgence", "depannage", "devis", "rdv", "suivi", "reclamation", "facture", "commercial", "autre"]
        },
        urgence: { type: "string", enum: ["normal", "urgent"] },
        a_rappeler: { type: "boolean", description: "Identique \xE0 rappel_souhaite : true si le client souhaite \xEAtre rappel\xE9 par l'artisan" },
        rappel_souhaite: { type: "boolean", description: "true si le client souhaite \xEAtre rappel\xE9 par l'artisan / l'ouvrier" },
        rappel_creneau: { type: "string", description: "Moment pr\xE9f\xE9r\xE9 pour le rappel, texte libre (ex. demain matin, cet apr\xE8s-midi). Uniquement si rappel_souhaite est true." },
        devis_demande: { type: "boolean", description: "true en cat\xE9gorie B (forfait / entretien / ramonage / contrat, ou remplacement simple \xE0 l'identique : WC, robinet, mitigeur, chasse d'eau, lavabo, \xE9vier, ballon identique, prise, interrupteur, luminaire). false en cat\xE9gorie A (diagnostic) et hors prestation. Note seulement la demande : l'artisan g\xE9n\xE9rera le brouillon depuis la fiche client." },
        email_client: { type: "string", description: "E-mail du client tel qu'\xE9pel\xE9 (arobase \u2192 @, point \u2192 ., tiret \u2192 -, underscore \u2192 _) : envoi du devis (B) ou confirmation du rendez-vous (A)." },
        rdv_pris: { type: "boolean" },
        notes: { type: "string" }
      },
      required: ["resume"]
    }
  }
];
var TURN_DETECTION = {
  type: "server_vad",
  // xAI documente server_vad + idle_timeout_ms (pas semantic_vad / eagerness).
  // silence_duration plus court = elle répond plus vite ; 330 ms reste assez long pour ne pas couper le client.
  threshold: 0.72,
  silence_duration_ms: 330,
  prefix_padding_ms: 200,
  idle_timeout_ms: 8e3
};
function buildSessionConfig(p, sampleRate, slotsNote) {
  const keyterms = [...KEYTERMS];
  if (p.company && !keyterms.includes(p.company)) keyterms.push(p.company.slice(0, 50));
  const cfg = p.reception || normalizeConfig(null);
  const replace = replaceMap(cfg);
  return {
    voice: cfg.voice || VOICE_ID,
    instructions: buildInstructions(p) + (slotsNote || ""),
    ...replace ? { replace } : {},
    reasoning: { effort: "none" },
    turn_detection: TURN_DETECTION,
    // RDV désactivé par l'artisan : seul save_call reste disponible.
    tools: p.ui?.peutPrendreRdv === false ? VOICE_TOOLS.filter((t) => t.name === "save_call") : VOICE_TOOLS,
    audio: {
      input: {
        format: { type: "audio/pcm", rate: sampleRate },
        transcription: { language_hint: "fr", model: "grok-transcribe", keyterms }
      },
      output: {
        format: { type: "audio/pcm", rate: 24e3 },
        speed: cfg.speed || 1
      }
    }
  };
}

// ../src/lib/voice/callDebrief.ts
var norm = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
var EMAIL = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
var SLOT = /\b(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|demain)?\s*(?:\d{1,2}\s*(?:\/|janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre)\s*\d{0,4})?\s*(?:à\s*)?(\d{1,2})\s*(?:h|heures?)\s*(\d{0,2})?/i;
function pickEmail(lines) {
  for (const l of [...lines].reverse()) {
    const m = l.text.match(EMAIL);
    if (m) return m[0].toLowerCase();
  }
  return "";
}
function pickPhone(lines, fallbackFrom = "") {
  for (const l of [...lines].reverse()) {
    const digits = l.text.replace(/[^\d+]/g, "");
    if (digits.length >= 10) {
      let d = digits.replace(/^00/, "+");
      if (/^0[1-9]\d{8}$/.test(d)) d = `+33${d.slice(1)}`;
      if (/^\+33\d{9}$/.test(d) || /^0[1-9]\d{8}$/.test(d)) return d.startsWith("+") ? d : `+33${d.slice(1)}`;
    }
  }
  const fb = fallbackFrom.replace(/[^\d+]/g, "");
  if (fb.length >= 11 && fb.startsWith("+")) return fb;
  return "";
}
var UNKNOWN_CLIENT = "Client inconnu";
var isUnknownClient = (v) => /^(client inconnu|inconnue?|appelant|appel téléphonique|appel test)?$/i.test(String(v ?? "").trim());
var NOT_A_NAME = new RegExp("^(?:client|cliente|inconnue?|anonyme|appelant|appelante|n\\/?a|non (?:communiqu|renseign|pr[\xE9e]cis|donn|fourni|identifi)\\p{L}*|pas (?:de nom|donn[\xE9e]|communiqu[\xE9e])|aucun|nom|pr[\xE9e]nom|monsieur|madame|m\\.|mme)$", "iu");
function cleanClientName(raw) {
  const s = String(raw ?? "").replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").replace(/^[\s,;:.\-–—]+|[\s,;:\-–—]+$/g, "").trim();
  if (!s || s.length > 60) return "";
  if (NOT_A_NAME.test(s) || isUnknownClient(s)) return "";
  if (!new RegExp("\\p{L}{2}", "u").test(s)) return "";
  if (/[?!…«»"()@]|\d{3}/.test(s)) return "";
  const words = norm(s).split(" ");
  if (words.length > 5) return "";
  if (/^(c'est|c’est|cest|ce|je|j'|j’|il|elle|on|quel|quelle|quoi|oui|non|euh|heu|bonjour|bonsoir|allo|merci|pour|alors|ben|bah|voila)$/.test(words[0]) || words.some((w) => /^(est|suis|sais|pas|c'est|c’est|m'appelle|m’appelle)$/.test(w) && words.length > 2)) return "";
  return s;
}
function cleanAddress(raw) {
  let s = String(raw ?? "").replace(/\s+/g, " ").trim();
  const spelled = s.search(new RegExp("(?:(?<![\\p{L}\\d'\u2019])\\p{L}[\\s,.\\-]+){3,}", "u"));
  if (spelled > 0) {
    const head = s.slice(0, spelled), dot = head.lastIndexOf(".");
    s = dot > 5 ? head.slice(0, dot) : head;
  }
  return s.replace(/[\s,;:.\-–—]+$/g, "").slice(0, 200);
}
var rdvParts = (iso) => {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", weekday: "long", day: "2-digit", month: "2-digit", hour: "numeric", minute: "2-digit", hourCycle: "h23" }).formatToParts(d);
  const g = (t) => parts.find((x) => x.type === t)?.value || "";
  return { weekday: g("weekday"), day: g("day"), month: g("month"), hour: String(Number(g("hour"))), minute: g("minute") };
};
function rdvShort(iso) {
  const p = rdvParts(iso);
  return p ? `${p.weekday} ${p.day}/${p.month} \xE0 ${p.hour}h${p.minute === "00" ? "" : p.minute}` : "";
}
function rdvSpoken(iso) {
  const p = rdvParts(iso);
  return p ? `${p.weekday} \xE0 ${p.hour} h${p.minute === "00" ? "" : ` ${p.minute}`}` : "";
}
function closingLine(rdvIso) {
  const when = rdvSpoken(rdvIso);
  return `C'est not\xE9, rendez-vous confirm\xE9${when ? ` ${when}` : ""}. Merci, au revoir.`;
}
function rdvNote(rdvIso) {
  const when = rdvShort(rdvIso);
  return `Rendez-vous confirm\xE9${when ? ` ${when}` : ""}.`;
}
function sameUtterance(a, b) {
  const x = norm(a).replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim(), y = norm(b).replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim();
  if (!x || !y) return false;
  let i = 0;
  const short = Math.min(x.length, y.length);
  while (i < short && x[i] === y[i]) i++;
  return i === short || i >= Math.max(3, Math.ceil(short * 0.6));
}
function pickMotif(lines) {
  const user = lines.filter((l) => l.role === "user").map((l) => l.text).join(" ");
  const m = user.match(/(?:fuite|chaudière|ballon|dépannage|devis|robinet|évier|salle de bain|chauffage|électricité|plomberie|rénovation)[^.!?]{0,80}/i);
  return m ? m[0].trim() : "";
}
function pickSlot(lines) {
  for (const l of [...lines].reverse()) {
    const m = l.text.match(SLOT);
    if (m) return [m[1], m[2], m[3]].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  }
  return "";
}
function debriefFromTranscript(lines, from, booked) {
  const tel = pickPhone(lines, from);
  const email = pickEmail(lines);
  const motif = pickMotif(lines) || "Demande d'intervention";
  const slot = pickSlot(lines);
  const rdv = booked?.start ? new Date(booked.start).toLocaleString("fr-FR", { timeZone: "Europe/Paris", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) : slot;
  const issue = booked ? `Rendez-vous confirm\xE9${rdv ? ` : ${rdv}` : ""}.` : /pris|indisponible|alternativ/i.test(lines.slice(-4).map((l) => l.text).join(" ")) ? "Cr\xE9neau demand\xE9 : \xE0 confirmer avec le client." : "\xC0 rappeler pour finaliser.";
  const resume = [motif, tel ? `T\xE9l. ${tel}` : "", email ? `E-mail ${email}` : "", !booked && slot ? `Cr\xE9neau : ${slot}` : "", issue].filter(Boolean).join(" \xB7 ").slice(0, 600);
  const type_demande = /devis/i.test(norm(lines.map((l) => l.text).join(" "))) ? "devis" : "autre";
  return {
    nom_client: UNKNOWN_CLIENT,
    telephone_client: tel || from || "",
    email_client: email,
    adresse: "",
    ville: "",
    motif,
    resume,
    besoin_detail: motif,
    type_demande,
    rappel_souhaite: !booked
  };
}

// src/audio.ts
var BIAS = 132;
function ulawToPcm(u) {
  u = ~u & 255;
  const sign = u & 128, exp = u >> 4 & 7, man = u & 15;
  let s = ((man << 3) + BIAS << exp) - BIAS;
  return sign ? -s : s;
}
var CallRecorder = class {
  inb = [];
  out = /* @__PURE__ */ new Map();
  outPos = 0;
  max;
  constructor(maxSeconds = 20 * 60) {
    this.max = maxSeconds * 8e3;
  }
  /** Audio de l'appelant : Twilio envoie 20 ms toutes les 20 ms, silence compris. */
  addInbound(b64) {
    const buf = Buffer.from(b64, "base64");
    for (const u of buf) if (this.inb.length < this.max) this.inb.push(ulawToPcm(u));
  }
  /** Audio de l'IA : arrive plus vite que le temps réel, Twilio le joue à la suite. */
  addOutbound(b64) {
    const buf = Buffer.from(b64, "base64");
    if (this.outPos < this.inb.length) this.outPos = this.inb.length;
    for (const u of buf) {
      if (this.outPos >= this.max) break;
      this.out.set(this.outPos++, ulawToPcm(u));
    }
  }
  /** Coupure (l'appelant parle) : ce qui n'a pas encore été joué est effacé. */
  clearOutbound() {
    for (let i = this.inb.length; i < this.outPos; i++) this.out.delete(i);
    this.outPos = this.inb.length;
  }
  get seconds() {
    return this.inb.length / 8e3;
  }
  /** WAV PCM 16 bits mono 8 kHz (mix des deux pistes). */
  toWav() {
    const n = Math.max(this.inb.length, Math.min(this.outPos, this.max));
    const data = Buffer.alloc(n * 2);
    for (let i = 0; i < n; i++) {
      const v = (this.inb[i] || 0) + (this.out.get(i) || 0);
      data.writeInt16LE(Math.max(-32768, Math.min(32767, v)), i * 2);
    }
    const h = Buffer.alloc(44);
    h.write("RIFF", 0);
    h.writeUInt32LE(36 + data.length, 4);
    h.write("WAVE", 8);
    h.write("fmt ", 12);
    h.writeUInt32LE(16, 16);
    h.writeUInt16LE(1, 20);
    h.writeUInt16LE(1, 22);
    h.writeUInt32LE(8e3, 24);
    h.writeUInt32LE(16e3, 28);
    h.writeUInt16LE(2, 32);
    h.writeUInt16LE(16, 34);
    h.write("data", 36);
    h.writeUInt32LE(data.length, 40);
    return Buffer.concat([h, data]);
  }
};

// src/token.ts
import { createHmac, timingSafeEqual } from "node:crypto";
function signToken(secret, artisanId, callSid, exp) {
  return createHmac("sha256", secret).update(`${artisanId}.${callSid}.${exp}`).digest("hex");
}
function verifyToken(secret, p, now = Date.now()) {
  const exp = Number(p.exp);
  if (!secret || !p.token || !p.artisan_id || !p.call_sid || !Number.isFinite(exp) || exp * 1e3 < now) return false;
  const a = Buffer.from(signToken(secret, p.artisan_id, p.call_sid, exp)), b = Buffer.from(String(p.token));
  return a.length === b.length && timingSafeEqual(a, b);
}

// src/server.ts
var E = process.env;
var PORT = Number(E.PORT || 8080);
var XAI_URL = E.XAI_REALTIME_URL || "wss://api.x.ai/v1/realtime?model=grok-voice-latest";
var APP_URL = (E.APP_URL || "https://akno-app-end.vercel.app").replace(/\/$/, "");
var SB_URL = (E.SUPABASE_URL || "").replace(/\/$/, "");
var SB_KEY = E.SUPABASE_SERVICE_ROLE_KEY || "";
var MAX_CALL_S = Number(E.MAX_CALL_SECONDS || 900);
var PROFILE_WAIT_MS = Number(E.PROFILE_WAIT_MS || 300);
var PROFILE_WAIT_COLD_MS = Number(E.PROFILE_WAIT_COLD_MS || 1500);
var SESSION_ACK_MS = Number(E.SESSION_ACK_MS || 2500);
var PREAUTH_MS = 5e3;
var XAI_FIRST_AUDIO_MS = Number(E.XAI_FIRST_AUDIO_MS || 6e3);
var MAX_PREOPEN = 6;
var preopenPending = 0;
var SAVE_DEFER_MS = Number(E.SAVE_DEFER_MS || 400);
var rdvStatut = "rdv_confirme";
var VOICE_ERR = /(^|[^a-z])voice|voice[_-]?id|custom.?voice|invalid.*session|session.*invalid|unknown voice/i;
var log = (...a) => console.log((/* @__PURE__ */ new Date()).toISOString(), ...a);
async function sb(path, init = {}) {
  if (!SB_URL || !SB_KEY) {
    log("[sb] non configur\xE9, ignor\xE9 :", path);
    return null;
  }
  const r = await fetch(`${SB_URL}${path}`, { ...init, headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json", ...init.headers || {} } });
  if (!r.ok) {
    log("[sb]", r.status, path, (await r.text().catch(() => "")).slice(0, 200));
    return null;
  }
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}
var PROFILE_CACHE_TTL_MS = 10 * 6e4;
var profileCache = /* @__PURE__ */ new Map();
function profileFromCache(artisanId) {
  const hit = profileCache.get(artisanId);
  if (!hit || Date.now() - hit.at > PROFILE_CACHE_TTL_MS) return null;
  return hit.profile;
}
function putProfileCache(artisanId, profile) {
  profileCache.set(artisanId, { profile, at: Date.now() });
}
async function loadProfile(artisanId) {
  const rows = await sb(`/rest/v1/artisans?id=eq.${artisanId}&select=*`);
  if (!Array.isArray(rows) || !rows[0]) throw new Error("fiche artisan illisible");
  const a = rows[0];
  const profile = mergeProfile({
    prenom: a.prenom || "",
    company: companyName(a.nom_entreprise, a.entreprise_nom),
    email: a.entreprise_email || a.email || "",
    phone: a.entreprise_telephone || a.telephone || "",
    address: a.entreprise_adresse || "",
    city: a.entreprise_cp_ville || "",
    tarifs: a.tarifs && typeof a.tarifs === "object" ? a.tarifs : void 0,
    telephoneUrgence: typeof a.telephone_urgence === "string" ? a.telephone_urgence : "",
    accueil: typeof a.message_accueil === "string" ? a.message_accueil.slice(0, 300) : "",
    metier: typeof a.entreprise_metier === "string" ? a.entreprise_metier.slice(0, 80) : "",
    horaires: a.horaires && typeof a.horaires === "object" ? a.horaires : void 0,
    reception: a.reception_config && typeof a.reception_config === "object" ? a.reception_config : void 0
  });
  putProfileCache(artisanId, profile);
  return profile;
}
function phoneNote(p, from) {
  const direct = p.reception?.pickup === "direct" || p.ui?.mode === "a_ma_place";
  const why = direct ? "tu r\xE9ponds \xE0 la place de l'artisan, occup\xE9 sur ses chantiers" : p.ui?.mode === "hors_horaires" ? "appel en dehors des horaires d'ouverture" : "l'artisan n'a pas pu d\xE9crocher, l'appel t'a \xE9t\xE9 renvoy\xE9";
  const known = /\d{6,}/.test(from.replace(/\D/g, ""));
  const tel = known ? `Num\xE9ro de l'appelant : ${from}. Ne le fais pas dicter : demande seulement \xAB Je peux vous rappeler sur le num\xE9ro qui s'affiche ? \xBB. Si oui, utilise ce num\xE9ro pour book_appointment et save_call ; sinon demande le bon num\xE9ro.` : `Num\xE9ro de l'appelant : masqu\xE9. Demande \xAB \xC0 quel num\xE9ro l'artisan peut-il vous rappeler ? \xBB, puis r\xE9p\xE8te-le une seule fois par paires.`;
  return `

CONTEXTE T\xC9L\xC9PHONE : vrai appel sur la ligne de ${p.company} (${why} ; ne le dis pas au client). ${tel} Quand tout est not\xE9 et que le client a dit au revoir, conclus en une phrase courte.`;
}
function twilioSession(p, slotsNote, from) {
  const session = buildSessionConfig(p, 8e3, slotsNote + phoneNote(p, from));
  session.audio.input.format = { type: "audio/pcmu" };
  session.audio.output.format = { type: "audio/pcmu" };
  return session;
}
var APP_TIMEOUT_MS = Number(E.APP_TIMEOUT_MS || 8e3);
async function akno(path, artisanId, body, ms = APP_TIMEOUT_MS) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms), t0 = Date.now();
  try {
    const r = await fetch(`${APP_URL}${path}`, { method: "POST", signal: ctl.signal, headers: { "Content-Type": "application/json", "x-akno-bridge": E.BRIDGE_SECRET || "", "x-akno-artisan": artisanId }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => null);
    if (!j || typeof j !== "object") return { ok: false, error: `HTTP ${r.status}`, _status: r.status, _fail: "http" };
    if (!r.ok && r.status !== 409) log("[app]", path, body.action || body.type || "", r.status, `${Date.now() - t0}ms`);
    return { ...j, _status: r.status, ...r.ok || r.status === 409 ? {} : { _fail: "http" } };
  } catch (e) {
    const timeout = e?.name === "AbortError";
    log("[app]", path, body.action || body.type || "", timeout ? `timeout ${ms}ms` : `r\xE9seau ${e?.message || e}`);
    return { ok: false, error: timeout ? "L'agenda met trop de temps \xE0 r\xE9pondre." : "Agenda injoignable.", _fail: timeout ? "timeout" : "network" };
  } finally {
    clearTimeout(t);
  }
}
function isBusinessRefusal(b) {
  if (b.ok) return false;
  if (b._fail) return false;
  if (b.reason) return b.reason === "taken" || b.reason === "invalid";
  return b._status === 409;
}
var TECH_BOOK = "PROBL\xC8ME TECHNIQUE : la r\xE9servation n'a pas pu \xEAtre confirm\xE9e (agenda injoignable). Ne dis JAMAIS que le cr\xE9neau est pris. Dis : \xAB Je n'arrive pas \xE0 confirmer le rendez-vous pour un souci technique. Je note votre demande pour ce cr\xE9neau et l'artisan vous rappelle pour le confirmer. \xBB Puis termine normalement ; save_call avec rdv_pris false et rappel_souhaite true.";
var TECH_SLOTS = "PROBL\xC8ME TECHNIQUE : l'agenda ne r\xE9pond pas. N'invente aucun cr\xE9neau. Note les disponibilit\xE9s du client ; l'artisan le rappelle pour fixer le rendez-vous (rappel_souhaite true).";
var transcriptText = (lines) => lines.map((l) => `${l.role === "assistant" ? "Akno" : "Client"}: ${l.text.trim()}`).filter((l) => !l.endsWith(":")).join("\n");
function handleCall(tw) {
  let streamSid = "", callSid = "", artisanId = "", from = "";
  let xai = null, ready = false, closed = false, saved = false, callId = null;
  let profile = mergeProfile();
  const lines = [];
  const rec = new CallRecorder();
  const startedAt = Date.now();
  let assistantBuf = "", greeting = true;
  let maxTimer = null;
  let xaiRetried = false, xaiFailed = "", failTimer = null;
  let booked = null;
  let bookFailed = null;
  let bookQueue = Promise.resolve();
  let lastBookKey = "";
  let bookedClient = "", bookedAddr = "", bookedVille = "";
  let savedNotes = "", savedRappel = false, savedCreneau = null, rdvSaved = false, linkedAppt = "";
  let toolsRunning = 0, batchSaved = false, batchBookFailed = false, closingSaid = false;
  const deferredTools = [];
  let saving = null;
  let failedSaveArgs = null;
  let deferTimer = null;
  const userItems = /* @__PURE__ */ new Map();
  let sttLogged = false;
  let firstAudioLogged = false;
  let slotsHintText = "";
  let voiceReverted = false;
  let profileReady = false, sessionSent = false, slotsPending = false, lastSession = "";
  let preopened = false, preopenHeld = false;
  let profileTimer = null, ackTimer = null;
  const askedVoices = [];
  const since = () => `${Date.now() - startedAt}ms`;
  const tag = () => callSid ? callSid.slice(-8) : "?";
  const latency = (name) => log("[latency]", name, since(), "call", tag());
  const toTwilio = (m) => {
    if (tw.readyState === WebSocket.OPEN) tw.send(JSON.stringify(m));
  };
  const toXai = (m) => {
    if (xai?.readyState === WebSocket.OPEN) xai.send(JSON.stringify(m));
  };
  const releasePreopen = () => {
    if (preopenHeld) {
      preopenHeld = false;
      preopenPending--;
    }
  };
  async function writeCall(send, fields) {
    let out = await send(fields);
    if (!(Array.isArray(out) && out[0]?.id) && fields.statut === "rdv_confirme") {
      out = await send({ ...fields, statut: "rdv_pris" });
      if (Array.isArray(out) && out[0]?.id) {
        rdvStatut = "rdv_pris";
        log("[call] statut rdv_confirme refus\xE9 par la base \u2192 rdv_pris", "call", tag());
      }
    }
    const id = Array.isArray(out) && out[0]?.id;
    if (id) callId = Number(id);
    return !!id;
  }
  async function upsertCall(fields) {
    await writeCall((f) => sb(`/rest/v1/calls?on_conflict=twilio_call_sid&select=id`, { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=representation" }, body: JSON.stringify({ artisan_id: artisanId, twilio_call_sid: callSid, source: "ia_telephone", ...f }) }), fields);
    return callId;
  }
  async function patchCall(fields) {
    if (!callId) return !!await upsertCall(fields);
    return writeCall((f) => sb(`/rest/v1/calls?id=eq.${callId}&select=id`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify(f) }), fields);
  }
  async function linkAppointment() {
    const appt = booked?.appointmentId;
    if (!appt || !callId || linkedAppt === appt) return;
    const out = await sb(`/rest/v1/appointments?id=eq.${appt}&select=id`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ call_id: callId }) });
    if (Array.isArray(out) && out.length) linkedAppt = appt;
    else log("[call] rendez-vous non reli\xE9 \xE0 la fiche d'appel", "call", tag());
  }
  const joinNotes = (...parts) => parts.map((x) => x.trim()).filter(Boolean).join(" \u2014 ") || null;
  const rdvFields = () => ({
    statut: rdvStatut,
    rdv_date: booked.start,
    rappel_souhaite: savedRappel,
    rappel_creneau: savedRappel ? savedCreneau : null,
    notes: joinNotes(savedNotes, rdvNote(booked.start))
  });
  async function reconcileRdv() {
    if (!saved || !booked) return;
    if (!rdvSaved && await patchCall(rdvFields())) rdvSaved = true;
    await linkAppointment();
  }
  async function saveCall(args) {
    await bookQueue;
    const urgent = args.urgence === "urgent" || args.type_demande === "urgence";
    const rappelAsked = args.rappel_souhaite === true || args.rappel_souhaite == null && args.a_rappeler === true;
    const wantDevis = args.devis_demande === true || args.type_demande === "devis";
    let type = String(args.type_demande || "").trim() || "autre";
    if (wantDevis && type === "autre") type = "devis";
    let resume = String(args.resume || "").trim();
    if (/(^|\n)\s*(client|akno|assistant|assistante)\s*:/i.test(resume) || resume.length > 900) resume = debriefFromTranscript(lines, from, booked).resume;
    if (!resume) resume = "Appel t\xE9l\xE9phonique re\xE7u par la r\xE9ceptionniste.";
    const unconfirmed = !booked && (args.rdv_pris === true || !!bookFailed);
    const rappel = rappelAsked || unconfirmed;
    const noteRdv = unconfirmed ? `RDV demand\xE9 mais NON confirm\xE9${bookFailed ? ` (${bookFailed})` : ""} \u2014 rappeler le client pour le fixer.` : "";
    savedNotes = String(args.notes || "").trim();
    savedRappel = rappelAsked;
    savedCreneau = String(args.rappel_creneau || "").trim() || null;
    const row = {
      nom_client: cleanClientName(args.nom_client) || bookedClient || UNKNOWN_CLIENT,
      telephone_client: String(args.telephone_client || "").trim() || from || null,
      motif: String(args.motif || "").trim() || args.type_demande || "Appel",
      besoin_detail: String(args.besoin_detail || "").trim() || null,
      resume,
      code_postal: String(args.code_postal || "").trim() || null,
      ville: String(args.ville || "").trim() || bookedVille || null,
      adresse: cleanAddress(args.adresse) || bookedAddr || null,
      type_demande: type,
      urgence: urgent ? "urgent" : "normal",
      email_client: String(args.email_client || "").trim() || null,
      // Rendez-vous créé → « rdv_confirme », même si l'IA a aussi coché le rappel (il reste dans rappel_souhaite).
      statut: booked ? rdvStatut : rappel ? "a_rappeler" : "renseigne",
      rdv_date: booked?.start || null,
      notes: booked ? joinNotes(savedNotes, rdvNote(booked.start)) : joinNotes(savedNotes, noteRdv),
      rappel_souhaite: booked ? rappelAsked : rappel,
      rappel_creneau: (booked ? rappelAsked : rappel) ? savedCreneau : null,
      transcript: transcriptText(lines) || null,
      duration: Math.round((Date.now() - startedAt) / 1e3)
    };
    let id = await upsertCall(row);
    if (!id) {
      log("[call] fiche d'appel non enregistr\xE9e, nouvelle tentative", "call", tag());
      id = await upsertCall(row);
    }
    if (!id) {
      failedSaveArgs = args;
      log("[call] fiche d'appel non enregistr\xE9e apr\xE8s 2 tentatives", "call", tag());
      return { ok: false, error: "Enregistrement impossible pour le moment." };
    }
    saved = true;
    rdvSaved = !!booked && !!id;
    await linkAppointment();
    void akno("/api/notify", artisanId, { type: "call", client: row.nom_client, telephone: row.telephone_client, motif: row.motif, resume, besoin_detail: row.besoin_detail, call_id: id, rdv_start: booked?.start || null, rappel_souhaite: row.rappel_souhaite, rappel_creneau: row.rappel_creneau, urgent });
    return { ok: true, call_id: id, message: wantDevis ? "Appel enregistr\xE9. Demande de devis not\xE9e \u2014 \xE0 g\xE9n\xE9rer depuis la fiche client." : "Appel enregistr\xE9 dans R\xE9ception." };
  }
  const bookSlotKey = (a) => `${String(a.date || "").trim()}|${String(a.heure || "").trim().toLowerCase().replace("h", ":")}`;
  async function book(args) {
    const run = async () => {
      const key = bookSlotKey(args);
      if (booked && lastBookKey === key) {
        return { ok: true, appointment_id: booked.appointmentId, confirmation: `Rendez-vous confirm\xE9 pour ${[args.prenom, args.nom].filter(Boolean).join(" ") || args.client || "le client"}.` };
      }
      const client = [args.prenom, args.nom].map((x) => String(x || "").trim()).filter(Boolean).join(" ") || String(args.client || "").trim() || "Client";
      const t0 = Date.now();
      let b = await akno("/api/booking", artisanId, { action: "book", ...args, client });
      const slot = [args.date, args.heure].filter(Boolean).join(" \xE0 ");
      if (!b.ok && (b._fail === "timeout" || b._fail === "network")) {
        b = await akno("/api/booking", artisanId, { action: "book", ...args, client }, Math.max(APP_TIMEOUT_MS, 12e3));
      }
      log("[book]", b.ok ? "ok" : `refus ${b.reason || b._fail || b._status}`, `${Date.now() - t0}ms`);
      if (!b.ok) {
        if (isBusinessRefusal(b)) return { ok: false, reason: b.reason || "taken", error: b.error || "Cr\xE9neau indisponible.", alternatives: b.alternatives || [] };
        bookFailed = slot || "cr\xE9neau demand\xE9";
        return { ok: false, reason: "technical", error: "Souci technique : r\xE9servation non confirm\xE9e.", instruction: TECH_BOOK, alternatives: [] };
      }
      const minutes = Math.max(30, Number(args.duree_minutes) || 60);
      const start2 = b.start || (/* @__PURE__ */ new Date()).toISOString();
      const row = {
        artisan_id: artisanId,
        title: String(args.objet || "").trim() || "Rendez-vous",
        client,
        telephone_client: String(args.telephone || "").trim() || from || null,
        email_client: String(args.email || "").trim() || null,
        start: start2,
        end: b.end || new Date(new Date(start2).getTime() + minutes * 6e4).toISOString(),
        adresse: String(args.adresse || "").trim() || null,
        ville: String(args.ville || "").trim() || null,
        notes: [String(args.notes || "").trim(), b.cal_uid ? `cal:${b.cal_uid}` : ""].filter(Boolean).join(" ") || null
      };
      const exists = !!b.appointment_id;
      const ins = exists ? null : await sb(`/rest/v1/appointments?select=id`, { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify(row) });
      const appointmentId = b.appointment_id || (Array.isArray(ins) ? ins[0]?.id : null);
      if (!appointmentId && !b.cal_uid) {
        bookFailed = slot || "cr\xE9neau demand\xE9";
        return { ok: false, reason: "technical", error: "Souci technique : r\xE9servation non enregistr\xE9e.", instruction: TECH_BOOK, alternatives: [] };
      }
      booked = { start: start2, appointmentId: appointmentId || null };
      lastBookKey = key;
      bookFailed = null;
      bookedClient = cleanClientName(client);
      bookedAddr = cleanAddress(args.adresse);
      bookedVille = String(args.ville || "").trim();
      if (saved) {
        await reconcileRdv();
        void akno("/api/notify", artisanId, { type: "appointment", client, when: [args.date, args.heure].filter(Boolean).join(" \xE0 ") || b.label || "Nouveau rendez-vous", appointment_id: appointmentId });
      }
      return { ok: true, appointment_id: appointmentId, confirmation: b.confirmation || `Rendez-vous confirm\xE9 pour ${client}.` };
    };
    const p = bookQueue.then(run, run);
    bookQueue = p.catch(() => void 0);
    return p;
  }
  async function runTool(ev) {
    let result = { ok: false, error: "Outil inconnu." };
    try {
      const args = ev.arguments ? JSON.parse(ev.arguments) : {};
      const noRdv = profile.ui?.peutPrendreRdv === false && (ev.name === "get_available_slots" || ev.name === "book_appointment");
      if (noRdv) result = { ok: false, reason: "disabled", instruction: "L'artisan ne prend pas de rendez-vous par t\xE9l\xE9phone : ne propose aucun cr\xE9neau, note les disponibilit\xE9s du client, l'artisan le rappelle (save_call rappel_souhaite true)." };
      else if (ev.name === "get_available_slots") {
        const b = await akno("/api/booking", artisanId, { action: "slots", ...args });
        result = b.ok ? { ok: true, slots: b.slots || [], timezone: b.timezone } : { ok: false, reason: "technical", slots: [], error: b.error || "Agenda injoignable.", instruction: TECH_SLOTS };
      } else if (ev.name === "book_appointment") result = await book(args);
      else if (ev.name === "save_call") {
        const p = saveCall(args);
        saving = p.catch(() => null);
        result = await p;
      }
    } catch (e) {
      log("[tool]", ev.name, e);
      result = { ok: false, error: "Erreur pendant l'op\xE9ration." };
    }
    if (ev.name === "book_appointment" && !result.ok) batchBookFailed = true;
    if (ev.name === "save_call" && result.ok) batchSaved = true;
    toXai({ type: "conversation.item.create", item: { type: "function_call_output", call_id: ev.call_id, output: JSON.stringify(result) } });
    toolsRunning--;
    if (toolsRunning > 0) return;
    const closing = batchSaved && !batchBookFailed && !!booked && !closingSaid;
    batchSaved = false;
    batchBookFailed = false;
    if (closing) {
      closingSaid = true;
      toXai({ type: "conversation.item.create", item: { type: "force_message", role: "assistant", interruptible: false, content: [{ type: "output_text", text: closingLine(booked.start) }] } });
      return;
    }
    toXai({ type: "response.create" });
  }
  const flushDeferredTools = () => {
    if (deferTimer) {
      clearTimeout(deferTimer);
      deferTimer = null;
    }
    for (const ev of deferredTools.splice(0)) void runTool(ev);
  };
  function handleTool(ev) {
    toolsRunning++;
    if (ev.name !== "save_call") {
      void runTool(ev);
      return;
    }
    deferredTools.push(ev);
    if (deferTimer) clearTimeout(deferTimer);
    deferTimer = setTimeout(flushDeferredTools, SAVE_DEFER_MS);
  }
  const userLine = (itemId, text) => {
    const known = itemId ? userItems.get(itemId) : void 0;
    if (known) {
      known.text = text;
      return;
    }
    const last = lines[lines.length - 1];
    if (last?.role === "user" && sameUtterance(last.text, text)) {
      last.text = text;
      if (itemId) userItems.set(itemId, last);
      return;
    }
    const line2 = { role: "user", text };
    lines.push(line2);
    if (itemId) userItems.set(itemId, line2);
  };
  const withBuiltinVoice = (p) => ({ ...p, reception: { ...normalizeConfig(p.reception), voice: DEFAULT_VOICE } });
  const applyProfile = (p) => {
    profile = voiceReverted ? withBuiltinVoice(p) : p;
  };
  const sendSession = (why) => {
    if (closed || !xai || xai.readyState !== WebSocket.OPEN) return false;
    const session = twilioSession(profile, slotsHintText, from);
    const body = JSON.stringify(session);
    if (body === lastSession) return true;
    lastSession = body;
    const voice = String(session.voice || "");
    askedVoices.push(voice);
    toXai({ type: "session.update", session });
    log("[session.update]", why, "voice", voice, "artisan", artisanId.slice(0, 8), since(), "call", tag());
    return true;
  };
  const fallbackBuiltinVoice = (why) => {
    if (voiceReverted) return false;
    const cur = normalizeConfig(profile.reception).voice;
    if (cur === DEFAULT_VOICE) return false;
    voiceReverted = true;
    log("[voice] repli voix int\xE9gr\xE9e", cur, "\u2192", DEFAULT_VOICE, `(${why})`, "artisan", artisanId.slice(0, 8), since(), "call", tag());
    profile = withBuiltinVoice(profile);
    return true;
  };
  const startSession = () => {
    if (sessionSent || !profileReady || !artisanId) return;
    if (!sendSession("initial")) return;
    sessionSent = true;
    ackTimer = setTimeout(() => {
      if (ready || closed) return;
      log("[xai] pas de session.updated apr\xE8s", `${SESSION_ACK_MS}ms`, "call", tag());
      askedVoices.length = 0;
      if (fallbackBuiltinVoice("xAI ne r\xE9pond pas")) sendSession("repli");
    }, SESSION_ACK_MS);
  };
  const patchSession = (why, urgent = false) => {
    if (!sessionSent) return;
    if (!ready && !urgent) {
      slotsPending = true;
      return;
    }
    sendSession(why);
  };
  function onXai(raw) {
    let ev;
    try {
      ev = JSON.parse(raw.toString());
    } catch {
      return;
    }
    const type = String(ev.type || "");
    if (type === "session.updated") {
      const asked = askedVoices.shift() || "";
      const applied = String(ev.session?.voice || "").toLowerCase();
      log("[session.updated] voice", applied || "?", "demand\xE9e", asked || "?", since(), "call", tag());
      if (asked && applied && applied !== asked.toLowerCase()) {
        log("[voice] xAI a ignor\xE9 la voix demand\xE9e", asked, "\u2192 appliqu\xE9e", applied, "(voix absente de l'\xE9quipe de cette cl\xE9 API ?)", "call", tag());
        if (fallbackBuiltinVoice("voix ignor\xE9e par xAI") && applied !== DEFAULT_VOICE) sendSession("repli");
      }
      if (ready) return;
      ready = true;
      if (ackTimer) clearTimeout(ackTimer);
      latency("session.updated");
      toXai({ type: "conversation.item.create", item: { type: "force_message", role: "assistant", interruptible: false, content: [{ type: "output_text", text: welcomeLine(profile) }] } });
      if (slotsPending) {
        slotsPending = false;
        sendSession("cr\xE9neaux");
      }
      return;
    }
    if (type === "response.output_audio.delta" || type === "response.audio.delta") {
      const d = String(ev.delta || ev.audio || "");
      if (d && streamSid) {
        if (!firstAudioLogged) {
          firstAudioLogged = true;
          latency("first audio delta");
        }
        rec.addOutbound(d);
        toTwilio({ event: "media", streamSid, media: { payload: d } });
      }
      return;
    }
    if (type === "input_audio_buffer.speech_started" && !greeting) {
      if (streamSid) toTwilio({ event: "clear", streamSid });
      rec.clearOutbound();
      return;
    }
    if (type === "conversation.item.input_audio_transcription.completed") {
      const t = String(ev.transcript || "").trim();
      if (!sttLogged) {
        sttLogged = true;
        log("[stt] transcription appelant : item_id", ev.item_id ? "pr\xE9sent" : "absent", "call", tag());
      }
      if (t) userLine(String(ev.item_id || ""), t);
      return;
    }
    if (type === "response.output_audio_transcript.delta") {
      assistantBuf += String(ev.delta || "");
      return;
    }
    if (type === "response.output_audio_transcript.done") {
      const t = String(ev.transcript || assistantBuf).trim();
      assistantBuf = "";
      if (t) lines.push({ role: "assistant", text: t });
      return;
    }
    if (type === "response.done" || type === "response.output_audio.done") {
      greeting = false;
      if (type === "response.done" && deferredTools.length) flushDeferredTools();
      return;
    }
    if (type === "response.function_call_arguments.done") {
      handleTool(ev);
      return;
    }
    if (type === "error") {
      const snippet = JSON.stringify(ev.error || ev).slice(0, 300);
      log("[xai] error", snippet, since(), "call", tag());
      if ((!ready || VOICE_ERR.test(snippet)) && !voiceReverted && normalizeConfig(profile.reception).voice !== DEFAULT_VOICE) {
        askedVoices.length = 0;
        if (fallbackBuiltinVoice("erreur xAI")) sendSession("repli");
      }
    }
  }
  function failXai(why) {
    if (closed || xaiFailed) return;
    xaiFailed = why;
    log("[xai] repli :", why, "\u2192 fin du flux, message de secours Twilio", since(), "call", tag());
    const ws = xai;
    xai = null;
    try {
      ws?.close();
    } catch {
    }
    tw.close();
  }
  const resetSession = () => {
    sessionSent = false;
    lastSession = "";
    askedVoices.length = 0;
    if (ackTimer) {
      clearTimeout(ackTimer);
      ackTimer = null;
    }
  };
  function openXai() {
    if (xai || closed) return;
    const ws = new WebSocket(XAI_URL, { headers: { Authorization: `Bearer ${E.XAI_API_KEY || ""}` } });
    xai = ws;
    ws.on("open", () => {
      if (xai !== ws) return;
      latency("xai open");
      startSession();
    });
    ws.on("message", (raw) => {
      if (xai === ws) onXai(raw);
    });
    ws.on("close", (c) => {
      log("[xai] close", c, "call", tag());
      if (xai !== ws) return;
      xai = null;
      if (closed) return;
      if (!artisanId) return;
      if (!ready && !xaiRetried) {
        xaiRetried = true;
        resetSession();
        log("[xai] nouvelle tentative de connexion", since(), "call", tag());
        openXai();
        return;
      }
      failXai(ready ? "xAI coup\xE9 pendant l'appel" : "xAI injoignable");
    });
    ws.on("error", (e) => log("[xai] ws error", e.message, "call", tag()));
  }
  async function start(params) {
    if (!verifyToken(E.BRIDGE_SECRET || "", params)) {
      log("[call] jeton invalide, raccroche");
      tw.close();
      return;
    }
    artisanId = params.artisan_id;
    from = params.from || "";
    clearTimeout(preAuthTimer);
    releasePreopen();
    latency("twilio start");
    log("[call] start", callSid, "artisan", artisanId.slice(0, 8), preopened ? "(xAI pr\xE9-ouvert)" : "");
    const cached = profileFromCache(artisanId);
    if (cached) profile = cached;
    slotsHintText = "";
    const profileDone = () => {
      if (profileReady) return;
      profileReady = true;
      if (profileTimer) clearTimeout(profileTimer);
      startSession();
    };
    profileTimer = setTimeout(() => {
      if (profileReady || closed) return;
      log("[call] fiche lente : accueil avec", cached ? "la fiche en cache" : "le profil par d\xE9faut", since(), "call", tag());
      profileDone();
    }, cached ? PROFILE_WAIT_MS : PROFILE_WAIT_COLD_MS);
    void loadProfile(artisanId).then((p) => {
      applyProfile(p);
      latency("profile");
      if (profileReady) patchSession("fiche", true);
      else profileDone();
    }).catch((e) => {
      log("[call] profile", e?.message || e, "call", tag());
      profileDone();
    });
    void akno("/api/booking", artisanId, { action: "slots" }).then((b) => {
      const slots = Array.isArray(b.slots) ? b.slots : [];
      slotsHintText = profile.ui?.peutPrendreRdv === false ? "" : formatSlotsHint(slots);
      patchSession("cr\xE9neaux");
    }).catch(() => {
    });
    if (closed) return;
    openXai();
    failTimer = setTimeout(() => {
      if (!firstAudioLogged) failXai(`aucun son de xAI apr\xE8s ${XAI_FIRST_AUDIO_MS} ms`);
    }, XAI_FIRST_AUDIO_MS);
    maxTimer = setTimeout(() => {
      log("[call] dur\xE9e max atteinte");
      tw.close();
    }, MAX_CALL_S * 1e3);
  }
  if (preopenPending < MAX_PREOPEN) {
    preopenPending++;
    preopenHeld = true;
    preopened = true;
    openXai();
  }
  const preAuthTimer = setTimeout(() => {
    if (artisanId || closed) return;
    log("[call] aucun start Twilio valide, fermeture");
    tw.close();
  }, PREAUTH_MS);
  async function finish() {
    if (closed) return;
    closed = true;
    clearTimeout(preAuthTimer);
    releasePreopen();
    if (maxTimer) clearTimeout(maxTimer);
    if (failTimer) clearTimeout(failTimer);
    if (profileTimer) clearTimeout(profileTimer);
    if (ackTimer) clearTimeout(ackTimer);
    try {
      xai?.close();
    } catch {
    }
    if (!artisanId || !callSid) return;
    const duration = Math.round((Date.now() - startedAt) / 1e3);
    try {
      await new Promise((r) => setTimeout(r, 750));
      if (deferTimer) {
        clearTimeout(deferTimer);
        deferTimer = null;
      }
      const pendingSave = deferredTools.splice(0).filter((ev) => ev.name === "save_call").pop();
      await Promise.race([bookQueue, new Promise((r) => setTimeout(r, 6e3))]);
      if (saving) await Promise.race([saving, new Promise((r) => setTimeout(r, 6e3))]);
      if (!saved && pendingSave) {
        try {
          await saveCall(pendingSave.arguments ? JSON.parse(pendingSave.arguments) : {});
        } catch (e) {
          log("[call] save_call au raccroch\xE9", e);
        }
      }
      if (!saved && !pendingSave && failedSaveArgs) {
        try {
          await saveCall(failedSaveArgs);
        } catch (e) {
          log("[call] nouvelle tentative du bilan de l'IA", e);
        }
      }
      if (!saved && (duration > 4 || xaiFailed)) {
        const inferred = debriefFromTranscript(lines, from, booked);
        const tech = xaiFailed ? { motif: "Appel interrompu (souci technique)", resume: `Souci technique de la r\xE9ceptionniste : l'appel a \xE9t\xE9 interrompu et l'appelant a entendu un message de secours. ${inferred.resume}` } : {};
        await saveCall({ ...inferred, ...tech, nom_client: bookedClient, adresse: bookedAddr, ville: bookedVille, rdv_pris: !!booked, rappel_souhaite: xaiFailed ? true : !booked, urgence: "normal" });
      } else if (saved) {
        const patch = { transcript: transcriptText(lines) || null, duration };
        if (booked && !rdvSaved) Object.assign(patch, rdvFields());
        if (await patchCall(patch) && booked) rdvSaved = true;
        await linkAppointment();
      }
      if (callId && rec.seconds > 1 && SB_URL && SB_KEY) {
        const path = `${artisanId}/${callId}.wav`;
        const r = await fetch(`${SB_URL}/storage/v1/object/recordings/${path}`, { method: "POST", headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "audio/wav", "x-upsert": "true" }, body: new Uint8Array(rec.toWav()) });
        if (r.ok) await sb(`/rest/v1/calls?id=eq.${callId}`, { method: "PATCH", body: JSON.stringify({ recording_url: path }) });
        else log("[rec] upload", r.status);
      }
    } catch (e) {
      log("[call] finish", e);
    }
    log("[call] end", callSid, `${duration}s`, `${lines.length} r\xE9pliques`);
  }
  tw.on("message", (raw) => {
    let m;
    try {
      m = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (m.event === "start") {
      streamSid = m.start?.streamSid || m.streamSid || "";
      callSid = m.start?.callSid || "";
      const params = { ...m.start?.customParameters || {} };
      if (params.call_sid && callSid && params.call_sid !== callSid) {
        tw.close();
        return;
      }
      void start(params).catch((e) => {
        log("[call] start", e);
        tw.close();
      });
    } else if (m.event === "media" && m.media?.payload) {
      rec.addInbound(m.media.payload);
      if (ready) toXai({ type: "input_audio_buffer.append", audio: m.media.payload });
    } else if (m.event === "stop") {
      tw.close();
    }
  });
  tw.on("close", () => {
    void finish();
  });
  tw.on("error", (e) => log("[twilio] ws error", e.message));
}
var server = http.createServer((req, res) => {
  if (req.url === "/health" || req.url === "/") {
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.end("ok");
    return;
  }
  res.writeHead(404);
  res.end();
});
var wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => {
  if (!req.url?.startsWith("/twilio")) {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => handleCall(ws));
});
server.listen(PORT, () => {
  const miss = ["XAI_API_KEY", "BRIDGE_SECRET", "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"].filter((k) => !E[k]);
  log(`[bridge] \xE9coute sur :${PORT}${miss.length ? ` \u2014 variables manquantes : ${miss.join(", ")}` : ""}`);
  if (SB_URL && SB_KEY) void sb("/rest/v1/artisans?select=id&limit=1").catch(() => null);
});
