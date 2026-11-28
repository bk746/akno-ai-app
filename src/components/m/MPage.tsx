/* Refonte iOS passe 2 · briques des écrans poussés (fiches, listes complètes) d'après les maquettes :
   - BackBtn : rond de 44 pt en verre clair (maquettes Clients, fiche client, Réglages) ou sombre (fiche contact).
   - Push / IosPush : voir ../nav/IosPush.tsx (transition + masquage barre d'onglets).
   - MHead : barre compacte (titre + sous-titre centrés) qui apparaît au défilement des fiches. */
import { useContext, useEffect, useRef, type ReactNode } from "react"
import { motion } from "motion/react"
import { ChevronLeft } from "lucide-react"
import { hapticTap } from "../../lib/haptics"
import { PushCloseCtx, IosPush, PushLayer, usePushClose } from "../nav/IosPush"
import { IosScroll, useIosScrollCompact } from "../nav/IosScroll"

export { IosPush, PushLayer, usePushClose }

export function BackBtn({ on, dark, label = "Retour", className = "" }: { on: () => void; dark?: boolean; label?: string; className?: string }) {
  const dismiss = useContext(PushCloseCtx)
  return <motion.button type="button" aria-label={label} whileTap={{ scale: .9 }} onClick={() => { void hapticTap(); (dismiss || on)() }}
    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full [-webkit-tap-highlight-color:transparent] ${dark ? "ak-nb text-[#fff]" : "ak-caps text-[#000]"} ${className}`}>
    <ChevronLeft size={22} strokeWidth={2} className="-ml-0.5" />
  </motion.button>
}
/** Retour texte bleu (fiche Contacts), sans capsule. */
export function TextBack({ on, label = "Retour" }: { on: () => void; label?: string }) {
  const dismiss = useContext(PushCloseCtx)
  return <motion.button type="button" aria-label={label} whileTap={{ scale: .95 }} onClick={() => { void hapticTap(); (dismiss || on)() }}
    className="flex h-11 min-w-11 items-center justify-start pl-0.5 text-[#0A84FF] [-webkit-tap-highlight-color:transparent]">
    <ChevronLeft size={24} strokeWidth={2.25} className="-ml-0.5" />
  </motion.button>
}
/** Action texte bleue (« Modifier »), sans capsule. */
export function TextAction({ children, on, label }: { children: ReactNode; on: () => void; label?: string }) {
  return <motion.button type="button" aria-label={label} whileTap={{ scale: .95 }} onClick={() => { void hapticTap(); on() }}
    className="flex h-11 shrink-0 items-center px-2 text-[17px] font-normal text-[#0A84FF] [-webkit-tap-highlight-color:transparent]">{children}</motion.button>
}

/** bouton texte en verre (« Modifier », « Terminé ») */
export function GlassBtn({ children, on, dark, label }: { children: ReactNode; on: () => void; dark?: boolean; label?: string }) {
  return <motion.button type="button" aria-label={label} whileTap={{ scale: .94 }} onClick={() => { void hapticTap(); on() }}
    className={`flex h-11 shrink-0 items-center rounded-[22px] px-5 text-[17px] font-medium [-webkit-tap-highlight-color:transparent] ${dark ? "ak-nb text-[#fff]" : "ak-caps text-[#000]"}`}>{children}</motion.button>
}

/** marque la barre d'onglets en verre sombre tant qu'un écran sombre est affiché (ex. fiche salarié sombre) */
export function useDarkNav(on: boolean) {
  useEffect(() => {
    if (!on) return
    const el = document.documentElement; el.classList.add("nav-dark")
    return () => { el.classList.remove("nav-dark") }
  }, [on])
}

/** zone qui défile d'un écran poussé, avec barre compacte (titre centré) qui apparaît après `at` points */
export function PushScroll({ children, head, at = 160, dark, left, right, right2, title, sub, padTop, noFoot, overlay }: { overlay?: boolean; padTop?: string; noFoot?: boolean; children: ReactNode; head?: ReactNode; at?: number; dark?: boolean; left?: ReactNode; right?: ReactNode; right2?: ReactNode; title?: ReactNode; sub?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const sentinelRef = useRef<HTMLDivElement>(null)
  const headBarRef = useRef<HTMLDivElement>(null)
  useIosScrollCompact({ scrollRef: ref, sentinelRef, headerRef: headBarRef, rootMargin: "0px 0px -8px 0px" })
  const light = dark === false
  return <div className="relative flex min-h-0 flex-1 flex-col">
    <div ref={headBarRef} data-ios-scroll-header className={`${overlay ? "absolute inset-x-0" : "sticky"} top-0 z-[60] shrink-0 pointer-events-none`} style={{ paddingTop: padTop || (dark ? "max(calc(var(--sat) + 5px), 6px)" : "max(calc(var(--sat) + 2px), 8px)") }}>
      {light && <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 bg-[rgba(255,255,255,.8)] backdrop-blur-[20px] backdrop-saturate-150" style={{ height: "env(safe-area-inset-top, var(--sat, 0px))" }} />}
      <div data-scroll-bar aria-hidden className={`absolute inset-0 ${light ? "border-b border-[rgba(60,60,67,.12)] bg-[rgba(255,255,255,.8)] backdrop-blur-[20px] backdrop-saturate-150" : "bg-[rgba(10,10,12,.72)] backdrop-blur-[20px] backdrop-saturate-150"}`} />
      <div className={`relative flex h-[52px] items-center justify-between pb-1 ${dark ? "px-5" : "px-3"}`}>
        <span className="pointer-events-auto">{left}</span>
        {title && <div data-inline-title className="absolute inset-x-20 text-center"><div className={`truncate text-[17px] font-semibold leading-[22px] ${light ? "text-[#000]" : "text-[#fff]"}`}>{title}</div>{sub && <div className={`truncate text-[13px] leading-4 ${light ? "text-[#6E6E73]" : "text-[rgba(235,235,245,.6)]"}`}>{sub}</div>}</div>}
        {right2 ? <span className="relative pointer-events-auto">
          <span className="push-when-top">{right}</span>
          <span className="push-when-compact absolute right-0 top-1/2 -translate-y-1/2">{right2}</span>
        </span> : <span className="pointer-events-auto">{right}</span>}
      </div>
    </div>
    <IosScroll ref={ref} page style={overlay ? { paddingTop: "calc(max(calc(var(--sat) + 5px), 6px) + 52px)" } : undefined}>
      {overlay ? <><div aria-hidden className="relative h-0"><div ref={sentinelRef} data-ios-scroll-sentinel className="absolute inset-x-0" style={{ top: overlay ? "calc(-1 * (max(calc(var(--sat) + 5px), 6px) + 44px))" : Math.max(0, at - 48), height: 1 }} /></div>{head}</> : <>{head}<div aria-hidden className="relative h-0"><div ref={sentinelRef} data-ios-scroll-sentinel className="absolute inset-x-0" style={{ top: overlay ? "calc(-1 * (max(calc(var(--sat) + 5px), 6px) + 44px))" : Math.max(0, at - 48), height: 1 }} /></div></>}
      {children}
      {!noFoot && <div aria-hidden style={{ height: "var(--page-bottom)" }} />}
    </IosScroll>
  </div>
}

/** liste complète (Tous les devis / Toutes les factures) : page blanche poussée */
export function MListPage({ title, onBack, children }: { title: string; onBack: () => void; children: ReactNode }) {
  return <div data-doc-list className="flex min-h-0 flex-1 flex-col bg-[#000]">
    <div className="flex shrink-0 items-center gap-3 px-3 pb-3" style={{ paddingTop: "max(calc(var(--sat) - 7px), 6px)" }}>
      <BackBtn on={onBack} />
      <h1 className="min-w-0 flex-1 truncate text-[22px] font-semibold leading-7 tracking-[-0.01em] text-[#fff]">{title}</h1>
    </div>
    <IosScroll page className="ak-sheet akno-light px-4 pt-2">
      <div aria-hidden className="ak-grab mb-2" />
      {children}
      <div aria-hidden style={{ height: "var(--page-bottom)" }} />
    </IosScroll>
  </div>
}

/** titre de section des feuilles blanches des fiches (22 pt, maquettes « Coordonnées », « Chantier »…) */
export const SecT = ({ t, aside, className = "" }: { t: ReactNode; aside?: ReactNode; className?: string }) =>
  <div className={`flex items-center justify-between px-1 pb-2.5 pt-7 ${className}`}><h2 className="text-[22px] font-semibold leading-7 tracking-[-0.01em] text-[#000]">{t}</h2>{aside}</div>
/** carte grise groupée (#F2F2F7, coins 20) */
export const Grp = ({ children, className = "" }: { children: ReactNode; className?: string }) => <div className={`overflow-hidden rounded-[20px] bg-[#F2F2F7] ${className}`}>{children}</div>