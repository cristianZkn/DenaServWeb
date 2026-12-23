"use client";

import { useCallback, useEffect, useState } from "react";
import type { EstadoGrafico } from "@/components/graficos";

export type EstadoCarga = "cargando" | "refrescando" | "listo" | "error";
type Estado<T> = { datos: T | null; estado: EstadoCarga; error: string; cargas: number };

/** GET con cancelación: al cambiar `url` aborta la petición anterior. */
export function useCarga<T>(url: string | null) {
  const [s, setS] = useState<Estado<T>>({ datos: null, estado: "cargando", error: "", cargas: 0 });
  const [intento, setIntento] = useState(0);
  useEffect(() => {
    if (!url) return;
    const ac = new AbortController();
    void Promise.resolve().then(async () => {
      if (ac.signal.aborted) return;
      setS((p) => ({ ...p, estado: p.datos ? "refrescando" : "cargando", error: "" }));
      try {
        const r = await fetch(url, { signal: ac.signal });
        const cuerpo = await r.json().catch(() => null);
        if (ac.signal.aborted) return;
        if (r.ok) setS((p) => ({ datos: cuerpo as T, estado: "listo", error: "", cargas: p.cargas + 1 }));
        else setS((p) => ({ ...p, estado: "error", error: cuerpo?.message || "No se pudo cargar." }));
      } catch {
        if (!ac.signal.aborted) setS((p) => ({ ...p, estado: "error", error: "No hay conexión con el servidor." }));
      }
    });
    return () => ac.abort();
  }, [url, intento]);
  const recargar = useCallback(() => setIntento((n) => n + 1), []);
  return { ...s, recargar };
}

/** Estado del marco `Grafico`: "vacio" cuando cargó pero no hay datos. */
export const estadoGrafico = (e: EstadoCarga, vacio: boolean): EstadoGrafico => ((e === "listo" || e === "refrescando") && vacio ? "vacio" : e);

/** Indicador del período con su valor en el período anterior de igual largo y qué hacer si empeora. */
export interface Indicador {
  clave: string; nombre: string; valor: number; anterior: number; unidad: "n" | "%" | "$"; sube_es_mejor: boolean;
  formula: string; pregunta: string; decision: string;
}
export interface Analisis {
  desde: string; hasta: string; indicadores: Indicador[];
  mensual: { mes: string; cotizaciones: number; neto: number; cobrado: number }[];
  por_estado: { estado: string; etiqueta: string; cotizaciones: number; neto: number }[];
}

/** Año del periodo (para /cotizaciones/estadisticas/?anio). */
export const anioDe = (desde: string) => Number(desde.slice(0, 4));
