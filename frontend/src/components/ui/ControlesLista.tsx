"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ReglaNivel } from "@/components/ui/Cargando";
import Icono from "@/components/ui/Icono";
import { useParamsUrl } from "@/hooks/useParamsUrl";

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
    <div className="w-full min-w-0 sm:w-auto sm:flex-1 sm:max-w-sm">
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
    // En móvil las opciones van en una sola fila que se desliza de lado (no ocupan varias líneas); desde sm envuelven.
    <div role="group" aria-label={etiqueta} className="-mx-1 flex items-center gap-x-1 overflow-x-auto px-1 pb-1 sm:mx-0 sm:flex-wrap sm:gap-y-1 sm:overflow-visible sm:px-0 sm:pb-0">
      <span className="mr-1 shrink-0 text-sm font-semibold text-slate-700">{etiqueta}</span>
      {opciones.map((o) => {
        const on = o.k === valor;
        return (
          <button key={o.k} type="button" aria-pressed={on} onClick={() => onChange(o.k)}
            className={`segmento shrink-0 ${on ? "segmento-on" : ""}`}>
            {o.t}{o.n !== undefined && <span className="ml-1 font-normal tabular-nums">({o.n})</span>}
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
      <button type="button" onClick={onReintentar} className="btn btn-secundario">Reintentar</button>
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

/** Alias de las clases `.btn*` de globals.css (fuente única de tamaño y forma). */
export const BTN_PRIMARIO = "btn btn-primario";
export const BTN_SECUNDARIO = "btn btn-secundario";
export const BTN_PELIGRO = "btn btn-peligro";
