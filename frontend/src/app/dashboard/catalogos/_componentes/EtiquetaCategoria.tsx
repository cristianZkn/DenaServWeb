"use client";

/** Filtro de categoría: píldora con su cantidad; en ámbar si a la categoría le falta un producto verificado. */
import Icono from "@/components/ui/Icono";

export type OpcionCategoria = { k: string; t: string; n: number; falta: boolean };

export default function EtiquetaCategoria({ o, on, onClick }: { o: OpcionCategoria; on: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      className={`inline-flex min-h-11 shrink-0 snap-start items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-left text-sm sm:w-full sm:whitespace-normal font-semibold md:min-h-9 ${on
        ? "border-blue-900 bg-blue-900 text-white shadow-sm"
        : o.falta ? "border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-100" : "border-borde-fuerte bg-white text-slate-700 hover:border-blue-400 hover:bg-blue-50 hover:text-blue-900"}`}>
      {o.falta && <Icono nombre="alerta" className="h-3.5 w-3.5" />}
      <span className="min-w-0 py-1.5 leading-tight sm:flex-1">{o.t}</span>
      <span className={`rounded-full px-1.5 py-0.5 text-xs leading-none tabular-nums ${on ? "bg-white/20" : "bg-tabla-cabecera text-slate-700"}`}>{o.n}</span>
      {o.falta && <span className="sr-only">(falta producto verificado)</span>}
    </button>
  );
}
