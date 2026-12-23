"use client";

import { useId, useState } from "react";
import { useContador } from "@/hooks/useContador";
import { entero, pesos, porcentaje } from "@/components/graficos";
import Icono from "@/components/ui/Icono";
import type { Indicador } from "./datos";

const formato = (i: Indicador, v: number) => (i.unidad === "$" ? pesos(v) : i.unidad === "%" ? porcentaje(v) : entero(v));
const dec = (n: number) => n.toLocaleString("es-CL", { maximumFractionDigits: 1 });

/** Cambio frente al período anterior: en puntos para los porcentajes, en % para el resto (null si no hay con qué comparar). */
function cambio(i: Indicador) {
  const dif = i.valor - i.anterior;
  if (i.unidad === "%") return { dif, texto: `${dec(Math.abs(dif))} pts` };
  if (i.anterior === 0) return dif === 0 ? { dif, texto: "0 %" } : null;
  if (i.anterior > 0 && i.valor / i.anterior >= 2) return { dif, texto: `×${dec(i.valor / i.anterior)}` }; // «×3» se lee mejor que «200 %»
  return { dif, texto: `${dec(Math.abs((dif * 100) / Math.abs(i.anterior)))} %` };
}
const empeoro = (i: Indicador) => (i.sube_es_mejor ? i.valor < i.anterior : i.valor > i.anterior);

/** Cuenta desde 0 solo en la primera carga; después muestra el valor directo. */
function Valor({ i, animar }: { i: Indicador; animar: boolean }) {
  const v = useContador(i.valor);
  return <>{formato(i, animar && i.unidad !== "%" ? v : i.valor)}</>;
}

/** Indicadores del período comparados con el período anterior de igual largo, y qué revisar en los que empeoraron.
 *  `comparable` es falso si el período anterior no tuvo cotizaciones (no hay base para comparar). */
export default function Cifras({ indicadores, animar }: { indicadores: Indicador[]; animar: boolean }) {
  const [abierto, setAbierto] = useState<string | null>(null);
  const panel = useId();
  const sel = indicadores.find((i) => i.clave === abierto);
  const comparable = (indicadores.find((i) => i.clave === "cotizaciones")?.anterior ?? 0) > 0;
  const revisar = comparable ? indicadores.filter(empeoro) : [];

  return (
    <section aria-label="Indicadores del período" className="superficie space-y-3">
      {/* Escritorio: 3 arriba y 2 abajo más anchas (rejilla de 6). Móvil: 2 columnas, la última ocupa la fila si queda sola */}
      <ul className="grid grid-cols-2 gap-3 max-lg:[&>li:last-child:nth-child(odd)]:col-span-2 lg:grid-cols-6 lg:[&>li]:col-span-2 lg:[&>li:nth-child(n+4)]:col-span-3">
        {indicadores.map((i) => {
          const c = comparable ? cambio(i) : null;
          const malo = c && c.dif !== 0 && empeoro(i);
          const bueno = c && c.dif !== 0 && !malo;
          return (
            <li key={i.clave} className={`kpi-tarjeta flex flex-col rounded-md border bg-gradient-to-br from-blue-800 to-blue-950 px-3 py-3 shadow-sm ${abierto === i.clave ? "border-ambar ring-1 ring-ambar" : "border-blue-900"}`}>
              <div className="flex items-start justify-between gap-1">
                <p className="min-h-[2.5rem] text-sm leading-5 text-blue-100">{i.nombre}</p>
                <button type="button" aria-expanded={abierto === i.clave} aria-controls={panel} onClick={() => setAbierto(abierto === i.clave ? null : i.clave)}
                  aria-label={`Qué mide y qué hacer: ${i.nombre}`} title="Qué mide y qué hacer"
                  className="-mr-2 -mt-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-blue-200 hover:bg-white/15 hover:text-white focus-visible:outline-2 focus-visible:outline-ambar">
                  <Icono nombre="ayuda" className="h-4 w-4" />
                </button>
              </div>
              <p className="mt-auto whitespace-nowrap pt-1 text-xl font-extrabold leading-7 text-white" style={{ fontVariantNumeric: "tabular-nums" }}><Valor i={i} animar={animar} /></p>
              <p className={`text-xs leading-5 ${malo ? "text-red-200" : bueno ? "text-green-200" : "text-blue-200"}`}>
                {!c ? "Sin período anterior para comparar"
                  : c.dif === 0 ? "Igual que el período anterior"
                  : <>{c.dif > 0 ? "▲" : "▼"} {c.texto} frente al período anterior<span className="sr-only">{malo ? " (empeoró)" : " (mejoró)"}</span></>}
              </p>
            </li>
          );
        })}
      </ul>

      <div id={panel} aria-live="polite" className="text-sm text-slate-700">
        {sel && (
          <div className="space-y-1 border-l-4 border-ambar bg-tabla-cabecera px-3 py-2">
            <p><strong>{sel.nombre}.</strong> {sel.pregunta}</p>
            <p><strong>Cómo se calcula:</strong> {sel.formula}</p>
            <p><strong>Qué hacer:</strong> {sel.decision}</p>
            <p className="text-slate-600">Período anterior: {formato(sel, sel.anterior)}.</p>
          </div>
        )}
      </div>

      {comparable && (
        <div className="border-t border-borde pt-3">
          <h2 className="text-base font-bold text-slate-900">Qué revisar</h2>
          {revisar.length === 0 ? (
            <p className="text-sm text-slate-700">Ningún indicador empeoró frente al período anterior.</p>
          ) : (
            <ul className="mt-1 space-y-2 text-sm text-slate-700">
              {revisar.map((i) => (
                <li key={i.clave} className="border-l-4 border-red-600 pl-3">
                  <strong>{i.nombre}:</strong> pasó de {formato(i, i.anterior)} a {formato(i, i.valor)}. {i.decision}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
