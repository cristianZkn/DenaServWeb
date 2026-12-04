"use client";

import { useId, useState } from "react";
import { useContador } from "@/components/Animaciones";
import { entero, pesos, porcentaje } from "@/components/graficos";
import Icono from "@/components/Icono";
import type { Indicador } from "./datos";

const formato = (i: Indicador, v: number) => (i.unidad === "$" ? pesos(v) : i.unidad === "%" ? porcentaje(v) : entero(v));

/** Cuenta desde 0 solo en la primera carga; después muestra el valor directo. */
function Valor({ i, animar }: { i: Indicador; animar: boolean }) {
  const v = useContador(i.valor);
  return <>{formato(i, animar && i.unidad !== "%" ? v : i.valor)}</>;
}

/** Cifras del período en una cuadrícula de tarjetas iguales: el nombre ocupa siempre dos líneas y la cifra queda a la misma altura
 *  en todas. El ícono de ayuda abre un solo panel bajo la cuadrícula con la pregunta y la fórmula. */
export default function Cifras({ indicadores, animar }: { indicadores: Indicador[]; animar: boolean }) {
  const [abierto, setAbierto] = useState<string | null>(null);
  const panel = useId();
  const sel = indicadores.find((i) => i.clave === abierto);
  return (
    <section aria-label="Cifras del período" className="superficie">
      {/* Escritorio: 4 arriba y 3 abajo más anchas (rejilla de 12), sin huecos; las cifras grandes no caben en 7 columnas */}
      {/* Móvil y tablet: 2 columnas, y la última ocupa la fila completa si queda sola */}
      <ul className="grid grid-cols-2 gap-3 max-lg:[&>li:last-child:nth-child(odd)]:col-span-2 lg:grid-cols-12 lg:[&>li]:col-span-3 lg:[&>li:nth-child(n+5)]:col-span-4">
        {indicadores.map((i) => (
          // Tarjeta verde oscuro como el menú lateral; al pasar el mouse sube un poco y se aclara
          <li key={i.clave} className={`kpi-tarjeta flex flex-col rounded-md border bg-gradient-to-br from-blue-800 to-blue-950 px-3 py-3 shadow-sm ${abierto === i.clave ? "border-ambar ring-1 ring-ambar" : "border-blue-900"}`}>
            <div className="flex items-start justify-between gap-1">
              <p className="min-h-[2.5rem] text-sm leading-5 text-blue-100">{i.nombre}</p>
              <button type="button" aria-expanded={abierto === i.clave} aria-controls={panel} onClick={() => setAbierto(abierto === i.clave ? null : i.clave)}
                aria-label={`Cómo se calcula: ${i.nombre}`} title="Cómo se calcula"
                className="-mr-2 -mt-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-blue-200 hover:bg-white/15 hover:text-white focus-visible:outline-2 focus-visible:outline-ambar">
                <Icono nombre="ayuda" className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-auto whitespace-nowrap pt-1 text-xl font-extrabold leading-7 text-white" style={{ fontVariantNumeric: "tabular-nums" }}><Valor i={i} animar={animar} /></p>
          </li>
        ))}
      </ul>
      <div id={panel} aria-live="polite" className="text-sm text-slate-700">
        {sel && (
          <div className="mt-2 space-y-1 border-l-4 border-ambar bg-tabla-cabecera px-3 py-2">
            <p><strong>{sel.nombre}.</strong> {sel.pregunta}</p>
            <p><strong>Fórmula:</strong> {sel.formula}</p>
          </div>
        )}
      </div>
    </section>
  );
}
