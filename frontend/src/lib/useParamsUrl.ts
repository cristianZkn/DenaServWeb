"use client";

import { useCallback } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

/** Lee y escribe parámetros de la URL (null borra). Lee la URL vigente al escribir, así varios controles no se pisan. Requiere un <Suspense> arriba. */
export function useParamsUrl() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const escribir = useCallback((cambios: Record<string, string | null>) => {
    const q = new URLSearchParams(window.location.search);
    Object.entries(cambios).forEach(([k, v]) => (v === null ? q.delete(k) : q.set(k, v)));
    const s = q.toString();
    router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false });
  }, [pathname, router]);
  return { params, escribir };
}
