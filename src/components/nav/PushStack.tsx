/* update67 · Pile « push » façon iOS pour les fiches de détail (client, membre…).
   La liste reste montée dessous : −30 % et assombrissement léger (10 %) ; la fiche arrive de la droite.
   Chaque couche a son propre défilement : aucune remise à zéro, aucun saut. */
import { forwardRef, type ReactNode } from "react"
import { AnimatePresence, motion, useReducedMotion } from "motion/react"
import { PUSH_LAYER } from "../../lib/motion"
import { IosScroll } from "./IosScroll"

type Props = { base: ReactNode; top: ReactNode | null; topKey?: string; padTop: string | number; padBottom: string | number; inner?: string }

const BASE_SHIFT = "-30%"

export const PushStack = forwardRef<HTMLDivElement, Props>(function PushStack({ base, top, topKey, padTop, padBottom, inner = "" }, ref) {
  const reduce = useReducedMotion(), open = !!top
  const layer = "absolute inset-0 overflow-hidden"
  const pad = (n: ReactNode) => <div style={{ paddingTop: padTop, paddingBottom: padBottom }}><div className={`relative mx-auto w-full px-4 ${inner}`}>{n}</div></div>
  const t = reduce ? { duration: .2 } : PUSH_LAYER
  return <div className="relative min-h-0 flex-1 overflow-hidden">
    <motion.div ref={ref} className={layer} aria-hidden={open || undefined} inert={open || undefined}
      initial={false} animate={reduce ? { opacity: open ? .85 : 1 } : { x: open ? BASE_SHIFT : "0%" }} transition={t}
      style={{ willChange: reduce ? "opacity" : "transform" }}>
      <IosScroll className="h-full" flex={false}>{pad(base)}</IosScroll>
    </motion.div>
    <motion.div aria-hidden className="pointer-events-none absolute inset-0 bg-black" initial={false} animate={{ opacity: open && !reduce ? .1 : 0 }} transition={t} />
    <AnimatePresence initial={false}>
      {top && <motion.div key={topKey || "top"} className={`${layer} bg-black shadow-[-16px_0_40px_-8px_rgba(0,0,0,.75)]`}
        initial={reduce ? { opacity: 0 } : { x: "100%" }} animate={reduce ? { opacity: 1 } : { x: "0%" }} exit={reduce ? { opacity: 0 } : { x: "100%" }} transition={t}
        style={{ willChange: reduce ? "opacity" : "transform" }}>
        <IosScroll className="h-full" flex={false}>{pad(top)}</IosScroll>
      </motion.div>}
    </AnimatePresence>
  </div>
})