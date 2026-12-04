"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

/** Media query reactiva; false en servidor y primer dibujo (sin desajuste de hidratación). */
export function useMediaQuery(q: string) {
  const sub = useCallback((cb: () => void) => {
    const m = window.matchMedia(q);
    m.addEventListener("change", cb);
    return () => m.removeEventListener("change", cb);
  }, [q]);
  return useSyncExternalStore(sub, () => window.matchMedia(q).matches, () => false);
}

/** true bajo 640px: los llamadores cambian Barras a horizontal. */
export const useMovil = () => useMediaQuery("(max-width: 639px)");
/** true si la persona pidió reducir las animaciones en su sistema. */
export const useSinMovimiento = () => useMediaQuery("(prefers-reduced-motion: reduce)");

/** Ancho del contenedor en px (0 hasta medir). */
export function useAncho<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [ancho, setAncho] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setAncho(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, ancho] as const;
}

/** false en servidor y en la hidratación; true después: los gráficos solo se dibujan en cliente. */
export const useMontadoGrafico = () => useSyncExternalStore(() => () => {}, () => true, () => false);
