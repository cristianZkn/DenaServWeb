"use client";

import Link from "next/link";
import Icono from "@/components/Icono";
import { useContador } from "@/components/Animaciones";
import { entero } from "@/components/graficos";

export interface ConteoEstados { cotizados: number; en_ejecucion: number; terminados: number }

const ITEMS = [
  { campo: "cotizados", estado: "BORRADOR", titulo: "Cotizados", sing: "cotizado", plural: "cotizados", icono: "borrador", linea: "bg-amber-500" },
  { campo: "en_ejecucion", estado: "ACEPTADA", titulo: "En ejecución", sing: "en ejecución", plural: "en ejecución", icono: "obra", linea: "bg-green-600" },
  { campo: "terminados", estado: "FINALIZADA", titulo: "Obras terminadas", sing: "terminado", plural: "terminados", icono: "check-circulo", linea: "bg-blue-700" },
] as const;

function Numero({ n, animar }: { n: number; animar: boolean }) {
  const v = useContador(n);
  return <>{entero(animar ? v : n)}</>;
}

/** Tres contadores grandes por estado del proyecto; cada uno lleva a Proyectos ya filtrado (?estado=). Son totales actuales, sin período ni búsqueda. */
export default function Conteos({ datos, animar }: { datos: ConteoEstados; animar: boolean }) {
  return (
    <section aria-labelledby="cont-t">
      <h2 id="cont-t" className="sr-only">Proyectos por estado</h2>
      <ul className="grid gap-3 sm:grid-cols-3">
        {ITEMS.map((it) => {
          const n = datos[it.campo];
          return (
            <li key={it.estado}>
              <Link href={`/dashboard/proyectos?estado=${it.estado}`} aria-label={`Ver ${n} ${n === 1 ? "proyecto" : "proyectos"} ${n === 1 ? it.sing : it.plural}`}
                className="group relative flex min-h-24 items-center gap-4 overflow-hidden rounded-lg border border-borde bg-papel shadow-[0_1px_0_rgb(18_51_47/0.06)] py-3 pl-5 pr-4 transition-colors hover:border-borde-fuerte hover:bg-tabla-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-800">
                <span aria-hidden className={`absolute inset-y-0 left-0 w-1.5 ${it.linea}`} />
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-700"><Icono nombre={it.icono} className="h-4 w-4 shrink-0" />{it.titulo}</p>
                  <p className="text-4xl font-extrabold leading-tight text-slate-900" style={{ fontVariantNumeric: "tabular-nums" }}><Numero n={n} animar={animar} /></p>
                </div>
                <span aria-hidden className="ml-auto text-xl text-slate-400 transition-transform group-hover:translate-x-0.5">›</span>
              </Link>
            </li>
          );
        })}
      </ul>
      <p className="mt-1 text-xs text-slate-700">Totales actuales de todos los proyectos, sin importar el período.</p>
    </section>
  );
}
