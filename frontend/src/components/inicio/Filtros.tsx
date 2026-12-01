"use client";

import { useEffect, useId, useMemo, useState } from "react";

function useDebounce<T>(v: T, ms: number) {
  const [d, setD] = useState(v);
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return d;
}

const fuera = (s: string) => s !== "" && !(Number.isFinite(Number(s)) && Number(s) >= 0 && Number(s) <= 100);

/** Filtros locales de un gráfico: nombre (cliente o código, 300 ms) y avance de obra en %. `qs` es null si el rango es inválido (no se pide nada). */
export function useFiltros(onCambio?: () => void) {
  const [nombre, setNombreRaw] = useState("");
  const [min, setMinRaw] = useState("");
  const [max, setMaxRaw] = useState("");
  const deb = useDebounce(nombre.trim(), 300);
  const mensaje = fuera(min) || fuera(max) ? "Use valores entre 0 y 100." : min !== "" && max !== "" && Number(min) > Number(max) ? "El mínimo no puede ser mayor que el máximo." : "";
  const qs = useMemo(() => {
    if (mensaje) return null;
    const q = new URLSearchParams();
    if (deb) q.set("buscar", deb);
    if (min !== "") q.set("pct_min", String(Number(min)));
    if (max !== "") q.set("pct_max", String(Number(max)));
    return q.toString();
  }, [mensaje, deb, min, max]);
  const envolver = (f: (v: string) => void) => (v: string) => { f(v); onCambio?.(); };
  return {
    nombre, min, max, mensaje, qs, activo: nombre !== "" || min !== "" || max !== "",
    setNombre: envolver((v) => setNombreRaw(v.slice(0, 60))), setMin: envolver(setMinRaw), setMax: envolver(setMaxRaw),
    limpiar: () => { setNombreRaw(""); setMinRaw(""); setMaxRaw(""); onCambio?.(); },
  };
}
export type Filtros = ReturnType<typeof useFiltros>;

const caja = "h-11 md:h-9 min-h-0 rounded-md px-2 text-sm";

/** Fila compacta de filtros de un gráfico. `avance=false` oculta el rango (endpoints que no lo aceptan). */
export function FiltrosGrafico({ f, avance = true }: { f: Filtros; avance?: boolean }) {
  const id = useId();
  const slider = (valor: string, defecto: number, set: (v: string) => void, etiqueta: string) => (
    <input type="range" min={0} max={100} step={5} value={valor === "" || fuera(valor) ? defecto : Number(valor)} aria-label={etiqueta} onChange={(e) => set(e.target.value)} className="!h-5 !min-h-0 !w-20 !border-0 !bg-transparent !p-0 accent-blue-900" />
  );
  return (
    <>
      <label className="text-sm text-slate-600">
        <span className="sr-only">Cliente o código</span>
        <input type="search" value={f.nombre} maxLength={60} onChange={(e) => f.setNombre(e.target.value)} placeholder="Cliente o código" className={`${caja} w-44`} />
      </label>
      {avance && (
        <fieldset className="flex flex-wrap items-center gap-x-2 gap-y-1 border-0 p-0 text-sm text-slate-600">
          <legend className="sr-only">Avance de obra en porcentaje</legend>
          <span aria-hidden>Avance %</span>
          <label htmlFor={`${id}-min`} className="sr-only">Avance mínimo (%)</label>
          <input id={`${id}-min`} type="number" inputMode="numeric" min={0} max={100} placeholder="0" value={f.min} aria-invalid={!!f.mensaje} aria-describedby={f.mensaje ? `${id}-msg` : undefined} onChange={(e) => f.setMin(e.target.value)} className={`${caja} w-16`} />
          {slider(f.min, 0, f.setMin, "Avance mínimo, control deslizante")}
          <span aria-hidden>a</span>
          <label htmlFor={`${id}-max`} className="sr-only">Avance máximo (%)</label>
          <input id={`${id}-max`} type="number" inputMode="numeric" min={0} max={100} placeholder="100" value={f.max} aria-invalid={!!f.mensaje} aria-describedby={f.mensaje ? `${id}-msg` : undefined} onChange={(e) => f.setMax(e.target.value)} className={`${caja} w-16`} />
          {slider(f.max, 100, f.setMax, "Avance máximo, control deslizante")}
        </fieldset>
      )}
      {f.activo && <button type="button" onClick={f.limpiar} className="h-11 md:h-9 min-h-0 rounded-full border border-slate-300 bg-papel px-3 text-sm font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer">Limpiar ×</button>}
      {f.mensaje && <p id={`${id}-msg`} role="alert" className="w-full text-sm text-red-700">{f.mensaje}</p>}
    </>
  );
}
