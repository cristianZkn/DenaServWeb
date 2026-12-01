"use client";

import { Suspense, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ANIO_MAX, ANIO_MIN, etiquetaPeriodo, fechaValida, parsePeriodo, serializarPeriodo, toRango, type Periodo } from "@/lib/periodo";

const base = "!min-h-11 md:!min-h-9 shrink-0 snap-start rounded-md border px-3 text-sm font-semibold cursor-pointer transition-colors";
const claseBoton = (on: boolean) => `${base} ${on ? "border-blue-900 bg-blue-900 text-white" : "border-slate-300 bg-papel text-slate-700 hover:bg-slate-100"}`;

function Control() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const p = parsePeriodo(params);
  const rango = toRango(p);
  const [error, setError] = useState("");

  const aplicar = (nuevo: Periodo) => {
    const q = new URLSearchParams(params.toString());
    ["periodo", "desde", "hasta", "pagina"].forEach((k) => q.delete(k));
    Object.entries(serializarPeriodo(nuevo)).forEach(([k, v]) => q.set(k, v));
    setError("");
    router.replace(`${pathname}?${q.toString()}`, { scroll: false });
  };

  const anio = p.tipo === "custom" ? Number(p.desde.slice(0, 4)) : p.anio;
  const hoy = new Date().getFullYear();
  const anios: number[] = [];
  for (let a = Math.min(hoy - 4, anio); a <= Math.max(hoy, anio); a++) anios.push(a);

  const fecha = (campo: "desde" | "hasta", v: string) => {
    if (!fechaValida(v)) return;
    const nuevo = { desde: rango.desde, hasta: rango.hasta, [campo]: v };
    if (nuevo.desde > nuevo.hasta) return setError("La fecha inicial no puede ser posterior a la final.");
    aplicar({ tipo: "custom", ...nuevo });
  };

  return (
    <div className="space-y-2">
      <div role="group" aria-label="Periodo" className="-mx-4 flex snap-x snap-mandatory items-center gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
        <select aria-label="Año" value={anio} onChange={(e) => aplicar(p.tipo === "anio" ? { tipo: "anio", anio: +e.target.value } : { tipo: "trimestre", anio: +e.target.value, trimestre: p.tipo === "trimestre" ? p.trimestre : 1 })}
          className="!min-h-11 md:!min-h-9 !w-auto shrink-0 snap-start !py-0 text-sm font-semibold">
          {anios.filter((a) => a >= ANIO_MIN && a <= ANIO_MAX).map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
        {([1, 2, 3, 4] as const).map((t) => {
          const on = p.tipo === "trimestre" && p.trimestre === t;
          return <button key={t} type="button" aria-pressed={on} onClick={() => aplicar({ tipo: "trimestre", anio, trimestre: t })} className={claseBoton(on)}>T{t}</button>;
        })}
        <button type="button" aria-pressed={p.tipo === "anio"} onClick={() => aplicar({ tipo: "anio", anio })} className={claseBoton(p.tipo === "anio")}>Año completo</button>
        <button type="button" aria-pressed={p.tipo === "custom"} onClick={() => aplicar({ tipo: "custom", ...rango })} className={claseBoton(p.tipo === "custom")}>Personalizado</button>
      </div>
      {p.tipo === "custom" && (
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm text-slate-600">Desde<input type="date" value={rango.desde} onChange={(e) => fecha("desde", e.target.value)}  /></label>
          <label className="text-sm text-slate-600">Hasta<input type="date" value={rango.hasta} onChange={(e) => fecha("hasta", e.target.value)}  /></label>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <p className="text-sm text-slate-600 tabular-nums" aria-live="polite">{etiquetaPeriodo(p)}</p>
    </div>
  );
}

/** Filtro global de periodo (trimestre, año o rango) guardado en la URL: `?periodo=2026-T1`. Los demás parámetros se conservan y `pagina` se reinicia. */
export default function FiltroPeriodo() {
  return <Suspense fallback={null}><Control /></Suspense>;
}
