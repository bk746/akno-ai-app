/* Conteneur de défilement natif iOS (un seul scroll par écran, pas de smooth global). */
import { forwardRef, useEffect, type HTMLAttributes, type RefObject } from "react"

export type IosScrollProps = HTMLAttributes<HTMLDivElement> & {
  /** padding scroll clavier (data-kb-scroll) */
  kb?: boolean
  /** réserve bas barre d’onglets (data-page-scroll) */
  page?: boolean
  flex?: boolean
}

export const IosScroll = forwardRef<HTMLDivElement, IosScrollProps>(function IosScroll(
  { className = "", kb, page, flex = true, style, children, ...rest },
  ref,
) {
  return (
    <div
      ref={ref}
      data-ios-scroll
      {...(kb ? { "data-kb-scroll": true } : {})}
      {...(page ? { "data-page-scroll": true } : {})}
      className={`ios-scroll ${flex ? "min-h-0 flex-1 flex-col" : ""} ${className}`.trim()}
      style={style}
      {...rest}
    >
      {children}
    </div>
  )
})

/** Pilote data-compact sur une barre via IntersectionObserver (pas de onScroll). */
export function useIosScrollCompact({
  scrollRef,
  sentinelRef,
  headerRef,
  rootMargin = "0px 0px -8px 0px",
}: {
  scrollRef: RefObject<HTMLElement | null>
  sentinelRef: RefObject<HTMLElement | null>
  headerRef: RefObject<HTMLElement | null>
  rootMargin?: string
}) {
  useEffect(() => {
    const root = scrollRef.current, sent = sentinelRef.current, head = headerRef.current
    if (!root || !sent || !head) return
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) head.removeAttribute("data-compact")
      else head.setAttribute("data-compact", "true")
    }, { root, threshold: 0, rootMargin })
    io.observe(sent)
    return () => io.disconnect()
  }, [scrollRef, sentinelRef, headerRef, rootMargin])
}