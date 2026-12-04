"use client";

import { useState } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Sector, Tooltip, type PieSectorShapeProps } from "recharts";
import { animacion, INK, INK2, type Fila } from "./comun";
import { pesosCompacto } from "./formatos";
import { useMontadoGrafico, useSinMovimiento } from "./hooks";

export type DonaProps = {
  datos: Fila[];
  /** campo con el nombre de cada parte */
  claveNombre: string;
  /** campo con el valor de cada parte */
  claveValor: string;
  formato: (n: number) => string;
  /** formato corto para el centro de la dona; por defecto pesosCompacto ("$ 26,7 M") para que nunca toque el anillo */
  formatoCentro?: (n: number) => string;
  /** texto bajo el total, al centro de la dona */
  etiquetaTotal?: string;
};

// Mismo orden de colores que las series de barras; con más de 5 partes se repiten.
const color = (i: number) => `var(--color-serie-${(i % 5) + 1})`;
const pct = (v: number, total: number) => (total > 0 ? Math.round((v / total) * 100) : 0);

/**
 * Dona para partes de un total (pocas categorías), centrada con su leyenda al lado (debajo en móvil).
 * La dona tiene tamaño fijo y el centro usa un formato corto: así el total cabe siempre dentro del hueco.
 * Al pasar el mouse por una parte o por su fila de la leyenda, esa parte crece y las demás se atenúan.
 */
export function Dona({ datos, claveNombre, claveValor, formato, formatoCentro = pesosCompacto, etiquetaTotal = "Total" }: DonaProps) {
  const montado = useMontadoGrafico();
  const sinMov = useSinMovimiento();
  const [activo, setActivo] = useState<number | null>(null);
  const partes = datos.map((d) => ({ nombre: String(d[claveNombre]), valor: Number(d[claveValor]) || 0 }));
  const total = partes.reduce((t, p) => t + p.valor, 0);
  const sel = activo != null ? partes[activo] : null;

  return (
    <div className="flex h-full flex-col items-center justify-start gap-6 sm:flex-row sm:justify-center sm:gap-10">
      <div className="relative h-52 w-52 shrink-0">
        {montado && (
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Tooltip content={({ active, payload }) => {
                const p = payload?.[0]?.payload as { nombre: string; valor: number } | undefined;
                if (!active || !p) return null;
                return (
                  <div className="rounded-md border border-slate-200 bg-papel px-3 py-2 shadow-sm" style={{ color: INK, fontVariantNumeric: "tabular-nums" }}>
                    <p className="text-xs" style={{ color: INK2 }}>{p.nombre}</p>
                    <strong className="text-base font-bold">{formato(p.valor)}</strong> <span className="text-xs" style={{ color: INK2 }}>{pct(p.valor, total)} %</span>
                  </div>
                );
              }} />
              <Pie data={partes} dataKey="valor" nameKey="nombre" innerRadius={72} outerRadius={96} paddingAngle={partes.length > 1 ? 3 : 0} cornerRadius={6}
                stroke="none" startAngle={90} endAngle={-270}
                // La parte bajo el mouse (o la fila de la leyenda) crece unos píxeles para destacarse
                shape={(props: PieSectorShapeProps, i?: string | number) => (
                  <Sector {...props} outerRadius={Number(props.outerRadius) + (i === activo ? 6 : 0)} />
                )}
                onMouseEnter={(_, i) => setActivo(i)} onMouseLeave={() => setActivo(null)} {...animacion(sinMov)}>
                {partes.map((_, i) => <Cell key={i} fill={color(i)} fillOpacity={activo == null || activo === i ? 1 : 0.35} />)}
              </Pie>
            </PieChart>
          </ResponsiveContainer>
        )}
        {/* Centro: el total, o la parte bajo el mouse. No capta el mouse para no tapar el tooltip. */}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-12 text-center" aria-hidden>
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">{sel ? sel.nombre : etiquetaTotal}</span>
          <span className="mt-0.5 text-2xl font-extrabold leading-7 text-slate-900" style={{ fontVariantNumeric: "tabular-nums" }}>{formatoCentro(sel ? sel.valor : total)}</span>
          {sel && <span className="text-xs text-slate-600">{pct(sel.valor, total)} %</span>}
        </div>
      </div>

      <ul className="w-full max-w-sm space-y-2 text-sm">
        {partes.map((p, i) => (
          <li key={p.nombre} onMouseEnter={() => setActivo(i)} onMouseLeave={() => setActivo(null)}
            className={`rounded-md border px-3 py-2 transition-colors ${activo === i ? "border-slate-300 bg-white" : "border-transparent"}`}>
            <div className="flex items-center gap-2">
              <span aria-hidden className="inline-block h-3 w-3 shrink-0 rounded-full" style={{ background: color(i) }} />
              <span className="flex-1 font-semibold text-slate-800">{p.nombre}</span>
              <span className="font-semibold text-slate-900" style={{ fontVariantNumeric: "tabular-nums" }}>{formato(p.valor)}</span>
            </div>
            {/* Barra fina con la proporción: se lee sin calcular ángulos */}
            <div className="mt-1.5 flex items-center gap-2 pl-5">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200" aria-hidden>
                <div className="h-full rounded-full" style={{ width: `${pct(p.valor, total)}%`, background: color(i) }} />
              </div>
              <span className="w-10 text-right text-xs text-slate-600" style={{ fontVariantNumeric: "tabular-nums" }}>{pct(p.valor, total)} %</span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
