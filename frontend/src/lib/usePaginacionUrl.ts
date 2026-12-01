"use client";

import { useCallback } from "react";
import { useParamsUrl } from "@/lib/useParamsUrl";

const OPCIONES = [10, 20, 50, 100];

/** Página y filas por página guardadas en la URL (`pagina`, `por_pagina`). Valores inválidos caen al predeterminado. Requiere un <Suspense> arriba. */
export function usePaginacionUrl(opciones: number[] = OPCIONES, porPaginaInicial: number = opciones[0]) {
  const { params, escribir } = useParamsUrl();

  const entero = (v: string | null) => (v && /^\d+$/.test(v) && Number(v) > 0 ? Number(v) : null);
  const pagina = entero(params.get("pagina")) ?? 1;
  const pp = entero(params.get("por_pagina"));
  const porPagina = pp && opciones.includes(pp) ? pp : porPaginaInicial;

  const setPagina = useCallback((p: number) => escribir({ pagina: p > 1 ? String(Math.floor(p)) : null }), [escribir]);
  const setPorPagina = useCallback((n: number) => escribir({ por_pagina: opciones.includes(n) && n !== porPaginaInicial ? String(n) : null, pagina: null }), [escribir, opciones, porPaginaInicial]);

  return { pagina, porPagina, setPagina, setPorPagina };
}
