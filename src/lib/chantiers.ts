/* update64 · Données Chantiers + Équipe (Supabase). Tant que la migration 20261121_11 n'est pas appliquée,
   l'état passe à « missing » : l'interface affiche « appliquez la migration » au lieu de planter. */
import { useSyncExternalStore } from "react"
import { supabase } from "./supabase"
import type { ChStatus } from "./chantierCalc"
import type { AccessRole } from "./equipeCalc"
import { api } from "./accountApi"

export type Chantier = {
  id: string; title: string; client_id: string | null; client_nom: string | null; client_telephone: string | null
  address: string | null; lat: number | null; lng: number | null; start_date: string | null; end_date: string | null
  status: ChStatus; progress_override: number | null; notes: string | null; devis_id: string | null; created_at?: string; updated_at?: string
}
/** Palette couleur salarié (identique à l’Agenda), stable par id dans la liste. */
export const EMP_C = ["#0A84FF", "#30D158", "#FF9F0A", "#FF375F", "#BF5AF2", "#64D2FF", "#FFD60A"] as const
const empIdx = (emps: Employe[], id?: string | null) => {
  if (!id) return -1
  const i = emps.findIndex(e => e.id === id)
  if (i >= 0) return i
  let h = 0
  for (let j = 0; j < id.length; j++) h = (h * 31 + id.charCodeAt(j)) >>> 0
  return h % EMP_C.length
}
export const empColor = (emps: Employe[], id?: string | null) => empIdx(emps, id) < 0 ? "#8E8E93" : EMP_C[empIdx(emps, id) % EMP_C.length]

export type Employe = { id: string; first_name: string; last_name: string | null; role: string | null; phone: string | null; photo_path: string | null
  /* update65 (migration 20261121_12, facultatif tant qu'elle n'est pas appliquée) */
  email?: string | null; hired_on?: string | null; access_role?: AccessRole | null; invite_status?: "pending" | "accepted" | null; invited_at?: string | null; created_at?: string | null }
/** ext : colonnes update65 présentes (e-mail, date d'entrée, accès à l'app, invitation). */
export type ChState = { ready: boolean; missing: boolean; ext: boolean; error: string; rows: Chantier[]; employes: Employe[]; links: { chantier_id: string; employe_id: string }[] }

let state: ChState = { ready: false, missing: false, ext: false, error: "", rows: [], employes: [], links: [] }
const subs = new Set<() => void>()
const emit = (p: Partial<ChState>) => { state = { ...state, ...p }; subs.forEach(f => f()) }
export const chState = () => state
export const useChantiers = () => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => state, () => state)

/** Table absente (migration non appliquée) : codes PostgREST / Postgres. */
export const isMissing = (e: { code?: string; message?: string } | null | undefined) => !!e && (e.code === "42P01" || e.code === "PGRST205" || e.code === "PGRST200" || /does not exist|schema cache|Could not find the table/i.test(e.message || ""))

let inflight: Promise<void> | null = null
export function loadChantiers(): Promise<void> {
  if (inflight) return inflight
  inflight = (async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) { emit({ ready: true }); return }
      const [c, e, l, x] = await Promise.all([
        supabase.from("chantiers").select("*").eq("artisan_id", user.id).order("start_date", { ascending: true, nullsFirst: false }).limit(1000),
        supabase.from("employes").select("*").eq("artisan_id", user.id).order("first_name").limit(500),
        supabase.from("chantier_employes").select("chantier_id, employe_id").eq("artisan_id", user.id).limit(5000),
        // update65 : la migration 20261121_12 est-elle appliquée ? (sinon champs masqués, repli propre)
        supabase.from("employes").select("id, email, hired_on, access_role, invite_status, invited_at").limit(1),
      ])
      if (isMissing(c.error) || isMissing(e.error) || isMissing(l.error)) { emit({ ready: true, missing: true, error: "" }); return }
      if (c.error || e.error || l.error) { emit({ ready: true, error: "Chantiers indisponibles pour le moment." }); return }
      emit({ ready: true, missing: false, ext: !x.error, error: "", rows: (c.data || []) as Chantier[], employes: (e.data || []) as Employe[], links: (l.data || []) as ChState["links"] })
    } catch { emit({ ready: true, error: "Chantiers indisponibles (hors ligne ?)." }) }
    finally { inflight = null }
  })()
  return inflight
}

const fr = (e: { code?: string; message?: string } | null) => !e ? "" : isMissing(e) ? "Appliquez d'abord la migration Chantiers (voir LISEZMOI update64)." : /dates_ok/.test(e.message || "") ? "La date de fin doit suivre la date de début." : "Enregistrement impossible. Réessayez."
export type ChInput = Omit<Chantier, "id" | "created_at" | "updated_at">
export async function saveChantier(id: string | null, v: ChInput, team: string[]): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: "Session expirée." }
  const row = { ...v, title: v.title.trim(), artisan_id: user.id }
  const r = id ? await supabase.from("chantiers").update(row).eq("id", id).select("id").maybeSingle() : await supabase.from("chantiers").insert(row).select("id").maybeSingle()
  if (r.error || !r.data) return { ok: false, error: fr(r.error) || "Enregistrement impossible." }
  const cid = (r.data as { id: string }).id
  const cur = state.links.filter(x => x.chantier_id === cid).map(x => x.employe_id)
  const add = team.filter(x => !cur.includes(x)), del = cur.filter(x => !team.includes(x))
  if (del.length) { const d = await supabase.from("chantier_employes").delete().eq("chantier_id", cid).in("employe_id", del); if (d.error) return { ok: false, error: fr(d.error) } }
  if (add.length) { const a = await supabase.from("chantier_employes").insert(add.map(employe_id => ({ chantier_id: cid, employe_id, artisan_id: user.id }))); if (a.error) return { ok: false, error: fr(a.error) } }
  // mise à jour locale immédiate (pas d'attente du rechargement)
  const full: Chantier = { ...(state.rows.find(x => x.id === cid) || {} as Chantier), ...v, id: cid, title: row.title }
  emit({ rows: state.rows.some(x => x.id === cid) ? state.rows.map(x => x.id === cid ? full : x) : [...state.rows, full], links: [...state.links.filter(x => x.chantier_id !== cid), ...team.map(employe_id => ({ chantier_id: cid, employe_id }))] })
  void loadChantiers()
  return { ok: true, id: cid }
}
export async function patchChantier(id: string, p: Partial<ChInput>) {
  const prev = state.rows
  emit({ rows: state.rows.map(x => x.id === id ? { ...x, ...p } : x) })
  const { error } = await supabase.from("chantiers").update(p).eq("id", id)
  if (error) { emit({ rows: prev }); return fr(error) || "Enregistrement impossible." }
  return ""
}
export async function deleteChantier(id: string) {
  const { error } = await supabase.from("chantiers").delete().eq("id", id)
  if (error) return fr(error) || "Suppression impossible."
  emit({ rows: state.rows.filter(x => x.id !== id), links: state.links.filter(x => x.chantier_id !== id) })
  return ""
}

export type EmpInput = Omit<Employe, "id" | "created_at" | "invited_at"> & { habilitations?: string[]; competences?: string[] }
/** passe 2 · colonnes habilitations / competences présentes (lues sur les lignes chargées) */
export const skillsCol = () => state.employes.some(e => "competences" in (e as object))
const EXT = ["email", "hired_on", "access_role", "invite_status"] as const
export async function saveEmploye(id: string | null, v: EmpInput): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: "Session expirée." }
  const row: Record<string, unknown> = { first_name: v.first_name.trim(), last_name: v.last_name?.trim() || null, role: v.role?.trim() || null, phone: v.phone?.trim() || null, photo_path: v.photo_path || null }
  // passe 2 · habilitations / compétences (migration 20261128_18, facultative) : envoyées seulement si la colonne existe
  if (skillsCol()) { const L = (x: unknown) => Array.isArray(x) ? x.map(String).map(t => t.trim()).filter(Boolean).slice(0, 20) : []; if ((v as any).habilitations !== undefined) row.habilitations = L((v as any).habilitations); if ((v as any).competences !== undefined) row.competences = L((v as any).competences) }
  if (state.ext) { row.email = v.email?.trim() || null; row.hired_on = v.hired_on || null; row.access_role = v.access_role || null; row.invite_status = v.access_role ? (v.invite_status || null) : null }
  const r = id ? await supabase.from("employes").update(row).eq("id", id).select("*").maybeSingle() : await supabase.from("employes").insert({ ...row, artisan_id: user.id }).select("*").maybeSingle()
  if (r.error || !r.data) return { ok: false, error: /email/i.test(r.error?.message || "") ? "Adresse e-mail invalide." : fr(r.error) || "Enregistrement impossible." }
  const e = { ...(state.employes.find(x => x.id === (r.data as Employe).id) || {}), ...row, ...(r.data as Employe) } as Employe
  for (const k of EXT) if (!state.ext) delete (e as Record<string, unknown>)[k]
  emit({ employes: (state.employes.some(x => x.id === e.id) ? state.employes.map(x => x.id === e.id ? e : x) : [...state.employes, e]).sort((a, b) => a.first_name.localeCompare(b.first_name, "fr")) })
  return { ok: true, id: e.id }
}
/** update65 · Envoie (ou renvoie) l'invitation e-mail d'accès à l'app — action « equipe_invite » de /api/account (Resend, SMS en appoint). */
export async function inviteEmploye(id: string): Promise<{ ok: boolean; error?: string }> {
  const r = await api("/api/account", { action: "equipe_invite", employe_id: id })
  if (r.ok) { const at = typeof r.invited_at === "string" ? r.invited_at : new Date().toISOString(); emit({ employes: state.employes.map(x => x.id === id ? { ...x, invite_status: "pending", invited_at: at } : x) }); return { ok: true } }
  return { ok: false, error: r.status === 503 ? "Invitation enregistrée, mais l'envoi d'e-mail n'est pas encore configuré (RESEND_API_KEY)." : r.error || "Invitation non envoyée." }
}
/** update65 · Change le niveau d'accès (null = retirer l'accès). */
export async function setAccess(id: string, role: AccessRole | null) {
  const prev = state.employes
  const p = { access_role: role, invite_status: role ? (prev.find(x => x.id === id)?.invite_status || "pending") : null }
  emit({ employes: prev.map(x => x.id === id ? { ...x, ...p } : x) })
  const { error } = await supabase.from("employes").update(p).eq("id", id)
  if (error) { emit({ employes: prev }); return fr(error) || "Modification impossible." }
  return ""
}
export async function deleteEmploye(id: string) {
  const ph = state.employes.find(x => x.id === id)?.photo_path
  const { error } = await supabase.from("employes").delete().eq("id", id)
  if (error) return fr(error) || "Suppression impossible."
  if (ph) void supabase.storage.from("equipe").remove([ph])
  emit({ employes: state.employes.filter(x => x.id !== id), links: state.links.filter(x => x.employe_id !== id) })
  return ""
}

/** Photo d'un employé : réduite côté appareil (max 320 px, JPEG) puis envoyée dans le bucket privé « equipe ». */
export async function uploadPhoto(file: File): Promise<{ path?: string; error?: string }> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "Session expirée." }
  if (!/^image\//.test(file.type)) return { error: "Choisissez une image." }
  let blob: Blob = file
  try {
    const bmp = await createImageBitmap(file), k = Math.min(1, 512 / Math.max(bmp.width, bmp.height))
    const cv = document.createElement("canvas"); cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k)
    cv.getContext("2d")!.drawImage(bmp, 0, 0, cv.width, cv.height)
    blob = await new Promise<Blob>((res, rej) => cv.toBlob(b => b ? res(b) : rej(new Error("toBlob")), "image/jpeg", .85))
  } catch { /* image d'origine */ }
  const path = `${user.id}/${crypto.randomUUID()}.jpg`
  const { error } = await supabase.storage.from("equipe").upload(path, blob, { contentType: "image/jpeg", upsert: false })
  if (error) return { error: /bucket|not found/i.test(error.message) ? "Photos indisponibles : appliquez la migration update64." : "Envoi de la photo impossible." }
  return { path }
}
const urls = new Map<string, string>(), urlSubs = new Set<() => void>()
/** URL signée (1 h) mise en cache ; déclenche un rendu quand elle arrive. */
export function photoUrl(path: string | null | undefined): string | null {
  if (!path) return null
  if (urls.has(path)) return urls.get(path) || null
  urls.set(path, "")
  void supabase.storage.from("equipe").createSignedUrl(path, 3600).then(({ data }) => { if (data?.signedUrl) { urls.set(path, data.signedUrl); urlSubs.forEach(f => f()) } })
  return null
}
let urlV = 0
urlSubs.add(() => { urlV++ })
export const usePhotoTick = () => useSyncExternalStore(f => { urlSubs.add(f); return () => { urlSubs.delete(f) } }, () => urlV, () => urlV)

export const teamOf = (chantierId: string, s = state) => s.links.filter(x => x.chantier_id === chantierId).map(x => s.employes.find(e => e.id === x.employe_id)).filter(Boolean) as Employe[]
export const empName = (e: Employe) => `${e.first_name}${e.last_name ? " " + e.last_name : ""}`
export const empShort = (e: Employe) => `${e.first_name}${e.last_name ? " " + e.last_name[0] + "." : ""}`

/* Demande de création venant d'ailleurs (bouton « + » de la barre) : la page Chantiers l'ouvre en arrivant. */
let pendingNew = false
export const requestNewChantier = () => { pendingNew = true; dispatchEvent(new Event("akno-chantier-new")) }
export const takeNewRequest = () => { const p = pendingNew; pendingNew = false; return p }
/* update65 · Ouvrir la fiche d'un chantier depuis ailleurs (fiche membre, fiche client). */
let pendingOpen: string | null = null
export const requestOpenChantier = (id: string) => { pendingOpen = id; dispatchEvent(new Event("akno-chantier-open")) }
export const takeOpenRequest = () => { const p = pendingOpen; pendingOpen = null; return p }

/* passe 2 · Photos de chantier : bucket privé « equipe » existant (politique {uid}/…), dossier {uid}/chantiers/{id}/.
   Aucune migration nécessaire ; la liste est lue depuis le stockage. */
export type ChPhoto = { path: string; at: string }
export async function listChantierPhotos(id: string): Promise<ChPhoto[]> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return []
  const dir = `${user.id}/chantiers/${id}`
  const { data, error } = await supabase.storage.from("equipe").list(dir, { limit: 200, sortBy: { column: "created_at", order: "desc" } })
  if (error || !Array.isArray(data)) return []
  return data.filter(f => /\.jpe?g$/i.test(f.name)).map(f => ({ path: `${dir}/${f.name}`, at: String(f.created_at || f.updated_at || "") }))
}
export async function uploadChantierPhoto(id: string, file: File): Promise<{ path?: string; error?: string }> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "Session expirée." }
  if (!/^image\//.test(file.type)) return { error: "Choisissez une image." }
  let blob: Blob = file
  try {
    const bmp = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height))
    const cv = document.createElement("canvas"); cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k)
    cv.getContext("2d")!.drawImage(bmp, 0, 0, cv.width, cv.height)
    blob = await new Promise<Blob>((res, rej) => cv.toBlob(b => b ? res(b) : rej(new Error("toBlob")), "image/jpeg", .82))
  } catch { /* image d'origine */ }
  const path = `${user.id}/chantiers/${id}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.jpg`
  const { error } = await supabase.storage.from("equipe").upload(path, blob, { contentType: "image/jpeg", upsert: false })
  if (error) return { error: /bucket|not found/i.test(error.message) ? "Photos indisponibles : appliquez la migration update64." : "Envoi de la photo impossible." }
  return { path }
}
