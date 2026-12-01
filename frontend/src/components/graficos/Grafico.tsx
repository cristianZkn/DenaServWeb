"use client";

import type { ReactNode } from "react";
import { GraficoCargando, ReglaNivel } from "../Cargando";
import { INK, INK2 } from "./comun";

export type EstadoGrafico = "cargando" | "refrescando" | "listo" | "error" | "vacio";
export type TablaGrafico = { columnas: string[]; filas: (string | number)[][] };

type Props = {
  titulo: string;
  descripcion?: string;
  estado: EstadoGrafico;
  onReintentar?: () => void;
  /** alto del área del gráfico en px (el mismo en todos los estados: sin saltos) */
  alto: number;
  tabla: TablaGrafico;
  /** forma del marcador de carga */
  tipo?: "barras" | "linea";
  textoCargando?: string;
  /** filtros propios del gráfico, en una fila compacta sobre el trazado */
  filtros?: ReactNode;
  children: ReactNode;
};

const Mensaje = ({ alto, children }: { alto: number; children: ReactNode }) => (
  <div className="flex flex-col items-start justify-center gap-2 text-sm" style={{ minHeight: alto, color: INK2 }}>{children}</div>
);

/** Marco de un gráfico: título, filtros, estados y tabla accesible. Sin tarjeta: se asienta sobre el papel. */
export function Grafico({ titulo, descripcion, estado, onReintentar, alto, tabla, tipo = "barras", textoCargando = "Cargando gráfico…", filtros, children }: Props) {
  const hayGrafico = estado === "listo" || estado === "refrescando";
  return (
    <figure role="figure" aria-label={descripcion ? `${titulo}. ${descripcion}` : titulo} aria-busy={estado === "cargando" || estado === "refrescando"} className="grafico m-0">
      <figcaption className="text-lg font-bold" style={{ color: INK }}>{titulo}</figcaption>
      {descripcion && <p className="text-sm" style={{ color: INK2 }}>{descripcion}</p>}
      {filtros && <div className="mt-2 flex flex-wrap items-center gap-2">{filtros}</div>}
      <div className="relative mt-3">
        {estado === "cargando" && <GraficoCargando tipo={tipo} texto={textoCargando} height={alto} />}
        {hayGrafico && (
          <>
            {estado === "refrescando" && <ReglaNivel etiqueta="Actualizando gráfico" />}
            <div aria-hidden className="transition-opacity duration-200" style={{ height: alto, opacity: estado === "refrescando" ? 0.5 : 1 }}>{children}</div>
          </>
        )}
        {estado === "error" && (
          <Mensaje alto={alto}>
            <p role="alert" style={{ color: INK }}>No se pudo cargar «{titulo}».</p>
            {onReintentar && <button type="button" onClick={onReintentar} className="rounded-md border border-slate-300 bg-papel px-3 py-1.5 font-semibold hover:bg-hormigon" style={{ color: INK }}>Reintentar</button>}
          </Mensaje>
        )}
        {estado === "vacio" && <Mensaje alto={alto}><p>No hay datos para mostrar. Prueba cambiar los filtros o el período.</p></Mensaje>}
      </div>
      {hayGrafico && tabla.filas.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer font-semibold text-blue-800">Ver tabla de datos</summary>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-left" style={{ fontVariantNumeric: "tabular-nums" }}>
              <caption className="sr-only">{titulo}</caption>
              <thead><tr style={{ color: INK2 }}>{tabla.columnas.map((c) => <th key={c} scope="col" className="py-1 pr-4 font-semibold">{c}</th>)}</tr></thead>
              <tbody>{tabla.filas.map((f, i) => <tr key={i} className="border-t border-slate-100">{f.map((v, k) => <td key={k} className="py-1 pr-4">{v}</td>)}</tr>)}</tbody>
            </table>
          </div>
        </details>
      )}
    </figure>
  );
}
