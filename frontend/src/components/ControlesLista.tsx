"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ReglaNivel } from "@/components/Cargando";
import Icono from "@/components/Icono";
import { useParamsUrl } from "@/lib/useParamsUrl";

/** Búsqueda de texto guardada en la URL (`q`) con 300 ms de espera; reinicia la página. */
export function CampoBusqueda({ etiqueta, placeholder, id = "buscar" }: { etiqueta: string; placeholder: string; id?: string }) {
  const { params, escribir } = useParamsUrl();
  const q = params.get("q") ?? "";
  const [texto, setTexto] = useState(q);
  useEffect(() => {
    if (texto.trim() === q) return;
    const t = setTimeout(() => escribir({ q: texto.trim() || null, pagina: null }), 300);
    return () => clearTimeout(t);
  }, [texto, q, escribir]);
  return (
    <div className="min-w-0 flex-1 sm:max-w-sm">
      <label htmlFor={id} className="mb-1 block text-sm font-semibold text-slate-700">{etiqueta}</label>
      <div className="relative">
        <Icono nombre="buscar" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
        <input id={id} type="search" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder={placeholder} className="!pl-9" />
      </div>
    </div>
  );
}

/** Grupo de botones excluyentes (estado, categoría…). El activo va subrayado y marcado con aria-pressed, no solo por color. */
export function FiltroSegmentado<T extends string>({ etiqueta, opciones, valor, onChange }: {
  etiqueta: string; opciones: { k: T; t: string; n?: number }[]; valor: T; onChange: (k: T) => void;
}) {
  return (
    <div role="group" aria-label={etiqueta} className="flex flex-wrap items-center gap-x-1 gap-y-1">
      <span className="mr-1 text-sm font-semibold text-slate-700">{etiqueta}</span>
      {opciones.map((o) => {
        const on = o.k === valor;
        return (
          <button key={o.k} type="button" aria-pressed={on} onClick={() => onChange(o.k)}
            className={`!min-h-11 md:!min-h-9 rounded-md border-b-2 px-3 text-sm cursor-pointer transition-colors ${on ? "border-blue-900 bg-blue-50 font-bold text-blue-900" : "border-transparent font-semibold text-slate-700 hover:bg-slate-100"}`}>
            {o.t}{o.n !== undefined && <span className="ml-1 tabular-nums text-slate-600">({o.n})</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Error de carga: dice qué falló y ofrece reintentar. */
export function ErrorLista({ texto, onReintentar }: { texto: string; onReintentar: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 border-l-4 border-red-600 bg-red-50 px-3 py-2 text-red-900">
      <Icono nombre="alerta" className="h-5 w-5 shrink-0" />
      <p className="mr-auto font-semibold">{texto}</p>
      <button type="button" onClick={onReintentar} className="!min-h-11 md:!min-h-9 rounded-md border border-red-300 bg-papel px-3 text-sm font-semibold hover:bg-red-100 cursor-pointer">Reintentar</button>
    </div>
  );
}

/** Contenedor de la lista: mientras se recarga conserva las filas a media opacidad con la regla de nivel arriba. */
export function ZonaLista({ recargando, children }: { recargando: boolean; children: ReactNode }) {
  return (
    <div className="relative pt-3" aria-busy={recargando}>
      {recargando && <ReglaNivel />}
      <div className={recargando ? "opacity-50 transition-opacity" : "transition-opacity"}>{children}</div>
    </div>
  );
}

export const BTN_PRIMARIO = "inline-flex h-11 items-center justify-center gap-1.5 rounded-md bg-blue-900 px-4 font-semibold text-white transition-colors hover:bg-blue-800 whitespace-nowrap cursor-pointer disabled:opacity-60";
export const BTN_SECUNDARIO = "inline-flex !min-h-11 md:!min-h-9 items-center justify-center rounded-md border border-slate-300 bg-papel px-3 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-100 whitespace-nowrap cursor-pointer";
export const BTN_PELIGRO = "inline-flex !min-h-11 md:!min-h-9 items-center justify-center rounded-md border border-red-300 bg-papel px-3 text-sm font-semibold text-red-800 transition-colors hover:bg-red-50 whitespace-nowrap cursor-pointer";
