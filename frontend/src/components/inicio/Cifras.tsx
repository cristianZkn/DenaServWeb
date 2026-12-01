"use client";

import { useId, useState } from "react";
import { useContador } from "@/components/Animaciones";
import { entero, pesos, porcentaje } from "@/components/graficos";
import type { Indicador } from "./datos";

const formato = (i: Indicador, v: number) => (i.unidad === "$" ? pesos(v) : i.unidad === "%" ? porcentaje(v) : entero(v));

/** Cuenta desde 0 solo en la primera carga; después muestra el valor directo. */
function Valor({ i, animar }: { i: Indicador; animar: boolean }) {
  const v = useContador(i.valor);
  return <>{formato(i, animar && i.unidad !== "%" ? v : i.valor)}</>;
}

/** Franja de cifras: una fila separada por reglas finas (tira con scroll-snap en móvil). «Cómo se calcula» abre un solo panel bajo la franja. */
export default function Cifras({ indicadores, animar }: { indicadores: Indicador[]; animar: boolean }) {
  const [abierto, setAbierto] = useState<string | null>(null);
  const panel = useId();
  const sel = indicadores.find((i) => i.clave === abierto);
  return (
    <section aria-label="Cifras del período">
      <ul className="-mx-4 flex snap-x snap-mandatory overflow-x-auto px-4 sm:mx-0 sm:px-0 divide-x divide-slate-300 border-y border-slate-300 py-3">
        {indicadores.map((i) => (
          <li key={i.clave} className="min-w-40 flex-1 shrink-0 snap-start px-4 first:pl-0">
            <p className="text-sm text-slate-600">{i.nombre}</p>
            <p className="text-xl font-extrabold text-slate-900 whitespace-nowrap" style={{ fontVariantNumeric: "tabular-nums" }}><Valor i={i} animar={animar} /></p>
            <button type="button" aria-expanded={abierto === i.clave} aria-controls={panel} onClick={() => setAbierto(abierto === i.clave ? null : i.clave)}
              aria-label={`Cómo se calcula: ${i.nombre}`} className="min-h-11 md:min-h-8 text-xs font-semibold text-blue-800 underline-offset-2 hover:underline cursor-pointer">
              Cómo se calcula
            </button>
          </li>
        ))}
      </ul>
      <div id={panel} aria-live="polite" className="text-sm text-slate-700">
        {sel && (
          <div className="mt-2 space-y-1 border-l-4 border-ambar bg-hormigon px-3 py-2">
            <p><strong>{sel.nombre}.</strong> {sel.pregunta}</p>
            <p><strong>Fórmula:</strong> {sel.formula}</p>
          </div>
        )}
      </div>
    </section>
  );
}
