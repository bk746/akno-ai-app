/* Akno voice-bridge (update56, config par artisan update57)
   Pont temps réel : appel Twilio (Media Streams, μ-law 8 kHz) ⇄ réceptionniste xAI Grok Voice (realtime, « audio/pcmu »).
   Même prompt / mêmes outils que l'appel vocal de l'app (src/lib/voice/script.ts, importé tel quel au build).
   - prise de RDV : POST {APP_URL}/api/booking (auth serveur BRIDGE_SECRET) + ligne « appointments »
   - fiche d'appel : table « calls » (upsert par twilio_call_sid), transcription, enregistrement WAV (bucket « recordings »).
     Nom et adresse = ceux de save_call (jamais devinés dans la transcription) ; RDV créé = statut rdv_confirme + appointments.call_id,
     que le rendez-vous soit créé avant ou après la fiche.
   - notifications push : POST {APP_URL}/api/notify (une par appel, avec le rendez-vous s'il est créé) */
import http from "node:http"
import { WebSocketServer, WebSocket } from "ws"
import { buildSessionConfig, formatSlotsHint, mergeProfile, welcomeLine, companyName, type SlotHint, type VoiceProfile } from "../../src/lib/voice/script"
import { DEFAULT_VOICE, normalizeConfig } from "../../src/lib/voice/receptionist"
import { UNKNOWN_CLIENT, cleanAddress, cleanClientName, closingLine, debriefFromTranscript, rdvNote, sameUtterance } from "../../src/lib/voice/callDebrief"
import { CallRecorder } from "./audio"
import { verifyToken } from "./token"

const E = process.env
const PORT = Number(E.PORT || 8080)
const XAI_URL = E.XAI_REALTIME_URL || "wss://api.x.ai/v1/realtime?model=grok-voice-latest"
const APP_URL = (E.APP_URL || "https://akno-app-end.vercel.app").replace(/\/$/, "")
const SB_URL = (E.SUPABASE_URL || "").replace(/\/$/, "")
const SB_KEY = E.SUPABASE_SERVICE_ROLE_KEY || ""
const MAX_CALL_S = Number(E.MAX_CALL_SECONDS || 900)
// Accueil : on attend la fiche de l'artisan (voix résolue, nom annoncé) avant le 1er session.update.
// Fiche en cache : attente courte, puis on salue avec le cache. Aucune fiche connue : attente plus longue,
// saluer « Akno » avec la voix par défaut serait faux.
const PROFILE_WAIT_MS = Number(E.PROFILE_WAIT_MS || 300)
const PROFILE_WAIT_COLD_MS = Number(E.PROFILE_WAIT_COLD_MS || 1500)
// Sans réponse de xAI au 1er session.update (voix personnalisée refusée…) : repli sur la voix intégrée.
const SESSION_ACK_MS = Number(E.SESSION_ACK_MS || 2500)
// WS xAI pré-ouvert dès la connexion Twilio, avant le « start » (jeton pas encore vérifié) : borné en nombre et en durée.
const PREAUTH_MS = 5000
// Repli si xAI est injoignable, muet ou coupé : sans premier son de la réceptionniste dans ce délai (après le « start » Twilio),
// ou si xAI coupe en cours d'appel, le relais ferme le flux. Twilio joue alors le message de secours écrit après </Connect>
// (api/twilio-voice), et la fiche « à rappeler » est enregistrée + l'artisan notifié (bilan de secours).
const XAI_FIRST_AUDIO_MS = Number(E.XAI_FIRST_AUDIO_MS || 6000)
const MAX_PREOPEN = 6
let preopenPending = 0
// save_call attend la fin de la réponse xAI qui l'a émis : un book_appointment de la même réponse passe ainsi toujours avant.
const SAVE_DEFER_MS = Number(E.SAVE_DEFER_MS || 400)
// Statut d'un appel dont le rendez-vous est créé. Si la base refuse cette valeur (contrainte), repli sur l'ancien « rdv_pris ».
let rdvStatut = "rdv_confirme"
const VOICE_ERR = /(^|[^a-z])voice|voice[_-]?id|custom.?voice|invalid.*session|session.*invalid|unknown voice/i
const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a)

type Line = { role: "user" | "assistant"; text: string }
type Json = Record<string, any>

// ---------- Supabase (REST, clé service_role, uniquement sur le serveur du relais) ----------
async function sb(path: string, init: RequestInit = {}): Promise<any> {
  if (!SB_URL || !SB_KEY) { log("[sb] non configuré, ignoré :", path); return null }
  const r = await fetch(`${SB_URL}${path}`, { ...init, headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json", ...(init.headers || {}) } })
  if (!r.ok) { log("[sb]", r.status, path, (await r.text().catch(() => "")).slice(0, 200)); return null }
  const t = await r.text()
  return t ? JSON.parse(t) : null
}

const PROFILE_CACHE_TTL_MS = 10 * 60_000
const profileCache = new Map<string, { profile: VoiceProfile; at: number }>()

function profileFromCache(artisanId: string) {
  const hit = profileCache.get(artisanId)
  if (!hit || Date.now() - hit.at > PROFILE_CACHE_TTL_MS) return null
  return hit.profile
}

function putProfileCache(artisanId: string, profile: VoiceProfile) {
  profileCache.set(artisanId, { profile, at: Date.now() })
}

async function loadProfile(artisanId: string): Promise<VoiceProfile> {
  const rows = await sb(`/rest/v1/artisans?id=eq.${artisanId}&select=*`)
  // Lecture en échec : on ne met pas un profil par défaut en cache (il servirait 10 min aux appels suivants).
  if (!Array.isArray(rows) || !rows[0]) throw new Error("fiche artisan illisible")
  const a = rows[0]
  const profile = mergeProfile({
    prenom: a.prenom || "",
    company: companyName(a.nom_entreprise, a.entreprise_nom),
    email: a.entreprise_email || a.email || "",
    phone: a.entreprise_telephone || a.telephone || "",
    address: a.entreprise_adresse || "",
    city: a.entreprise_cp_ville || "",
    tarifs: a.tarifs && typeof a.tarifs === "object" ? a.tarifs : undefined,
    telephoneUrgence: typeof a.telephone_urgence === "string" ? a.telephone_urgence : "",
    accueil: typeof a.message_accueil === "string" ? a.message_accueil.slice(0, 300) : "",
    metier: typeof a.entreprise_metier === "string" ? a.entreprise_metier.slice(0, 80) : "",
    horaires: a.horaires && typeof a.horaires === "object" ? a.horaires : undefined,
    reception: a.reception_config && typeof a.reception_config === "object" ? a.reception_config : undefined,
  })
  putProfileCache(artisanId, profile)
  return profile
}

function phoneNote(p: VoiceProfile, from: string) {
  const direct = p.reception?.pickup === "direct" || p.ui?.mode === "a_ma_place"
  const why = direct ? "tu réponds à la place de l'artisan, occupé sur ses chantiers" : p.ui?.mode === "hors_horaires" ? "appel en dehors des horaires d'ouverture" : "l'artisan n'a pas pu décrocher, l'appel t'a été renvoyé"
  const known = /\d{6,}/.test(from.replace(/\D/g, ""))
  const tel = known
    ? `Numéro de l'appelant : ${from}. Ne le fais pas dicter : demande seulement « Je peux vous rappeler sur le numéro qui s'affiche ? ». Si oui, utilise ce numéro pour book_appointment et save_call ; sinon demande le bon numéro.`
    : `Numéro de l'appelant : masqué. Demande « À quel numéro l'artisan peut-il vous rappeler ? », puis répète-le une seule fois par paires.`
  return `\n\nCONTEXTE TÉLÉPHONE : vrai appel sur la ligne de ${p.company} (${why} ; ne le dis pas au client). ${tel} Quand tout est noté et que le client a dit au revoir, conclus en une phrase courte.`
}

function twilioSession(p: VoiceProfile, slotsNote: string, from: string) {
  const session = buildSessionConfig(p, 8000, slotsNote + phoneNote(p, from)) as Json
  session.audio.input.format = { type: "audio/pcmu" }
  session.audio.output.format = { type: "audio/pcmu" }
  return session
}

// ---------- API Akno (Vercel) ----------
// update60 : 8 s par défaut (2,5 s coupait la réservation au démarrage à froid de Vercel + Cal.com) ;
// le résultat garde le statut HTTP (_status) et la nature de l'échec (_fail : timeout / network / http).
const APP_TIMEOUT_MS = Number(E.APP_TIMEOUT_MS || 8000)
async function akno(path: string, artisanId: string, body: Json, ms = APP_TIMEOUT_MS): Promise<Json> {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms), t0 = Date.now()
  try {
    const r = await fetch(`${APP_URL}${path}`, { method: "POST", signal: ctl.signal, headers: { "Content-Type": "application/json", "x-akno-bridge": E.BRIDGE_SECRET || "", "x-akno-artisan": artisanId }, body: JSON.stringify(body) })
    const j = await r.json().catch(() => null) as Json | null
    if (!j || typeof j !== "object") return { ok: false, error: `HTTP ${r.status}`, _status: r.status, _fail: "http" }
    if (!r.ok && r.status !== 409) log("[app]", path, body.action || body.type || "", r.status, `${Date.now() - t0}ms`)
    return { ...j, _status: r.status, ...(r.ok || r.status === 409 ? {} : { _fail: "http" }) }
  } catch (e) {
    const timeout = (e as Error)?.name === "AbortError"
    log("[app]", path, body.action || body.type || "", timeout ? `timeout ${ms}ms` : `réseau ${(e as Error)?.message || e}`)
    return { ok: false, error: timeout ? "L'agenda met trop de temps à répondre." : "Agenda injoignable.", _fail: timeout ? "timeout" : "network" }
  } finally { clearTimeout(t) }
}

/** Réponse métier de /api/booking (créneau pris / demande invalide) — par opposition à une panne. */
function isBusinessRefusal(b: Json) {
  if (b.ok) return false
  if (b._fail) return false
  if (b.reason) return b.reason === "taken" || b.reason === "invalid"
  return b._status === 409
}
const TECH_BOOK = "PROBLÈME TECHNIQUE : la réservation n'a pas pu être confirmée (agenda injoignable). Ne dis JAMAIS que le créneau est pris. Dis : « Je n'arrive pas à confirmer le rendez-vous pour un souci technique. Je note votre demande pour ce créneau et l'artisan vous rappelle pour le confirmer. » Puis termine normalement ; save_call avec rdv_pris false et rappel_souhaite true."
const TECH_SLOTS = "PROBLÈME TECHNIQUE : l'agenda ne répond pas. N'invente aucun créneau. Note les disponibilités du client ; l'artisan le rappelle pour fixer le rendez-vous (rappel_souhaite true)."

const transcriptText = (lines: Line[]) => lines.map(l => `${l.role === "assistant" ? "Akno" : "Client"}: ${l.text.trim()}`).filter(l => !l.endsWith(":")).join("\n")

// ---------- Un appel ----------
function handleCall(tw: WebSocket) {
  let streamSid = "", callSid = "", artisanId = "", from = ""
  let xai: WebSocket | null = null, ready = false, closed = false, saved = false, callId: number | null = null
  let profile: VoiceProfile = mergeProfile()
  const lines: Line[] = []
  const rec = new CallRecorder()
  const startedAt = Date.now()
  let assistantBuf = "", greeting = true
  let maxTimer: NodeJS.Timeout | null = null
  // Repli xAI : une seule reconnexion avant l'accueil ; raison du repli (vide = pas de repli).
  let xaiRetried = false, xaiFailed = "", failTimer: NodeJS.Timeout | null = null
  // update60 : rendez-vous réellement créé pendant l'appel (seule source de vérité pour rdv_pris / rdv_date)
  let booked: { start: string; appointmentId: string | null } | null = null
  let bookFailed: string | null = null
  let bookQueue: Promise<unknown> = Promise.resolve()
  let lastBookKey = ""
  // Coordonnées structurées données à book_appointment (prénom + nom, adresse) : secours si save_call ne les redonne pas.
  let bookedClient = "", bookedAddr = "", bookedVille = ""
  // Bilan déjà enregistré : ce qu'il faut pour le recaler si le rendez-vous est créé après (ordre save_call / book_appointment).
  let savedNotes = "", savedRappel = false, savedCreneau: string | null = null, rdvSaved = false, linkedAppt = ""
  // Outils d'une même réponse xAI : une seule prise de parole quand tous ont répondu.
  let toolsRunning = 0, batchSaved = false, batchBookFailed = false, closingSaid = false
  const deferredTools: Json[] = []
  /** save_call en cours d'écriture (il peut attendre la fin d'une réservation) : la fin d'appel l'attend. */
  let saving: Promise<unknown> | null = null
  /** Bilan de l'IA dont l'écriture a échoué deux fois : la fin d'appel le réessaie avant le bilan de secours. */
  let failedSaveArgs: Json | null = null
  let deferTimer: NodeJS.Timeout | null = null
  /** Transcriptions de l'appelant par item xAI : une transcription partielle est remplacée par la suivante. */
  const userItems = new Map<string, Line>()
  let sttLogged = false
  let firstAudioLogged = false
  let slotsHintText = ""
  let voiceReverted = false
  // Session xAI : le 1er session.update part quand le WS xAI est ouvert ET que la fiche (voix résolue) est là.
  let profileReady = false, sessionSent = false, slotsPending = false, lastSession = ""
  let preopened = false, preopenHeld = false
  let profileTimer: NodeJS.Timeout | null = null, ackTimer: NodeJS.Timeout | null = null
  /** Voix demandées dans les session.update pas encore acquittés (xAI répond dans l'ordre). */
  const askedVoices: string[] = []

  // Mesures [latency] : origine = connexion du flux Twilio (upgrade WS), avant même l'événement « start ».
  const since = () => `${Date.now() - startedAt}ms`
  const tag = () => (callSid ? callSid.slice(-8) : "?")
  const latency = (name: string) => log("[latency]", name, since(), "call", tag())

  const toTwilio = (m: Json) => { if (tw.readyState === WebSocket.OPEN) tw.send(JSON.stringify(m)) }
  const toXai = (m: Json) => { if (xai?.readyState === WebSocket.OPEN) xai.send(JSON.stringify(m)) }
  const releasePreopen = () => { if (preopenHeld) { preopenHeld = false; preopenPending-- } }

  /** Écrit la fiche d'appel. Si la base refuse le statut « rdv_confirme » (contrainte), on réécrit avec « rdv_pris ». */
  async function writeCall(send: (fields: Json) => Promise<any>, fields: Json) {
    let out = await send(fields)
    if (!(Array.isArray(out) && out[0]?.id) && fields.statut === "rdv_confirme") {
      out = await send({ ...fields, statut: "rdv_pris" })
      if (Array.isArray(out) && out[0]?.id) { rdvStatut = "rdv_pris"; log("[call] statut rdv_confirme refusé par la base → rdv_pris", "call", tag()) }
    }
    const id = Array.isArray(out) && out[0]?.id
    if (id) callId = Number(id)
    return !!id
  }

  async function upsertCall(fields: Json) {
    await writeCall(f => sb(`/rest/v1/calls?on_conflict=twilio_call_sid&select=id`, { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=representation" }, body: JSON.stringify({ artisan_id: artisanId, twilio_call_sid: callSid, source: "ia_telephone", ...f }) }), fields)
    return callId
  }

  /** Complète une fiche déjà enregistrée (par son id), sans toucher aux autres colonnes. */
  async function patchCall(fields: Json) {
    if (!callId) return !!(await upsertCall(fields))
    return writeCall(f => sb(`/rest/v1/calls?id=eq.${callId}&select=id`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify(f) }), fields)
  }

  /** Relie le rendez-vous créé à la fiche d'appel (Agenda ⇄ Réception), quel que soit l'ordre d'écriture. */
  async function linkAppointment() {
    const appt = booked?.appointmentId
    if (!appt || !callId || linkedAppt === appt) return
    const out = await sb(`/rest/v1/appointments?id=eq.${appt}&select=id`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ call_id: callId }) })
    if (Array.isArray(out) && out.length) linkedAppt = appt
    else log("[call] rendez-vous non relié à la fiche d'appel", "call", tag())
  }

  const joinNotes = (...parts: string[]) => parts.map(x => x.trim()).filter(Boolean).join(" — ") || null
  /** Colonnes « rendez-vous » de la fiche quand le RDV est créé : statut, date, note (plus de « NON confirmé »). */
  const rdvFields = (): Json => ({
    statut: rdvStatut, rdv_date: booked!.start,
    rappel_souhaite: savedRappel, rappel_creneau: savedRappel ? savedCreneau : null,
    notes: joinNotes(savedNotes, rdvNote(booked!.start)),
  })

  /** Rendez-vous créé alors que la fiche d'appel existe déjà sans lui : statut, date, note et lien corrigés. */
  async function reconcileRdv() {
    if (!saved || !booked) return
    if (!rdvSaved && await patchCall(rdvFields())) rdvSaved = true
    await linkAppointment()
  }

  async function saveCall(args: Json) {
    // Un rendez-vous en cours de création (book_appointment de la même réponse) : on attend son issue avant de décider du statut.
    await bookQueue
    const urgent = args.urgence === "urgent" || args.type_demande === "urgence"
    const rappelAsked = args.rappel_souhaite === true || (args.rappel_souhaite == null && args.a_rappeler === true)
    const wantDevis = args.devis_demande === true || args.type_demande === "devis"
    let type = String(args.type_demande || "").trim() || "autre"
    if (wantDevis && type === "autre") type = "devis"
    // Résumé = synthèse pour l'artisan, jamais la transcription brute (sinon bilan de secours).
    let resume = String(args.resume || "").trim()
    if (/(^|\n)\s*(client|akno|assistant|assistante)\s*:/i.test(resume) || resume.length > 900) resume = debriefFromTranscript(lines, from, booked).resume
    if (!resume) resume = "Appel téléphonique reçu par la réceptionniste."
    // update60 : rendez-vous confirmé seulement si book_appointment l'a vraiment créé ;
    // sinon (souci technique ou RDV annoncé sans réservation) la fiche passe « à rappeler ».
    const unconfirmed = !booked && (args.rdv_pris === true || !!bookFailed)
    const rappel = rappelAsked || unconfirmed
    const noteRdv = unconfirmed ? `RDV demandé mais NON confirmé${bookFailed ? ` (${bookFailed})` : ""} — rappeler le client pour le fixer.` : ""
    savedNotes = String(args.notes || "").trim()
    savedRappel = rappelAsked
    savedCreneau = String(args.rappel_creneau || "").trim() || null
    // Nom : uniquement celui donné par l'IA (save_call, sinon prénom + nom de book_appointment). Jamais la transcription.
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
      duration: Math.round((Date.now() - startedAt) / 1000),
    }
    let id = await upsertCall(row)
    // Écriture refusée ou base injoignable : une nouvelle tentative. Sans succès, saved reste faux :
    // la fin d'appel réessaie (bilan de l'IA en attente, sinon bilan de secours).
    if (!id) {
      log("[call] fiche d'appel non enregistrée, nouvelle tentative", "call", tag())
      id = await upsertCall(row)
    }
    if (!id) {
      failedSaveArgs = args
      log("[call] fiche d'appel non enregistrée après 2 tentatives", "call", tag())
      return { ok: false, error: "Enregistrement impossible pour le moment." }
    }
    saved = true
    rdvSaved = !!booked && !!id
    await linkAppointment()
    void akno("/api/notify", artisanId, { type: "call", client: row.nom_client, telephone: row.telephone_client, motif: row.motif, resume, besoin_detail: row.besoin_detail, call_id: id, rdv_start: booked?.start || null, rappel_souhaite: row.rappel_souhaite, rappel_creneau: row.rappel_creneau, urgent })
    return { ok: true, call_id: id, message: wantDevis ? "Appel enregistré. Demande de devis notée — à générer depuis la fiche client." : "Appel enregistré dans Réception." }
  }

  const bookSlotKey = (a: Json) => `${String(a.date || "").trim()}|${String(a.heure || "").trim().toLowerCase().replace("h", ":")}`

  async function book(args: Json) {
    const run = async () => {
      const key = bookSlotKey(args)
      if (booked && lastBookKey === key) {
        return { ok: true, appointment_id: booked.appointmentId, confirmation: `Rendez-vous confirmé pour ${[args.prenom, args.nom].filter(Boolean).join(" ") || args.client || "le client"}.` }
      }
      const client = [args.prenom, args.nom].map(x => String(x || "").trim()).filter(Boolean).join(" ") || String(args.client || "").trim() || "Client"
      const t0 = Date.now()
      let b = await akno("/api/booking", artisanId, { action: "book", ...args, client })
      const slot = [args.date, args.heure].filter(Boolean).join(" à ")
      if (!b.ok && (b._fail === "timeout" || b._fail === "network")) {
        b = await akno("/api/booking", artisanId, { action: "book", ...args, client }, Math.max(APP_TIMEOUT_MS, 12000))
      }
      log("[book]", b.ok ? "ok" : `refus ${b.reason || b._fail || b._status}`, `${Date.now() - t0}ms`)
      if (!b.ok) {
        if (isBusinessRefusal(b)) return { ok: false, reason: b.reason || "taken", error: b.error || "Créneau indisponible.", alternatives: b.alternatives || [] }
        bookFailed = slot || "créneau demandé"
        return { ok: false, reason: "technical", error: "Souci technique : réservation non confirmée.", instruction: TECH_BOOK, alternatives: [] }
      }
    const minutes = Math.max(30, Number(args.duree_minutes) || 60)
    const start = b.start || new Date().toISOString()
    const row = {
      artisan_id: artisanId, title: String(args.objet || "").trim() || "Rendez-vous", client,
      telephone_client: String(args.telephone || "").trim() || from || null, email_client: String(args.email || "").trim() || null,
      start, end: b.end || new Date(new Date(start).getTime() + minutes * 60_000).toISOString(),
      adresse: String(args.adresse || "").trim() || null, ville: String(args.ville || "").trim() || null,
      notes: [String(args.notes || "").trim(), b.cal_uid ? `cal:${b.cal_uid}` : ""].filter(Boolean).join(" ") || null,
    }
    // /api/booking réserve (Cal.com ou agenda interne) ; la ligne de l'Agenda Akno est ajoutée ici, comme le fait l'app.
    const exists = !!b.appointment_id
    const ins = exists ? null : await sb(`/rest/v1/appointments?select=id`, { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify(row) })
    const appointmentId = b.appointment_id || (Array.isArray(ins) ? ins[0]?.id : null)
    // Agenda interne : sans ligne « appointments », rien n'est réservé → souci technique, pas de faux « confirmé ».
    if (!appointmentId && !b.cal_uid) {
      bookFailed = slot || "créneau demandé"
      return { ok: false, reason: "technical", error: "Souci technique : réservation non enregistrée.", instruction: TECH_BOOK, alternatives: [] }
    }
      booked = { start, appointmentId: appointmentId || null }
      lastBookKey = key
      bookFailed = null
      bookedClient = cleanClientName(client)
      bookedAddr = cleanAddress(args.adresse)
      bookedVille = String(args.ville || "").trim()
      if (saved) {
        // Fiche d'appel déjà enregistrée sans ce rendez-vous : on la recale et on prévient l'artisan du RDV.
        await reconcileRdv()
        void akno("/api/notify", artisanId, { type: "appointment", client, when: [args.date, args.heure].filter(Boolean).join(" à ") || b.label || "Nouveau rendez-vous", appointment_id: appointmentId })
      }
      // Sinon : une seule notification, celle de la fiche d'appel (save_call ou fin d'appel), qui annonce le rendez-vous.
      return { ok: true, appointment_id: appointmentId, confirmation: b.confirmation || `Rendez-vous confirmé pour ${client}.` }
    }
    const p = bookQueue.then(run, run)
    bookQueue = p.catch(() => undefined)
    return p
  }

  async function runTool(ev: Json) {
    let result: Json = { ok: false, error: "Outil inconnu." }
    try {
      const args = ev.arguments ? JSON.parse(ev.arguments) : {}
      const noRdv = profile.ui?.peutPrendreRdv === false && (ev.name === "get_available_slots" || ev.name === "book_appointment")
      if (noRdv) result = { ok: false, reason: "disabled", instruction: "L'artisan ne prend pas de rendez-vous par téléphone : ne propose aucun créneau, note les disponibilités du client, l'artisan le rappelle (save_call rappel_souhaite true)." }
      else if (ev.name === "get_available_slots") {
        const b = await akno("/api/booking", artisanId, { action: "slots", ...args })
        result = b.ok ? { ok: true, slots: b.slots || [], timezone: b.timezone } : { ok: false, reason: "technical", slots: [], error: b.error || "Agenda injoignable.", instruction: TECH_SLOTS }
      }
      else if (ev.name === "book_appointment") result = await book(args)
      else if (ev.name === "save_call") { const p = saveCall(args); saving = p.catch(() => null); result = await p }
    } catch (e) { log("[tool]", ev.name, e); result = { ok: false, error: "Erreur pendant l'opération." } }
    if (ev.name === "book_appointment" && !result.ok) batchBookFailed = true
    if (ev.name === "save_call" && result.ok) batchSaved = true
    toXai({ type: "conversation.item.create", item: { type: "function_call_output", call_id: ev.call_id, output: JSON.stringify(result) } })
    toolsRunning--
    // Plusieurs outils dans la même réponse (book_appointment + save_call) : une seule prise de parole, quand tous ont répondu.
    if (toolsRunning > 0) return
    const closing = batchSaved && !batchBookFailed && !!booked && !closingSaid
    batchSaved = false; batchBookFailed = false
    if (closing) {
      // Fiche enregistrée et rendez-vous créé : une seule phrase de fin, dite telle quelle (pas de 2e réponse du modèle).
      closingSaid = true
      toXai({ type: "conversation.item.create", item: { type: "force_message", role: "assistant", interruptible: false, content: [{ type: "output_text", text: closingLine(booked!.start) }] } })
      return
    }
    toXai({ type: "response.create" })
  }

  const flushDeferredTools = () => {
    if (deferTimer) { clearTimeout(deferTimer); deferTimer = null }
    for (const ev of deferredTools.splice(0)) void runTool(ev)
  }

  function handleTool(ev: Json) {
    toolsRunning++
    if (ev.name !== "save_call") { void runTool(ev); return }
    // save_call part à la fin de la réponse xAI (response.done) : le book_appointment émis avec lui est alors déjà lancé.
    deferredTools.push(ev)
    if (deferTimer) clearTimeout(deferTimer)
    deferTimer = setTimeout(flushDeferredTools, SAVE_DEFER_MS)
  }

  /** Transcription de l'appelant : xAI renvoie le même tour plusieurs fois (texte qui s'allonge, puis le final en double).
      On ne garde qu'une ligne par tour, avec son dernier texte. */
  const userLine = (itemId: string, text: string) => {
    const known = itemId ? userItems.get(itemId) : undefined
    if (known) { known.text = text; return }
    // Sans identifiant commun : même tour si le texte prolonge (ou répète) la dernière ligne de l'appelant.
    const last = lines[lines.length - 1]
    if (last?.role === "user" && sameUtterance(last.text, text)) {
      last.text = text
      if (itemId) userItems.set(itemId, last)
      return
    }
    const line: Line = { role: "user", text }
    lines.push(line)
    if (itemId) userItems.set(itemId, line)
  }

  const withBuiltinVoice = (p: VoiceProfile): VoiceProfile => ({ ...p, reception: { ...normalizeConfig(p.reception), voice: DEFAULT_VOICE } })
  /** Fiche relue : garde le repli si xAI a déjà refusé la voix pendant cet appel. */
  const applyProfile = (p: VoiceProfile) => { profile = voiceReverted ? withBuiltinVoice(p) : p }

  /** Envoie la session courante à xAI et logue la voix réellement envoyée (jamais de clé ni de prompt). */
  const sendSession = (why: string) => {
    if (closed || !xai || xai.readyState !== WebSocket.OPEN) return false
    const session = twilioSession(profile, slotsHintText, from)
    const body = JSON.stringify(session)
    if (body === lastSession) return true
    lastSession = body
    const voice = String(session.voice || "")
    askedVoices.push(voice)
    toXai({ type: "session.update", session })
    log("[session.update]", why, "voice", voice, "artisan", artisanId.slice(0, 8), since(), "call", tag())
    return true
  }

  /** Repli sur la voix intégrée par défaut (une seule fois par appel). true = le profil vient de changer. */
  const fallbackBuiltinVoice = (why: string) => {
    if (voiceReverted) return false
    const cur = normalizeConfig(profile.reception).voice
    if (cur === DEFAULT_VOICE) return false
    voiceReverted = true
    log("[voice] repli voix intégrée", cur, "→", DEFAULT_VOICE, `(${why})`, "artisan", artisanId.slice(0, 8), since(), "call", tag())
    profile = withBuiltinVoice(profile)
    return true
  }

  /** 1er session.update : seulement quand le WS xAI est ouvert et la fiche chargée (ou son délai écoulé). */
  const startSession = () => {
    if (sessionSent || !profileReady || !artisanId) return
    if (!sendSession("initial")) return
    sessionSent = true
    ackTimer = setTimeout(() => {
      if (ready || closed) return
      log("[xai] pas de session.updated après", `${SESSION_ACK_MS}ms`, "call", tag())
      askedVoices.length = 0
      if (fallbackBuiltinVoice("xAI ne répond pas")) sendSession("repli")
    }, SESSION_ACK_MS)
  }

  /** Mise à jour de session en cours d'appel. urgent = à appliquer avant l'accueil (voix, nom annoncé) ;
      sinon elle part juste après l'accueil, pour ne pas le retarder. */
  const patchSession = (why: string, urgent = false) => {
    if (!sessionSent) return // le 1er session.update emportera l'état courant
    if (!ready && !urgent) { slotsPending = true; return }
    sendSession(why)
  }

  function onXai(raw: WebSocket.RawData) {
    let ev: Json
    try { ev = JSON.parse(raw.toString()) } catch { return }
    const type = String(ev.type || "")
    if (type === "session.updated") {
      const asked = askedVoices.shift() || ""
      const applied = String(ev.session?.voice || "").toLowerCase()
      log("[session.updated] voice", applied || "?", "demandée", asked || "?", since(), "call", tag())
      if (asked && applied && applied !== asked.toLowerCase()) {
        // xAI ne renvoie pas d'erreur pour une voix inconnue de l'équipe : il applique sa voix par défaut en silence.
        log("[voice] xAI a ignoré la voix demandée", asked, "→ appliquée", applied, "(voix absente de l'équipe de cette clé API ?)", "call", tag())
        if (fallbackBuiltinVoice("voix ignorée par xAI") && applied !== DEFAULT_VOICE) sendSession("repli")
      }
      if (ready) return
      ready = true
      if (ackTimer) clearTimeout(ackTimer)
      latency("session.updated")
      toXai({ type: "conversation.item.create", item: { type: "force_message", role: "assistant", interruptible: false, content: [{ type: "output_text", text: welcomeLine(profile) }] } })
      if (slotsPending) { slotsPending = false; sendSession("créneaux") }
      return
    }
    if (type === "response.output_audio.delta" || type === "response.audio.delta") {
      // μ-law 8 kHz brut (session audio/pcmu) : renvoyé tel quel à Twilio — pas de pcmToUlaw ni resample (double conversion = voix métallique).
      const d = String(ev.delta || ev.audio || "")
      if (d && streamSid) {
        if (!firstAudioLogged) { firstAudioLogged = true; latency("first audio delta") }
        rec.addOutbound(d)
        toTwilio({ event: "media", streamSid, media: { payload: d } })
      }
      return
    }
    if (type === "input_audio_buffer.speech_started" && !greeting) {
      // L'appelant coupe la parole : on vide ce qui reste à jouer chez Twilio.
      if (streamSid) toTwilio({ event: "clear", streamSid })
      rec.clearOutbound()
      return
    }
    if (type === "conversation.item.input_audio_transcription.completed") {
      const t = String(ev.transcript || "").trim()
      if (!sttLogged) { sttLogged = true; log("[stt] transcription appelant : item_id", ev.item_id ? "présent" : "absent", "call", tag()) }
      if (t) userLine(String(ev.item_id || ""), t)
      return
    }
    if (type === "response.output_audio_transcript.delta") { assistantBuf += String(ev.delta || ""); return }
    if (type === "response.output_audio_transcript.done") {
      const t = String(ev.transcript || assistantBuf).trim()
      assistantBuf = ""
      if (t) lines.push({ role: "assistant", text: t })
      return
    }
    if (type === "response.done" || type === "response.output_audio.done") {
      greeting = false
      if (type === "response.done" && deferredTools.length) flushDeferredTools()
      return
    }
    if (type === "response.function_call_arguments.done") { handleTool(ev); return }
    if (type === "error") {
      // Message d'erreur xAI tronqué : jamais la clé ni le prompt.
      const snippet = JSON.stringify(ev.error || ev).slice(0, 300)
      log("[xai] error", snippet, since(), "call", tag())
      // Avant l'accueil, une erreur bloque le décroché : on retente avec la voix intégrée. Ensuite, seulement si l'erreur parle de la voix.
      if ((!ready || VOICE_ERR.test(snippet)) && !voiceReverted && normalizeConfig(profile.reception).voice !== DEFAULT_VOICE) {
        askedVoices.length = 0
        if (fallbackBuiltinVoice("erreur xAI")) sendSession("repli")
      }
    }
  }

  /** Repli : xAI injoignable, muet ou coupé. On ferme le flux Twilio (le TwiML continue après </Connect> :
      message de secours + messagerie) ; finish() enregistre la fiche « à rappeler » et notifie l'artisan. */
  function failXai(why: string) {
    if (closed || xaiFailed) return
    xaiFailed = why
    log("[xai] repli :", why, "→ fin du flux, message de secours Twilio", since(), "call", tag())
    const ws = xai
    xai = null
    try { ws?.close() } catch { /* */ }
    tw.close()
  }

  /** Nouvelle connexion xAI : la session (voix, prompt) sera renvoyée à l'ouverture. */
  const resetSession = () => {
    sessionSent = false; lastSession = ""; askedVoices.length = 0
    if (ackTimer) { clearTimeout(ackTimer); ackTimer = null }
  }

  /** Ouvre le WS xAI. Appelé dès la connexion Twilio (avant « start ») pour gagner le temps de connexion. */
  function openXai() {
    if (xai || closed) return
    const ws = new WebSocket(XAI_URL, { headers: { Authorization: `Bearer ${E.XAI_API_KEY || ""}` } })
    xai = ws
    ws.on("open", () => { if (xai !== ws) return; latency("xai open"); startSession() })
    ws.on("message", (raw) => { if (xai === ws) onXai(raw) })
    ws.on("close", (c) => {
      log("[xai] close", c, "call", tag())
      if (xai !== ws) return // connexion déjà remplacée ou fermée par le relais
      xai = null
      if (closed) return
      // Pas encore de « start » Twilio (connexion pré-ouverte) : start() rouvrira la connexion.
      if (!artisanId) return
      // Coupure avant l'accueil : une seule nouvelle tentative (toujours bornée par XAI_FIRST_AUDIO_MS).
      if (!ready && !xaiRetried) {
        xaiRetried = true
        resetSession()
        log("[xai] nouvelle tentative de connexion", since(), "call", tag())
        openXai()
        return
      }
      failXai(ready ? "xAI coupé pendant l'appel" : "xAI injoignable")
    })
    ws.on("error", e => log("[xai] ws error", e.message, "call", tag()))
  }

  async function start(params: Json) {
    if (!verifyToken(E.BRIDGE_SECRET || "", params)) { log("[call] jeton invalide, raccroche"); tw.close(); return }
    artisanId = params.artisan_id; from = params.from || ""
    clearTimeout(preAuthTimer); releasePreopen()
    latency("twilio start")
    log("[call] start", callSid, "artisan", artisanId.slice(0, 8), preopened ? "(xAI pré-ouvert)" : "")

    const cached = profileFromCache(artisanId)
    if (cached) profile = cached
    slotsHintText = ""
    const profileDone = () => { if (profileReady) return; profileReady = true; if (profileTimer) clearTimeout(profileTimer); startSession() }
    profileTimer = setTimeout(() => {
      if (profileReady || closed) return
      log("[call] fiche lente : accueil avec", cached ? "la fiche en cache" : "le profil par défaut", since(), "call", tag())
      profileDone()
    }, cached ? PROFILE_WAIT_MS : PROFILE_WAIT_COLD_MS)
    void loadProfile(artisanId).then(p => {
      applyProfile(p)
      latency("profile")
      if (profileReady) patchSession("fiche", true)
      else profileDone()
    }).catch(e => { log("[call] profile", (e as Error)?.message || e, "call", tag()); profileDone() })
    void akno("/api/booking", artisanId, { action: "slots" }).then(b => {
      const slots = (Array.isArray(b.slots) ? b.slots : []) as SlotHint[]
      slotsHintText = profile.ui?.peutPrendreRdv === false ? "" : formatSlotsHint(slots)
      patchSession("créneaux")
    }).catch(() => { /* warm agenda en arrière-plan */ })

    if (closed) return
    openXai()
    failTimer = setTimeout(() => { if (!firstAudioLogged) failXai(`aucun son de xAI après ${XAI_FIRST_AUDIO_MS} ms`) }, XAI_FIRST_AUDIO_MS)
    maxTimer = setTimeout(() => { log("[call] durée max atteinte"); tw.close() }, MAX_CALL_S * 1000)
  }

  // Pré-ouverture : la connexion xAI (~350 ms) démarre avant le « start » Twilio. Le session.update, lui, attend le jeton vérifié.
  if (preopenPending < MAX_PREOPEN) { preopenPending++; preopenHeld = true; preopened = true; openXai() }
  const preAuthTimer = setTimeout(() => {
    if (artisanId || closed) return
    log("[call] aucun start Twilio valide, fermeture")
    tw.close()
  }, PREAUTH_MS)

  async function finish() {
    if (closed) return
    closed = true
    clearTimeout(preAuthTimer); releasePreopen()
    if (maxTimer) clearTimeout(maxTimer)
    if (failTimer) clearTimeout(failTimer)
    if (profileTimer) clearTimeout(profileTimer)
    if (ackTimer) clearTimeout(ackTimer)
    try { xai?.close() } catch { /* */ }
    if (!artisanId || !callSid) return
    const duration = Math.round((Date.now() - startedAt) / 1000)
    try {
      await new Promise(r => setTimeout(r, 750))
      if (deferTimer) { clearTimeout(deferTimer); deferTimer = null }
      const pendingSave = deferredTools.splice(0).filter(ev => ev.name === "save_call").pop()
      // Réservation ou save_call encore en cours au raccroché : on attend leur issue (bornée) pour écrire la bonne fiche.
      await Promise.race([bookQueue, new Promise(r => setTimeout(r, 6000))])
      if (saving) await Promise.race([saving, new Promise(r => setTimeout(r, 6000))])
      if (!saved && pendingSave) {
        // Raccroché juste après le save_call de l'IA, avant son exécution : c'est ce bilan-là qu'on enregistre.
        try { await saveCall(pendingSave.arguments ? JSON.parse(pendingSave.arguments) : {}) } catch (e) { log("[call] save_call au raccroché", e) }
      }
      if (!saved && !pendingSave && failedSaveArgs) {
        // save_call de l'IA exécuté mais non écrit en base : on réessaie ce bilan-là (nom, adresse), pas le bilan de secours.
        try { await saveCall(failedSaveArgs) } catch (e) { log("[call] nouvelle tentative du bilan de l'IA", e) }
      }
      if (!saved && (duration > 4 || xaiFailed)) {
        // L'IA n'a pas appelé save_call (appelant qui raccroche, ou xAI en panne) : bilan de secours. Le nom et l'adresse viennent
        // de book_appointment s'il a eu lieu ; sinon « Client inconnu » + numéro de l'appelant.
        const inferred = debriefFromTranscript(lines, from, booked)
        // Repli xAI : toujours une fiche « à rappeler », même pour un appel très court.
        const tech = xaiFailed ? { motif: "Appel interrompu (souci technique)", resume: `Souci technique de la réceptionniste : l'appel a été interrompu et l'appelant a entendu un message de secours. ${inferred.resume}` } : {}
        await saveCall({ ...inferred, ...tech, nom_client: bookedClient, adresse: bookedAddr, ville: bookedVille, rdv_pris: !!booked, rappel_souhaite: xaiFailed ? true : !booked, urgence: "normal" })
      } else if (saved) {
        // Fiche déjà enregistrée par save_call : on ne réécrit que la transcription finale et la durée
        // (nom, adresse, motif, résumé restent ceux de save_call), plus le rendez-vous s'il a été créé après.
        const patch: Json = { transcript: transcriptText(lines) || null, duration }
        if (booked && !rdvSaved) Object.assign(patch, rdvFields())
        if (await patchCall(patch) && booked) rdvSaved = true
        await linkAppointment()
      }
      if (callId && rec.seconds > 1 && SB_URL && SB_KEY) {
        const path = `${artisanId}/${callId}.wav`
        const r = await fetch(`${SB_URL}/storage/v1/object/recordings/${path}`, { method: "POST", headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "audio/wav", "x-upsert": "true" }, body: new Uint8Array(rec.toWav()) })
        if (r.ok) await sb(`/rest/v1/calls?id=eq.${callId}`, { method: "PATCH", body: JSON.stringify({ recording_url: path }) })
        else log("[rec] upload", r.status)
      }
    } catch (e) { log("[call] finish", e) }
    log("[call] end", callSid, `${duration}s`, `${lines.length} répliques`)
  }

  tw.on("message", (raw) => {
    let m: Json
    try { m = JSON.parse(raw.toString()) } catch { return }
    if (m.event === "start") {
      streamSid = m.start?.streamSid || m.streamSid || ""
      callSid = m.start?.callSid || ""
      const params = { ...(m.start?.customParameters || {}) }
      if (params.call_sid && callSid && params.call_sid !== callSid) { tw.close(); return }
      void start(params).catch(e => { log("[call] start", e); tw.close() })
    } else if (m.event === "media" && m.media?.payload) {
      // Appelant → xAI : payload base64 μ-law Twilio inchangé (ulawToPcm seulement pour l'enregistrement WAV).
      rec.addInbound(m.media.payload)
      if (ready) toXai({ type: "input_audio_buffer.append", audio: m.media.payload })
    } else if (m.event === "stop") {
      tw.close()
    }
  })
  tw.on("close", () => { void finish() })
  tw.on("error", e => log("[twilio] ws error", e.message))
}

// ---------- Serveur ----------
const server = http.createServer((req, res) => {
  if (req.url === "/health" || req.url === "/") { res.writeHead(200, { "Content-Type": "text/plain" }); res.end("ok"); return }
  res.writeHead(404); res.end()
})
const wss = new WebSocketServer({ noServer: true })
server.on("upgrade", (req, socket, head) => {
  if (!req.url?.startsWith("/twilio")) { socket.destroy(); return }
  wss.handleUpgrade(req, socket, head, ws => handleCall(ws))
})
server.listen(PORT, () => {
  const miss = ["XAI_API_KEY", "BRIDGE_SECRET", "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"].filter(k => !E[k])
  log(`[bridge] écoute sur :${PORT}${miss.length ? ` — variables manquantes : ${miss.join(", ")}` : ""}`)
  // Démarrage à froid : ouvre tout de suite la connexion Supabase (DNS + TLS), la fiche du 1er appel arrive plus vite. Lecture seule.
  if (SB_URL && SB_KEY) void sb("/rest/v1/artisans?select=id&limit=1").catch(() => null)
})
