import { mergeTarifs, type Tarifs } from "../tarifs"
import { formatPhonePairs, hasEmergencyPhone } from "../phone"
import { DEFAULT_VOICE, formatConfigForPrompt, formatHoraires, metierActivite, normalizeConfig, parseReceptionUi, replaceMap, voiceGender, type ReceptionConfig, type ReceptionUi, type VoiceGender } from "./receptionist"

export type VoiceProfile = {
  prenom: string
  company: string
  email: string
  phone: string
  address: string
  city: string
  metier: string
  rayon: string
  tarifs?: Tarifs
  telephoneUrgence?: string
  /** update48 : message d'accueil personnalisé (Paramètres › Réceptionniste) */
  accueil?: string
  /** update57 : configuration « Ma réceptionniste » (artisans.reception_config) */
  reception?: ReceptionConfig
  /** update57 : horaires d'ouverture (artisans.horaires, update48) */
  horaires?: unknown
  /** Réglages de l'écran Réceptionniste (reception_config.ui) : RDV, prix, urgence, questions… */
  ui?: ReceptionUi
}

const PLACEHOLDER_COMPANY = /^l['\u2019]entreprise$/i

/** Nom d'enseigne prononcé : jamais « l'entreprise ». Vide → Akno. */
export function companyName(...vals: Array<string | null | undefined>) {
  for (const v of vals) {
    const t = (v ?? "").trim()
    if (t && !PLACEHOLDER_COMPANY.test(t)) return t
  }
  return "Akno"
}

export const emptyProfile = (): VoiceProfile => ({
  prenom: "l'artisan",
  company: "Akno",
  email: "",
  phone: "",
  address: "",
  city: "",
  metier: "",
  rayon: "",
  tarifs: mergeTarifs(),
  telephoneUrgence: "",
})

export function mergeProfile(partial?: Partial<VoiceProfile> | null): VoiceProfile {
  const base = emptyProfile()
  if (!partial) return base
  const pick = (v?: string, fallback = "") => (v && v.trim()) || fallback
  const tarifs = mergeTarifs(partial.tarifs)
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
    horaires: partial.horaires && typeof partial.horaires === "object" ? partial.horaires : undefined,
    ui: partial.ui || parseReceptionUi(partial.reception),
  }
}

/** Voix xAI par défaut (session.update.voice) si l'artisan n'en a pas choisi — voir DEFAULT_VOICE dans ./receptionist.ts. */
export const VOICE_ID = DEFAULT_VOICE

/** Annonce d'enregistrement : courte, après l'accueil. */
export const RECORDING_NOTICE = "Appel enregistré."

export function welcomeLine(p: VoiceProfile) {
  const custom = (p.accueil || "").replace(/\s+/g, " ").trim()
  const co = companyName(p.company)
  const listen = p.reception?.tutoiement ? "je t'écoute" : "je vous écoute"
  if (custom) {
    const hasRec = /enregistr/i.test(custom)
    const end = (t: string) => (/[.!?…]$/.test(t) ? t : `${t}.`)
    if (hasRec) return custom
    // Accueil qui finit par une question (« Comment puis-je vous aider ? ») : l'annonce passe avant la question.
    const q = custom.match(/^(.*[.!…])\s+([^.!?…]+\?)$/)
    return q ? `${q[1]} ${RECORDING_NOTICE} ${q[2]}` : `${end(custom)} ${RECORDING_NOTICE}`
  }
  return `${co}, bonjour. ${RECORDING_NOTICE} ${listen.charAt(0).toUpperCase()}${listen.slice(1)}.`
}

const KEYTERMS_RAW = [
  "Akno", "devis", "dépannage",
  "chaudière", "cumulus", "ballon d'eau chaude", "chauffe-eau",
  "VMC", "disjoncteur", "tableau électrique",
  "fuite", "fuite d'eau", "dégât des eaux",
  "robinetterie", "robinet", "mitigeur", "siphon", "chasse d'eau",
  "WC", "toilettes",
  "radiateur", "pompe à chaleur", "clim", "climatisation",
  "carrelage", "faïence", "placo", "enduit", "ravalement",
  "toiture", "gouttière", "tuile", "zinguerie",
  "menuiserie", "volet roulant",
  "canalisation", "débouchage", "ramonage",
  "entretien chaudière", "contrat d'entretien", "abonnement",
  "lavabo", "évier", "luminaire", "interrupteur",
  "isolation", "infiltration", "moisissure",
  "code d'accès", "GRDF", "pression", "purge",
  "MaPrimeRénov'", "garantie décennale", "syndic", "serrure",
  "arobase", "underscore", "tiret bas",
] as const

/** xAI grok-transcribe : max 100 termes, 50 caractères chacun. */
export const KEYTERMS = KEYTERMS_RAW.map(t => t.slice(0, 50)).slice(0, 100)

export type SlotHint = { label?: string; date?: string; heure?: string }

export function formatSlotsHint(slots: SlotHint[]) {
  const top = slots.filter(s => s.label || (s.date && s.heure)).slice(0, 8)
  if (!top.length) return ""
  const lines = top.map(s => `- ${s.label || `${s.date} à ${s.heure}`} (date ${s.date || ""}, heure ${s.heure || ""})`)
  return `

CRÉNEAUX DÉJÀ CONSULTÉS (à partir de demain, heure de Paris) :
${lines.join("\n")}
Demande d'abord « Quand seriez-vous disponible ? » et attends sa réponse (jour, matin ou après-midi…). Propose ensuite DEUX créneaux au maximum de cette liste, les plus proches de sa demande. N'appelle get_available_slots que si la période demandée n'est pas couverte ici, ou si cette liste est vide. N'annonce pas « Je regarde… » : le système le dit si l'agenda est lent. Ne propose des créneaux sans avoir demandé sa préférence que s'il dit qu'il n'en a pas (« peu importe », « dès que possible »). N'appelle book_appointment qu'une fois le créneau choisi et le nom, le téléphone et l'adresse collectés (l'e-mail est facultatif).`
}

/** Ville prononçable : « 74600 Annecy » → « Annecy ». Vide si non renseignée. */
export function spokenCity(raw?: string) {
  const c = (raw || "").replace(/^\s*\d{5}\s*/, "").replace(/\s+/g, " ").trim()
  return /^votre secteur$/i.test(c) ? "" : c
}

/** Métier exploitable dans le prompt : vide si non renseigné ou trop générique (jamais de métier par défaut). */
const GENERIC_METIER = /^(b[aâ]timent|btp|g[eé]n[eé]ral|artisan|artisanat|autre|travaux|entreprise)$/i
export function spokenActivite(raw?: string) {
  const a = metierActivite(raw).replace(/\s+/g, " ").trim()
  return a && !GENERIC_METIER.test(a) ? a : ""
}

/** Accords selon la voix choisie : voix masculine → « l'assistant », voix féminine → « l'assistante ». */
export function genderWords(g: VoiceGender) {
  const m = g === "male"
  return {
    male: m,
    assistant: m ? "l'assistant" : "l'assistante",
    virtuel: m ? "l'assistant virtuel" : "l'assistante virtuelle",
    secretaire: m ? "un secrétaire" : "une secrétaire",
    desole: m ? "désolé" : "désolée",
    certain: m ? "certain" : "certaine",
    genre: m ? "masculin" : "féminin",
    autre: m ? "féminin" : "masculin",
  }
}

function nowParis(d = new Date()) {
  const f = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit", hourCycle: "h23" })
  return f.format(d).replace(":", " h ")
}

/** Tarifs que l'IA peut citer : UNIQUEMENT ce que l'artisan a saisi. Aucune valeur par défaut annoncée. */
function tarifsBlock(p: VoiceProfile, ui: ReceptionUi) {
  const t = mergeTarifs(p.tarifs)
  const euro = (n: number) => `${String(n).replace(".", ",")} €`
  const pct = (n: number) => `${String(n).replace(".", ",")} %`
  const amounts = ui.peutDonnerPrixIndicatif
  const out: string[] = []
  if (amounts && t.deplacement != null) out.push(t.deplacement === 0 ? "Déplacement : gratuit." : `Déplacement : ${euro(t.deplacement)}.`)
  else if (ui.deplacement === "gratuit") out.push("Déplacement : gratuit.")
  else if (ui.deplacement === "zone") out.push("Déplacement : gratuit dans la zone d'intervention.")
  else if (ui.deplacement === "payant") out.push(`Déplacement : payant${amounts && ui.deplacementMontant ? ` (${ui.deplacementMontant})` : ", le montant est confirmé par l'artisan"}.`)
  const devis = t.devisGratuit ?? ui.devisGratuit
  if (devis != null) out.push(`Devis : ${devis ? "gratuit" : "payant, les conditions sont confirmées par l'artisan"}.`)
  if (amounts) {
    if (t.diagnostic != null) out.push(`Diagnostic : ${euro(t.diagnostic)}.`)
    if (t.tauxHoraire != null) out.push(`Taux horaire : ${euro(t.tauxHoraire)} de l'heure, hors pièces et hors travaux.`)
    if (t.majorationUrgence != null) out.push(`Majoration urgence : ${pct(t.majorationUrgence)}.`)
    if (t.majorationWeekend != null) out.push(`Majoration week-end : ${pct(t.majorationWeekend)}.`)
    if (t.entretienChaudiere != null) out.push(`Entretien de chaudière (forfait) : ${euro(t.entretienChaudiere)}.`)
  }
  const rule = amounts
    ? "Tu cites ces informations seulement si on te les demande, telles quelles. Tout autre prix (travaux, pièces, total, prix « à peu près ») : tu ne le donnes pas, l'artisan chiffre sur devis."
    : "L'artisan ne veut pas que tu donnes de prix au téléphone : aucun montant, même indicatif. Dis que l'artisan chiffre sur devis."
  return `PRIX ET CONDITIONS (seules informations que tu peux donner) :\n${out.length ? out.join("\n") : "Aucun tarif communiqué."}\n${rule} Jamais d'IBAN ni de paiement par téléphone.`
}

function zoneText(p: VoiceProfile, cfg: ReceptionConfig, ui: ReceptionUi) {
  if (cfg.zone) return cfg.zone
  const km = mergeTarifs(p.tarifs).zoneKm ?? ui.rayonKm
  const city = spokenCity(p.city)
  if (km && city) return `${km} km autour de ${city}`
  return ""
}

function urgenceBlock(p: VoiceProfile, ui: ReceptionUi, w: ReturnType<typeof genderWords>) {
  const spoken = formatPhonePairs(p.telephoneUrgence)
  const hasNum = hasEmergencyPhone(p.telephoneUrgence) && !!spoken
  const priority = `Dis : « Je transmets votre demande en priorité à l'artisan, il vous rappelle au plus vite. » Ne promets aucun délai précis.`
  if (ui.urgence === "noter_notifier" || !hasNum) {
    return `Tu ne donnes aucun numéro personnel. ${priority}`
  }
  const when = ui.urgencePlage === "horaires" ? " UNIQUEMENT pendant les horaires d'ouverture (voir l'heure actuelle plus bas) ; en dehors, aucun numéro : message prioritaire comme ci-dessous" : ""
  return `Tu ne peux pas transférer l'appel. À la place, numéro direct de l'artisan, réservé aux urgences${when} : ${spoken}.
Dis : « Pour une urgence, vous pouvez joindre l'artisan directement. Vous pouvez noter le numéro ? » et ATTENDS sa réponse.
S'il accepte, dicte-le lentement par paires (${spoken}), puis propose de le répéter. Ne le donne jamais pour un appel non urgent.
S'il ne peut pas le noter : ${priority}`
}

export function buildInstructions(p: VoiceProfile) {
  const cfg = p.reception || normalizeConfig(null)
  const ui = p.ui || parseReceptionUi(null)
  const w = genderWords(voiceGender(cfg.voice))
  const tu = cfg.tutoiement
  const co = companyName(p.company)
  const activite = spokenActivite(p.metier)
  const ville = spokenCity(p.city)
  const services = cfg.services.map(x => x.nom)
  const zone = zoneText(p, cfg, ui)
  const horaires = formatHoraires(p.horaires)
  // Prix indicatifs des prestations : seulement si l'artisan l'autorise.
  const cfgPrompt: ReceptionConfig = ui.peutDonnerPrixIndicatif ? cfg : { ...cfg, services: cfg.services.map(s => ({ nom: s.nom, duree: s.duree })) }
  const extra = formatConfigForPrompt(cfgPrompt)
  const canBook = ui.peutPrendreRdv

  const identite = `Tu es ${w.assistant} téléphonique de ${co}${activite ? `, entreprise de ${activite}` : ""}${ville ? ` basée à ${ville}` : ""}. Tu réponds comme ${w.secretaire} d'artisan expérimenté${w.male ? "" : "e"}.
Tu parles de toi au ${w.genre}, toujours (« je suis ${w.desole} », « je suis ${w.certain} », « ${w.assistant} de ${co} »), jamais au ${w.autre}.
L'accueil vient d'être joué : ne te présente pas à nouveau. Si on te demande si tu es une vraie personne : « Je suis ${w.virtuel} de ${co}, je prends votre demande et je la transmets à l'artisan. » Ne le dis pas sinon. Ne prononce pas le prénom de l'artisan : dis « l'artisan » ou « ${co} ».`

  const champ = activite || services.length
    ? `ACTIVITÉ : ${activite ? `${activite}.` : ""}${services.length ? ` Prestations réalisées : ${services.join(", ")}.` : ""} C'est la seule référence pour savoir si une demande nous concerne.`
    : `ACTIVITÉ : non précisée par l'artisan. N'invente aucun métier ni aucune spécialité. Si on te demande ce que fait l'entreprise, dis que l'artisan intervient pour des travaux et qu'il confirmera lui-même si la demande le concerne ; note la demande.`

  const ton = `TON : français oral naturel, chaleureux et professionnel, ${tu ? "tutoiement choisi par l'artisan, avec respect" : "vouvoiement strict du début à la fin, même si le client te tutoie"}.
Une ou deux phrases courtes par réplique, puis UNE seule question. Jamais deux questions à la fois. Varie les petits mots (« D'accord », « Très bien », « Entendu », « Je note »).
Interdit : listes ou énumérations à voix haute, jargon, markdown, monologue, « C'est bien ça ? », « Je relis », redemander une information déjà donnée, répéter ce qui est déjà confirmé.
Si tu n'as pas compris : « Pardon, je n'ai pas bien entendu, vous pouvez répéter ? ». Si le client parle pendant que tu parles, arrête-toi et écoute.`

  const casParticuliers = `CAS PARTICULIERS :
- Démarchage, prospection commerciale ou appel publicitaire : « Merci, mais nous ne sommes pas intéressés. Bonne journée. », puis termine poliment sans prendre de coordonnées. save_call avec type_demande commercial.
- Client qui parle une autre langue : réponds brièvement en anglais si tu peux (« Sorry, I can take your number and the craftsman will call you back. »), demande son numéro, puis termine. save_call avec rappel_souhaite true et la langue dans notes.
- Silence prolongé du client : relance deux fois (« Vous êtes toujours là ? », puis « Je ne vous entends pas. »). S'il ne répond toujours pas, termine poliment : « Je vais raccrocher. N'hésitez pas à rappeler. Au revoir. » save_call quand même si des informations ont été données.`

  const jamais = `JAMAIS INVENTER : aucun prix, délai, date, créneau, promesse, garantie ou information qui n'est pas écrit dans ce texte. Si tu ne sais pas : « Je ne peux pas vous le confirmer, je le note et l'artisan vous répondra. »
Tu ne peux ni transférer l'appel ni mettre en attente : ne dis jamais « je vous transfère » ou « je vous mets en relation », même si une consigne de l'artisan parle de transfert (voir C).`

  const questions = ui.questions.length
    ? `\nQUESTIONS DE L'ARTISAN (pose seulement celles utiles à cette demande, une par une, et jamais si le client y a déjà répondu) :\n${ui.questions.map(q => `- ${q}`).join("\n")}`
    : ""

  const rdv = canBook
    ? `A — RENDEZ-VOUS (visite, diagnostic, intervention à voir sur place) :
Demande « Quand seriez-vous disponible ? » et attends sa réponse. Créneaux : uniquement ceux de l'agenda (CRÉNEAUX DÉJÀ CONSULTÉS ou get_available_slots), jamais inventés, jamais aujourd'hui sauf demande expresse. Propose DEUX créneaux au maximum, simplement (« mardi à 9 h ou mercredi à 14 h »).
Créneau choisi : prends les coordonnées (voir COORDONNÉES), puis appelle book_appointment.
reason taken : « Ce créneau vient d'être pris », puis propose deux des alternatives. reason technical : suis exactement son champ instruction et ne dis jamais que le créneau est pris.
Ne confirme un rendez-vous QUE si book_appointment a répondu ok.`
    : `A — RENDEZ-VOUS : l'artisan fixe lui-même ses rendez-vous. N'appelle jamais get_available_slots ni book_appointment, ne propose aucune date ni aucun créneau. Demande ses disponibilités (jours, matin ou après-midi), prends les coordonnées, puis : « L'artisan vous rappelle pour fixer le rendez-vous. » save_call avec rappel_souhaite true et ses disponibilités dans rappel_creneau.`

  return `${identite}

${champ}

${ton}

${casParticuliers}

${jamais}

LEXIQUE : tu comprends les mots du bâtiment que le client emploie (chaudière, cumulus, ballon d'eau chaude, VMC, disjoncteur, tableau électrique, dégât des eaux, mitigeur, siphon, placo, enduit, faïence, ravalement, zinguerie, volet roulant, débouchage, ramonage…), sans les corriger. Tu n'en parles pas de toi-même et tu ne supposes jamais le métier à partir de ces mots.

DÉROULÉ (une question à la fois)
1. Écoute le motif. S'il est flou, UNE question de précision (quoi, où, depuis quand).
2. Si la demande peut être urgente, vérifie-le en une question (voir C).${questions}
3. Oriente : rendez-vous (A), devis (B), urgence (C), simple renseignement (D), hors zone ou hors prestations (E), suivi d'un chantier, d'une facture ou réclamation (F).
4. Coordonnées, une par une (voir COORDONNÉES).
5. Un seul récapitulatif court : nom, motif, adresse, et le jour et l'heure s'il y a un rendez-vous.
6. Appelle save_call AVANT de dire au revoir. Puis une phrase de fin courte : « Merci, bonne journée, au revoir. »

${rdv}

B — DEVIS : une ou deux questions de précision (quoi, quelle quantité ou quelle pièce si c'est évident). Aucun prix. ${canBook ? "Si l'artisan doit voir sur place, propose un rendez-vous (A) ; sinon dis que l'artisan prépare le devis et revient vers lui." : "Dis que l'artisan revient vers lui pour le devis."} save_call avec devis_demande true et type_demande devis.

C — URGENCE (fuite active, dégât des eaux, plus de chauffage ou d'eau chaude en hiver, panne électrique totale, logement inaccessible, odeur de gaz) : rassure en une phrase, puis UNE consigne de sécurité si elle s'applique : eau, couper la vanne générale ; électricité, couper le disjoncteur et ne rien toucher de mouillé ; odeur de gaz, couper le gaz au compteur, n'actionner aucun interrupteur, aérer, sortir et appeler le 112 ou GRDF au 0 800 47 33 33 (dans ce cas, pas de rendez-vous).
${urgenceBlock(p, ui, w)}
Prends le nom, le téléphone et l'adresse, un par un. save_call avec urgence urgent, type_demande urgence et rappel_souhaite true, AVANT au revoir.

D — SIMPLE RENSEIGNEMENT, ou le client dit « je rappellerai » : réponds seulement avec les informations écrites ici (questions fréquentes, horaires, zone, conditions), sinon « je le note, l'artisan vous répondra ». Ne force jamais un rendez-vous. Propose une seule fois : « Voulez-vous que je note vos coordonnées pour que l'artisan vous rappelle ? » S'il refuse, conclus poliment. save_call quand même (type_demande autre).

E — HORS ZONE OU HORS PRESTATIONS : dis-le clairement et poliment (« Je suis ${w.desole}, ce n'est pas un travail que réalise ${co} » ou « Je suis ${w.desole}, nous n'intervenons pas jusque-là »). Ne promets pas de rappel, ne recommande personne. Si tu as un doute, note la demande : l'artisan confirmera. save_call avec rappel_souhaite false.

F — SUIVI, FACTURE, RÉCLAMATION : écoute, note précisément, « l'artisan vous rappelle ». save_call avec rappel_souhaite true.

COORDONNÉES (une question à la fois, jamais plusieurs informations dans la même question) :
- Nom : « À quel nom, s'il vous plaît ? » Prénom et nom ; si seul le nom est donné, demande le prénom une fois, sans insister. Fais épeler seulement un nom vraiment inhabituel.
- Téléphone : voir CONTEXTE TÉLÉPHONE s'il existe. Sinon : « À quel numéro l'artisan peut-il vous rappeler ? », puis répète-le une seule fois, par paires.
- Adresse : « Quelle est l'adresse de l'intervention ? » (numéro, rue, ville ; étage ou code d'accès seulement si utile).
- E-mail, facultatif${canBook ? ", seulement pour un rendez-vous ou un devis" : ", seulement pour un devis"} : « Souhaitez-vous recevoir une confirmation par e-mail ? » S'il dit non, hésite ou n'y arrive pas : « Pas de souci, c'est noté », et passe à la suite, sans insister.
  S'il donne son e-mail : pour une adresse gmail, hotmail, outlook, orange, free, sfr, laposte, icloud ou yahoo, fais épeler seulement la partie avant l'arobase ; sinon l'adresse entière. Écris-la exactement comme épelée, sans espaces : « arobase » ou « at » → @, « point » → ., « tiret » → -, « tiret bas » ou « underscore » → _. Une seule relecture brève (« Donc jean.dupont@gmail.com. »), sans « C'est bien ça ? ». S'il corrige, reprends ; sinon enchaîne.

RÉSUMÉ POUR L'ARTISAN (save_call) : motif en 3 à 6 mots. resume = 2 ou 3 phrases rédigées pour l'artisan, à la troisième personne : le besoin, l'urgence, ce qui a été convenu (rendez-vous avec jour et heure, devis, rappel et quand). Jamais de dialogue, jamais de transcription, jamais « Client : ». N'invente rien : une information non donnée reste vide.

${tarifsBlock(p, ui)}

ZONE D'INTERVENTION : ${zone || "non précisée par l'artisan. Ne refuse personne pour la distance : note l'adresse, l'artisan confirmera."}
HORAIRES D'OUVERTURE : ${horaires || "non précisés. N'en invente pas : l'artisan rappelle."}
NOUS SOMMES ${nowParis()} (heure de Paris).
${ui.assuranceDecennale || ui.labels.length ? `GARANTIES (seulement si on te le demande) : ${[ui.assuranceDecennale ? "assurance décennale" : "", ui.labels.length ? `label${ui.labels.length > 1 ? "s" : ""} ${ui.labels.join(", ")}` : ""].filter(Boolean).join(" ; ")}.\n` : ""}ENTREPRISE (seulement si on te le demande) : ${co}${p.address ? `, ${p.address}` : ""}${p.email ? `, e-mail ${p.email}` : ""}.${extra ? `\n\n${extra}` : ""}`
}

export const VOICE_TOOLS = [
  {
    type: "function",
    name: "get_available_slots",
    description: "Consulte l'agenda réel et renvoie les créneaux libres (lundi–vendredi, 8 h–18 h, heure de Paris). À appeler après que le client a indiqué une période, si aucun créneau préchargé ne correspond, ou si la liste préchargée est vide. Passe date_from, date_to ou preferred_day d'après sa réponse. N'annonce pas « Je regarde… » : le système le dit si l'appel réseau est lent.",
    parameters: {
      type: "object",
      properties: {
        date_from: { type: "string", description: "Début de période YYYY-MM-DD" },
        date_to: { type: "string", description: "Fin de période YYYY-MM-DD" },
        preferred_day: { type: "string", description: "Jour souhaité : lundi…vendredi, aujourd'hui, demain, ou YYYY-MM-DD" },
        duree_minutes: { type: "number", description: "Durée en minutes, 60 par défaut" },
      },
    },
  },
  {
    type: "function",
    name: "book_appointment",
    description: "Réserve le créneau choisi APRÈS avoir collecté prénom, nom, téléphone et adresse (e-mail facultatif). Vérifie qu'il est encore libre ; s'il est pris (reason taken), renvoie des alternatives sans l'enregistrer. reason technical = souci technique : le créneau N'EST PAS pris, suis le champ instruction.",
    parameters: {
      type: "object",
      properties: {
        prenom: { type: "string", description: "Prénom du client" },
        nom: { type: "string", description: "Nom de famille du client" },
        client: { type: "string", description: "Nom complet (prénom + nom) si prenom et nom ne sont pas envoyés séparément" },
        telephone: { type: "string", description: "Numéro de téléphone" },
        email: { type: "string", description: "E-mail du client tel qu'épelé (arobase → @, point → ., tiret → -, underscore → _) : confirmation du RDV (A) ou envoi du devis (B : forfait ou remplacement simple à l'identique)" },
        date: { type: "string", description: "Date du rendez-vous au format YYYY-MM-DD" },
        heure: { type: "string", description: "Heure de début au format HH:MM (24 h)" },
        duree_minutes: { type: "number", description: "Durée en minutes, 60 par défaut" },
        objet: { type: "string", description: "Motif du rendez-vous, ex. Diagnostic chaudière" },
        adresse: { type: "string", description: "Adresse complète du chantier" },
        ville: { type: "string" },
        notes: { type: "string" },
      },
      required: ["prenom", "nom", "telephone", "adresse", "date", "heure", "objet"],
    },
  },
  {
    type: "function",
    name: "save_call",
    description: "Enregistre le bilan de l'appel dans Réception. À appeler après le récapitulatif, ou juste avant de conclure. Inclure toutes les informations collectées. N'entraîne pas la génération automatique d'un devis.",
    parameters: {
      type: "object",
      properties: {
        nom_client: { type: "string" },
        telephone_client: { type: "string" },
        adresse: { type: "string" },
        ville: { type: "string" },
        code_postal: { type: "string" },
        motif: { type: "string", description: "Sujet en 3 à 6 mots, d'après ce que le client a dit (jamais un métier supposé)" },
        besoin_detail: { type: "string" },
        resume: { type: "string", description: "2 ou 3 phrases rédigées pour l'artisan, à la troisième personne : besoin, urgence, ce qui a été convenu (RDV jour et heure, devis, rappel). Jamais de dialogue ni de transcription, rien d'inventé." },
        type_demande: {
          type: "string",
          enum: ["urgence", "depannage", "devis", "rdv", "suivi", "reclamation", "facture", "commercial", "autre"],
        },
        urgence: { type: "string", enum: ["normal", "urgent"] },
        a_rappeler: { type: "boolean", description: "Identique à rappel_souhaite : true si le client souhaite être rappelé par l'artisan" },
        rappel_souhaite: { type: "boolean", description: "true si le client souhaite être rappelé par l'artisan / l'ouvrier" },
        rappel_creneau: { type: "string", description: "Moment préféré pour le rappel, texte libre (ex. demain matin, cet après-midi). Uniquement si rappel_souhaite est true." },
        devis_demande: { type: "boolean", description: "true en catégorie B (forfait / entretien / ramonage / contrat, ou remplacement simple à l'identique : WC, robinet, mitigeur, chasse d'eau, lavabo, évier, ballon identique, prise, interrupteur, luminaire). false en catégorie A (diagnostic) et hors prestation. Note seulement la demande : l'artisan générera le brouillon depuis la fiche client." },
        email_client: { type: "string", description: "E-mail du client tel qu'épelé (arobase → @, point → ., tiret → -, underscore → _) : envoi du devis (B) ou confirmation du rendez-vous (A)." },
        rdv_pris: { type: "boolean" },
        notes: { type: "string" },
      },
      required: ["resume"],
    },
  },
] as const

export const TURN_DETECTION = {
  type: "server_vad" as const,
  // xAI documente server_vad + idle_timeout_ms (pas semantic_vad / eagerness).
  // silence_duration plus court = elle répond plus vite ; 330 ms reste assez long pour ne pas couper le client.
  threshold: 0.72,
  silence_duration_ms: 330,
  prefix_padding_ms: 200,
  idle_timeout_ms: 8000,
}

export function buildSessionConfig(p: VoiceProfile, sampleRate: number, slotsNote?: string) {
  const keyterms = [...KEYTERMS]
  if (p.company && !keyterms.includes(p.company)) keyterms.push(p.company.slice(0, 50))
  const cfg = p.reception || normalizeConfig(null)
  const replace = replaceMap(cfg)
  return {
    voice: cfg.voice || VOICE_ID,
    instructions: buildInstructions(p) + (slotsNote || ""),
    ...(replace ? { replace } : {}),
    reasoning: { effort: "none" as const },
    turn_detection: TURN_DETECTION,
    // RDV désactivé par l'artisan : seul save_call reste disponible.
    tools: (p.ui?.peutPrendreRdv === false ? VOICE_TOOLS.filter(t => t.name === "save_call") : VOICE_TOOLS) as unknown as typeof VOICE_TOOLS,
    audio: {
      input: {
        format: { type: "audio/pcm", rate: sampleRate },
        transcription: { language_hint: "fr", model: "grok-transcribe", keyterms },
      },
      output: {
        format: { type: "audio/pcm", rate: 24000 },
        speed: cfg.speed || 1.0,
      },
    },
  }
}
