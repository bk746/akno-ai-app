/* Fiche client / appel style Contacts iOS (clair) : avatar, 4 actions #0A84FF, Détails | Historique, cartes blanches sur #F2F2F7. */
import { type ReactNode, useEffect, useState } from "react"
import { motion } from "motion/react"
import { ChevronRight } from "lucide-react"
import { hapticTap } from "../../lib/haptics"
import { CONTACTS_AVATAR_GRADIENT, initials, type Kind } from "../../lib/clientsCalc"
import { supabase } from "../../lib/supabase"
import { Segmented } from "../nav/IosPage"
import { BackBtn, GlassBtn, PushScroll, TextAction, TextBack } from "./MPage"

export type FAct = { I: any; l: string; href?: string; on?: () => void; ext?: boolean; dis?: boolean }

const ACT_BLUE = "#0A84FF"
const ACT_MUTED = "#8E8E93"

export function ContactsAvatar({ name, size = 96, kind = "particulier" }: { name: string; size?: number; kind?: Kind }) {
  const lab = initials(name)
  return <span aria-hidden className={`flex shrink-0 select-none items-center justify-center font-semibold text-white ${kind === "particulier" ? "rounded-full" : "rounded-[30%]"}`}
    style={{ width: size, height: size, fontSize: Math.round(size * .34), background: CONTACTS_AVATAR_GRADIENT }}>{lab}</span>
}

function ActBtnDark({ a }: { a: FAct }) {
  const on = !a.dis && (!!a.href || !!a.on)
  const main = a.l === "Appeler"
  const circle = <span className="flex h-14 w-14 items-center justify-center rounded-full shadow-[inset_0_0_0_.5px_rgba(255,255,255,.08)]" style={{ background: main && on ? "#fff" : "#1C1C1E", color: main && on ? "#000" : "#fff", opacity: on ? 1 : .4 }}><a.I size={22} strokeWidth={1.6} /></span>
  const lab = <span className="text-[13px] font-medium text-[rgba(235,235,245,.6)]">{a.l}</span>
  const cls = "flex w-[76px] flex-col items-center gap-2 [-webkit-tap-highlight-color:transparent]"
  if (a.href && !a.dis) return <motion.a whileTap={{ scale: .9 }} href={a.href} target={a.ext ? "_blank" : undefined} rel={a.ext ? "noreferrer" : undefined} onClick={() => { void hapticTap(); a.on?.() }} className={cls} aria-label={a.l}>{circle}{lab}</motion.a>
  return <motion.button type="button" whileTap={{ scale: .9 }} disabled={a.dis || !a.on} onClick={() => { void hapticTap(); a.on?.() }} className={cls} aria-label={a.l}>{circle}{lab}</motion.button>
}

function ActBtn({ a }: { a: FAct }) {
  const on = !a.dis && (!!a.href || !!a.on)
  const inner = <>
    <span className="flex h-7 w-7 items-center justify-center" style={{ color: on ? ACT_BLUE : ACT_MUTED }}><a.I size={22} strokeWidth={1.65} /></span>
    <span className="text-[11px] font-medium leading-3" style={{ color: on ? ACT_BLUE : ACT_MUTED }}>{a.l}</span>
  </>
  const cls = "flex h-14 w-16 flex-col items-center justify-center gap-1 rounded-[12px] bg-[#fff] [-webkit-tap-highlight-color:transparent]"
  if (a.href && !a.dis) return <motion.a whileTap={{ scale: .95 }} href={a.href} target={a.ext ? "_blank" : undefined} rel={a.ext ? "noreferrer" : undefined} onClick={() => { void hapticTap(); a.on?.() }} className={cls} aria-label={a.l}>{inner}</motion.a>
  return <motion.button type="button" whileTap={{ scale: .95 }} disabled={a.dis || !a.on} onClick={() => { void hapticTap(); a.on?.() }} className={`${cls} disabled:opacity-100`} aria-label={a.l}>{inner}</motion.button>
}

function FicheSegmented<T extends string>({ value, items, onPick, label, layoutId }: { value: T; items: [T, ReactNode][]; onPick: (v: T) => void; label: string; layoutId: string }) {
  return <div role="tablist" aria-label={label} className="relative flex h-[32px] w-full rounded-[9px] bg-[rgba(118,118,128,.12)] p-[2px]">
    {items.map(([k, l]) => {
      const on = value === k
      return <button key={k} role="tab" type="button" aria-selected={on} onClick={() => { if (!on) { void hapticTap("select"); onPick(k) } }}
        className={`relative z-[1] min-w-0 flex-1 rounded-[7px] text-[13px] outline-none [-webkit-tap-highlight-color:transparent] ${on ? "font-semibold text-[#000]" : "font-medium text-[rgba(0,0,0,.6)]"}`}>
        {on && <motion.span layoutId={layoutId} aria-hidden className="absolute inset-0 rounded-[7px] bg-[#fff] shadow-[0_3px_8px_rgba(0,0,0,.12),0_3px_1px_rgba(0,0,0,.04)]" transition={{ type: "spring", stiffness: 520, damping: 40, mass: .7 }} />}
        <span className="relative flex items-center justify-center truncate">{l}</span>
      </button>
    })}
  </div>
}

export type Tab = "det" | "hist"
export function FicheShell({ name, sub, status, avatar, acts, tab, onTab, onBack, onEdit, editLabel = "Modifier", children, extraTop, dark }: {
  name: string; sub?: ReactNode; status?: ReactNode; avatar: ReactNode; acts: FAct[]; tab: Tab; onTab: (t: Tab) => void; onBack: () => void; onEdit?: () => void; editLabel?: string
  children: ReactNode; extraTop?: ReactNode; /** fiches sombres (salarié) uniquement */
  dark?: boolean
}) {
  if (dark) {
    const headDark = <div className="relative" style={{ paddingTop: 6 }}>
      <div className="flex flex-col items-center px-4">{avatar}<h1 className="mt-4 max-w-full truncate text-center text-[30px] font-semibold leading-9 tracking-[-0.025em] text-[#fff]">{name}</h1>{sub && <div className="mt-0.5 text-center text-[17px] leading-[22px] text-[rgba(235,235,245,.6)]">{sub}</div>}{status && <div className="mt-1.5 text-center text-[15px] leading-5">{status}</div>}</div>
      <div className="flex justify-between px-6 pt-5">{acts.map(a => <ActBtnDark key={a.l} a={a} />)}</div>{extraTop}
      <div className="px-[72px] pb-6 pt-6"><Segmented label="Détails ou historique" layoutId={`fiche-seg-${name}`} value={tab} onPick={onTab} items={[["det", "Détails"], ["hist", "Historique"]]} /></div>
    </div>
    return <PushScroll dark at={300} title={name} left={<BackBtn on={onBack} dark />} right={onEdit ? <GlassBtn dark on={onEdit}>{editLabel}</GlassBtn> : undefined} head={headDark}><div className="px-4">{children}</div></PushScroll>
  }
  const head = <div className="bg-[#F2F2F7]">
    <div className="flex flex-col items-center px-4 pt-2">
      {avatar}
      <h1 className="mt-3 max-w-full truncate text-center text-[28px] font-semibold leading-[34px] tracking-[-0.02em] text-[#000]">{name}</h1>
      {sub && <div className="mt-0.5 text-center text-[15px] leading-5 text-[#6E6E73]">{sub}</div>}
      {status && <div className="mt-1 text-center text-[15px] leading-5">{status}</div>}
    </div>
    <div className="mt-4 flex justify-center gap-2.5 px-4">{acts.map(a => <ActBtn key={a.l} a={a} />)}</div>
    {extraTop}
    <div className="mt-5 px-5"><FicheSegmented label="Détails ou historique" layoutId={`fiche-seg-${name}`} value={tab} onPick={onTab} items={[["det", "Détails"], ["hist", "Historique"]]} /></div>
  </div>
  return <div className="flex min-h-0 flex-1 flex-col bg-[#F2F2F7]">
    <PushScroll dark={false} at={260} title={name} noFoot left={<TextBack on={onBack} />} right={onEdit ? <TextAction on={onEdit} label={editLabel}>{editLabel}</TextAction> : undefined} head={head}>
      <div className="mt-2 px-5" style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 24px)" }}>{children}</div>
    </PushScroll>
  </div>
}

/* ---- briques sombres (fiche contact) ---- */
export const DBlk = ({ children, className = "" }: { children: ReactNode; className?: string }) => <div className={`mt-4 rounded-[20px] bg-[#1C1C1E] shadow-[inset_0_.5px_0_rgba(255,255,255,.07)] first:mt-0 ${className}`}>{children}</div>
export function DRow({ l, v, href, on, first }: { l: string; v: ReactNode; href?: string; on?: () => void; first?: boolean }) {
  const inner = <><span className="min-w-0 flex-1"><span className="block text-[13px] leading-4 text-[#8E8E93]">{l}</span><span className="mt-px block truncate text-[17px] leading-[22px] text-[#fff]">{v}</span></span><ChevronRight size={18} className="shrink-0 text-[#636366]" /></>
  const cls = `relative flex min-h-14 w-full items-center pl-5 pr-4 text-left ${first ? "" : "before:absolute before:left-5 before:right-0 before:top-0 before:h-[.5px] before:bg-[rgba(255,255,255,.1)]"}`
  return href ? <a href={href} className={cls}>{inner}</a> : <button type="button" onClick={on} className={cls}>{inner}</button>
}

/* ---- briques claires (fiche client / salarié) ---- */
export function KV({ k, v, href, first }: { k: string; v: ReactNode; href?: string; first?: boolean }) {
  const cls = `relative flex min-h-[50px] items-center px-4 text-[17px] active:bg-black/[.03] ${first ? "" : "before:absolute before:left-4 before:right-0 before:top-0 before:h-[.5px] before:bg-[rgba(60,60,67,.16)]"}`
  const valCls = `min-w-0 flex-1 whitespace-pre-line break-words py-2.5 leading-[22px] ${href ? "text-[#0A84FF]" : "text-[#000]"}`
  const inner = <><span className="w-[92px] shrink-0 text-[17px] text-[#000]">{k}</span><span className={valCls}>{v}</span></>
  return href ? <a href={href} className={cls}>{inner}</a> : <div className={cls}>{inner}</div>
}
export const LSec = ({ t, aside, first }: { t: ReactNode; aside?: ReactNode; first?: boolean }) => <div className={`flex items-center justify-between px-0 pb-2 ${first ? "pt-0" : "pt-5"}`}><h2 className="text-[22px] font-semibold leading-7 tracking-[-0.01em] text-[#000]">{t}</h2>{aside}</div>
export const LCard = ({ children, className = "" }: { children: ReactNode; className?: string }) => <div className={`overflow-hidden rounded-[12px] bg-[#fff] shadow-[0_0_0_.5px_rgba(0,0,0,.04)] ${className}`}>{children}</div>
/** ligne de document (devis / facture) d'une fiche : icône, titre, détail, montant + statut */
export function DocLine({ I, t, s, am, st, on, first }: { I: any; t: string; s: ReactNode; am: string; st?: ReactNode; on?: () => void; first?: boolean }) {
  return <button type="button" onClick={() => { void hapticTap(); on?.() }} className={`relative flex min-h-[68px] w-full items-center pl-3 text-left active:bg-black/[.03] ${first ? "" : "before:absolute before:left-[52px] before:right-0 before:top-0 before:h-[.5px] before:bg-[rgba(60,60,67,.16)]"}`}>
    <span className="mr-3 flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[rgba(118,118,128,.12)] text-[#0A84FF]"><I size={18} strokeWidth={1.65} /></span>
    <span className="min-w-0 flex-1"><span className="block truncate text-[17px] font-medium leading-[22px] text-[#000]">{t}</span><span className="block truncate text-[14px] leading-[19px] text-[#6E6E73]">{s}</span></span>
    <span className="flex shrink-0 flex-col items-end gap-0.5 pr-3"><b className="text-[17px] font-semibold leading-[22px] tabular-nums text-[#000]">{am}</b>{st}</span>
  </button>
}
export function CallLine({ t, m, s, first, children }: { t: string; m: string; s?: string; first?: boolean; children?: ReactNode }) {
  return <div className={`relative px-4 py-3.5 ${first ? "" : "before:absolute before:left-4 before:right-0 before:top-0 before:h-[.5px] before:bg-[rgba(60,60,67,.16)]"}`}>
    <div className="flex items-baseline justify-between gap-2"><span className="truncate text-[17px] font-medium leading-[22px] text-[#000]">{t}</span><span className="shrink-0 whitespace-nowrap text-[13px] text-[#6E6E73]">{m}</span></div>
    {s && <p className="mt-1.5 text-[15px] leading-[21px] text-[#3C3C43]">{s}</p>}
    {children}
  </div>
}
/** historique chronologique style Contacts */
export function HistTimeline({ items }: { items: { I: any; t: string; d: string }[] }) {
  return <LCard className="py-0.5">
    {items.map((h, i) => <div key={`${h.t}-${i}`} className={`relative flex min-h-[52px] items-center gap-3 px-4 py-2 ${i ? "before:absolute before:left-[52px] before:right-0 before:top-0 before:h-[.5px] before:bg-[rgba(60,60,67,.16)]" : ""}`}>
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[rgba(118,118,128,.12)] text-[#0A84FF]"><h.I size={16} strokeWidth={1.65} /></span>
      <span className="min-w-0 flex-1"><span className="block truncate text-[17px] leading-[22px] text-[#000]">{h.t}</span><span className="block truncate text-[13px] leading-[18px] text-[#6E6E73]">{h.d}</span></span>
    </div>)}
  </LCard>
}
/** frise d'historique (anciennes fiches sombres) */
export function Timeline({ items, dark }: { items: { t: string; w: string; s?: string; hot?: boolean }[]; dark?: boolean }) {
  return <div className="relative">
    {items.map((h, i) => <div key={i} className="relative flex gap-4 pb-5 last:pb-0">
      {i < items.length - 1 && <span aria-hidden className={`absolute left-[5px] top-4 bottom-0 w-px ${dark ? "bg-[rgba(255,255,255,.14)]" : "bg-[rgba(60,60,67,.18)]"}`} />}
      <span aria-hidden className="relative mt-[7px] h-[11px] w-[11px] shrink-0 rounded-full" style={{ background: h.hot ? (dark ? "#fff" : "#000") : dark ? "#636366" : "#C7C7CC" }} />
      <div className="min-w-0 flex-1"><div className={`text-[17px] leading-[22px] ${dark ? "text-[#fff]" : "text-[#000]"}`}>{h.t}</div><div className={`text-[13px] leading-[18px] ${dark ? "text-[#8E8E93]" : "text-[#6E6E73]"}`}>{h.w}{h.s ? ` · ${h.s}` : ""}</div></div>
    </div>)}
  </div>
}

/* factures d'un client (lecture RLS, même requête que ClientFactures) */
export type CFact = { id: string; numero: string | null; type: string; statut: string; total_ttc: number; acompte_deduit: number | null; date_emission: string | null; date_echeance: string | null; objet?: string | null }
export function useClientFactures(name: string) {
  const [rows, setRows] = useState<CFact[] | null>(null)
  useEffect(() => {
    let on = true
    void supabase.from("factures").select("id, numero, type, statut, total_ttc, acompte_deduit, date_emission, date_echeance, objet").ilike("client_nom", name.replace(/[%_]/g, "")).order("created_at", { ascending: false }).limit(100)
      .then(({ data }) => { if (on) setRows((data || []) as CFact[]) }, () => { if (on) setRows([]) })
    return () => { on = false }
  }, [name])
  return rows
}

/* « Modifier » depuis une fiche client : ouvre le formulaire complet de la page Clients */
let editReq: string | null = null
export const requestEditClient = (name: string) => { editReq = name; try { dispatchEvent(new Event("akno-client-edit")) } catch { /* */ } }
export const takeEditClient = () => { const n = editReq; editReq = null; return n }