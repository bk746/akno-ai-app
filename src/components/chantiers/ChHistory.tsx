/* Historique des chantiers · page poussée iOS : fond blanc, retour « Chantiers », recherche, segments, liste par mois. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { motion } from "motion/react"
import { ChevronLeft, HardHat, Plus, Search, X } from "lucide-react"
import { IosScroll, useIosScrollCompact } from "../nav/IosScroll"
import { IosPush, usePushClose } from "../nav/IosPush"
import { eurM } from "../m/DocRow"
import { effectiveStatus, type ChStatus } from "../../lib/chantierCalc"
import { listChantierPhotos, photoUrl, usePhotoTick, type Chantier } from "../../lib/chantiers"
import { hapticTap } from "../../lib/haptics"

const SEG: [ChStatus, string][] = [["in_progress", "En cours"], ["upcoming", "À venir"], ["done", "Terminés"]]
const MONTHS = ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"]
const dn = (d?: string | null) => d ? new Date(d + "T12:00:00") : null
const range = (c: Chantier) => {
  const a = dn(c.start_date), b = dn(c.end_date)
  if (!a) return ""
  const m = (x: Date) => x.toLocaleDateString("fr-FR", { month: "short" })
  if (!b || +a === +b) return `${a.getDate()} ${m(a)}`
  return a.getMonth() === b.getMonth() ? `${a.getDate()} – ${b.getDate()} ${m(b)}` : `${a.getDate()} ${m(a)} – ${b.getDate()} ${m(b)}`
}
const ST_C: Record<ChStatus, string> = { in_progress: "#34C759", upcoming: "#FF9F0A", done: "#8E8E93" }
const ST_L: Record<ChStatus, string> = { in_progress: "En cours", upcoming: "À venir", done: "Terminé" }
const thumbCache = new Map<string, string | null>()

function Thumb({ id }: { id: string }) {
  usePhotoTick()
  const [p, setP] = useState<string | null | undefined>(thumbCache.get(id))
  useEffect(() => {
    if (thumbCache.has(id)) return
    let on = true
    void listChantierPhotos(id).then(x => {
      const v = x[x.length - 1]?.path || null
      thumbCache.set(id, v)
      if (on) setP(v)
    })
    return () => { on = false }
  }, [id])
  const u = p ? photoUrl(p) : null
  return <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-[12px] bg-[#E5E5EA] text-[#8E8E93]">{u ? <img src={u} alt="" className="h-full w-full object-cover" draggable={false} /> : <HardHat size={20} strokeWidth={1.6} />}</span>
}

function LightSegmented<T extends string>({ value, items, onPick, label, layoutId }: { value: T; items: [T, ReactNode][]; onPick: (v: T) => void; label: string; layoutId: string }) {
  return <div role="tablist" aria-label={label} className="relative flex h-[32px] w-full overflow-hidden rounded-[9px] bg-[rgba(118,118,128,.12)] p-[2px]">
    {items.map(([k, l]) => {
      const on = value === k
      return <button key={k} role="tab" type="button" aria-selected={on} onClick={() => { if (!on) { void hapticTap("select"); onPick(k) } }}
        className={`relative z-[1] min-h-[28px] min-w-0 flex-1 rounded-[7px] text-[13px] leading-4 outline-none [-webkit-tap-highlight-color:transparent] ${on ? "font-semibold text-[#000]" : "font-medium text-[rgba(60,60,67,.6)]"}`}>
        {on && <motion.span layoutId={layoutId} aria-hidden className="absolute inset-0 rounded-[7px] bg-[#fff] shadow-[0_3px_8px_rgba(0,0,0,.12),0_3px_1px_rgba(0,0,0,.04)]" transition={{ type: "spring", stiffness: 520, damping: 40, mass: .7 }} />}
        <span className="relative flex h-full items-center justify-center gap-1 px-1">{l}</span>
      </button>
    })}
  </div>
}

function ChHistoryInner({ rows, onPick, onClose, onNew, amount }: { rows: Chantier[]; onPick: (id: string) => void; onClose: () => void; onNew?: () => void; amount?: (c: Chantier) => number | null }) {
  const dismiss = usePushClose(onClose)
  const [seg, setSeg] = useState<ChStatus>("in_progress"), [q, setQ] = useState("")
  const scrollRef = useRef<HTMLDivElement>(null)
  const sentinelRef = useRef<HTMLDivElement>(null)
  const headRef = useRef<HTMLDivElement>(null)
  useIosScrollCompact({ scrollRef, sentinelRef, headerRef: headRef, rootMargin: "0px 0px -8px 0px" })

  const groups = useMemo(() => {
    const n = q.trim().toLowerCase()
    const xs = rows.filter(c => effectiveStatus(c) === seg && (!n || `${c.title} ${c.client_nom || ""} ${c.address || ""}`.toLowerCase().includes(n)))
      .sort((a, b) => seg === "upcoming" ? String(a.start_date || "9").localeCompare(String(b.start_date || "9")) : String(b.end_date || b.start_date || "").localeCompare(String(a.end_date || a.start_date || "")))
    const m = new Map<string, Chantier[]>()
    for (const c of xs) {
      const d = (seg === "upcoming" ? c.start_date : c.end_date || c.start_date) || c.created_at?.slice(0, 10) || ""
      const k = d ? `${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}` : "Sans date"
      m.set(k, [...(m.get(k) || []), c])
    }
    return [...m.entries()]
  }, [rows, seg, q])

  const total = useMemo(() => groups.reduce((a, [, xs]) => a + xs.length, 0), [groups])

  return <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden bg-[#fff] text-[#000]">
    <div ref={headRef} data-ios-scroll-header className="sticky top-0 z-20 shrink-0 bg-[#fff]" style={{ paddingTop: "max(calc(var(--sat) - 5px), 6px)" }}>
      <div data-scroll-bar aria-hidden className="pointer-events-none absolute inset-0 border-b border-[rgba(60,60,67,.12)] bg-[rgba(255,255,255,.92)] backdrop-blur-[20px]" />
      <div className="relative flex min-h-11 items-center justify-between px-2">
        <motion.button type="button" aria-label="Retour à la carte des chantiers" whileTap={{ scale: .96 }} onClick={() => { void hapticTap(); dismiss() }}
          className="flex h-11 min-w-0 items-center gap-0.5 pl-1 pr-2 text-[#0A84FF] [-webkit-tap-highlight-color:transparent]">
          <ChevronLeft size={26} strokeWidth={2.2} className="-ml-0.5 shrink-0" />
          <span className="text-[17px] leading-[22px]">Chantiers</span>
        </motion.button>
        {onNew && <motion.button type="button" aria-label="Nouveau chantier" whileTap={{ scale: .9 }} onClick={() => { void hapticTap(); onNew() }}
          className="flex h-11 w-11 items-center justify-center text-[#0A84FF] [-webkit-tap-highlight-color:transparent]"><Plus size={26} strokeWidth={2.2} /></motion.button>}
      </div>
      <div className="relative px-4 pb-3 pt-1">
        <h1 className="ios-large-title text-[34px] font-bold leading-[41px] tracking-[-0.03em] text-[#000]">Historique</h1>
        <label className="mt-2 flex h-9 items-center gap-1.5 rounded-[10px] bg-[rgba(118,118,128,.12)] px-2.5 text-[#8E8E93]">
          <Search size={17} strokeWidth={2} />
          <input type="search" enterKeyHint="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Rechercher" aria-label="Rechercher un chantier" className="h-full min-w-0 flex-1 bg-transparent text-[17px] text-[#000] outline-none placeholder:text-[#8E8E93]" />
          {q && <button type="button" aria-label="Effacer" onClick={() => setQ("")} className="text-[#8E8E93]"><X size={16} /></button>}
        </label>
        <div className="mt-3">
          <LightSegmented label="Statut des chantiers" layoutId="ch-hist-seg" value={seg} onPick={setSeg} items={SEG} />
        </div>
      </div>
    </div>
    <IosScroll ref={scrollRef} page className="min-h-0 flex-1 overflow-x-hidden">
      <div ref={sentinelRef} data-ios-scroll-sentinel aria-hidden />
      {!groups.length
        ? <p className="px-4 py-12 text-center text-[15px] leading-[21px] text-[#6E6E73]">{q ? `Aucun résultat pour « ${q} »` : `Aucun chantier ${SEG.find(x => x[0] === seg)![1].toLowerCase()}.`}</p>
        : groups.map(([month, xs]) => <section key={month}>
          <div className="sticky top-0 z-10 bg-[#fff] px-4 py-1.5 text-[13px] font-semibold uppercase tracking-wide text-[#6E6E73] shadow-[inset_0_-0.5px_0_rgba(60,60,67,.12)]">{month}</div>
          {xs.map((c, i) => {
            const st = effectiveStatus(c), am = amount?.(c)
            return <div key={c.id} className="ios-list-row relative max-w-full overflow-hidden">
              <button type="button" onClick={() => { void hapticTap(); onPick(c.id) }} className="flex max-w-full min-h-[68px] w-full min-w-0 items-center gap-3 overflow-hidden px-4 py-2 text-left active:bg-black/[.04] [-webkit-tap-highlight-color:transparent]">
                <Thumb id={c.id} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[17px] font-normal leading-[22px] text-[#000]">{c.title}</span>
                  <span className="block truncate text-[14px] leading-[19px] text-[#6E6E73]">{[c.client_nom, range(c)].filter(Boolean).join(" · ")}</span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1">
                  {am != null && am > 0 ? <b className="text-[17px] font-semibold tabular-nums text-[#000]">{eurM(am)}</b> : null}
                  <span className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold leading-[14px]" style={{ color: ST_C[st], background: `${ST_C[st]}1A` }}>
                    <span className="h-[6px] w-[6px] rounded-full" style={{ background: ST_C[st] }} />{ST_L[st]}
                  </span>
                </span>
              </button>
              {i < xs.length - 1 && <span aria-hidden className="absolute bottom-0 left-[76px] right-0 h-[.5px] bg-[rgba(60,60,67,.16)]" />}
            </div>
          })}
        </section>)}
      {total > 0 && <p className="py-8 text-center text-[15px] text-[#6E6E73]">{total} chantier{total > 1 ? "s" : ""}</p>}
      <div aria-hidden style={{ height: "max(24px, var(--sab))" }} />
    </IosScroll>
  </div>
}

export default function ChHistory(props: { rows: Chantier[]; onPick: (id: string) => void; onClose: () => void; onNew?: () => void; amount?: (c: Chantier) => number | null }) {
  return <IosPush label="Historique des chantiers" onClose={props.onClose} bg="#fff"><ChHistoryInner {...props} /></IosPush>
}