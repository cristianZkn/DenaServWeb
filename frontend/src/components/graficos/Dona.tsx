"use client";

import { useState } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Sector, Tooltip, type PieSectorShapeProps } from "recharts";
import { animacion, INK, INK2, type Fila } from "./comun";
import { useMontadoGrafico, useSinMovimiento } from "./hooks";

export type DonaProps = {
  datos: Fila[];
  /** campo con el nombre de cada parte */
  claveNombre: string;
  /** campo con el valor de cada parte */
  claveValor: string;
  formato: (n: number) => string;
  /** texto bajo el total, al centro de la dona */
  etiquetaTotal?: string;
};

// Mismo orden de colores que las series de barras; con más de 5 partes se repiten.
const color = (i: number) => `var(--color-serie-${(i % 5) + 1})`;
const pct = (v: number, total: number) => (total > 0 ? `${Math.round((v / total) * 100)} %` : "0 %");

/** Dona para partes de un total (pocas categorías). Al centro va el total; la leyenda muestra monto y porcentaje de cada parte. */
export function Dona({ datos, claveNombre, claveValor, formato, etiquetaTotal = "Total" }: DonaProps) {
  const montado = useMontadoGrafico();
  const sinMov = useSinMovimiento();
  const [activo, setActivo] = useState<number | null>(null);
  const partes = datos.map((d) => ({ nombre: String(d[claveNombre]), valor: Number(d[claveValor]) || 0 }));
  const total = partes.reduce((t, p) => t + p.valor, 0);

  return (
    <div className="flex h-full flex-col items-center gap-4 sm:flex-row">
      <div className="relative h-48 w-full max-w-64 shrink-0 sm:h-full">
        {montado && (
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Tooltip content={({ active, payload }) => {
                const p = payload?.[0]?.payload as { nombre: string; valor: number } | undefined;
                if (!active || !p) return null;
                return (
                  <div className="rounded-md border border-slate-200 bg-papel px-3 py-2 shadow-sm" style={{ color: INK, fontVariantNumeric: "tabular-nums" }}>
                    <p className="text-xs" style={{ color: INK2 }}>{p.nombre}</p>
                    <strong className="text-base font-bold">{formato(p.valor)}</strong> <span className="text-xs" style={{ color: INK2 }}>{pct(p.valor, total)}</span>
                  </div>
                );
              }} />
              <Pie data={partes} dataKey="valor" nameKey="nombre" innerRadius="62%" outerRadius="88%" paddingAngle={partes.length > 1 ? 2 : 0} stroke="var(--color-papel)" strokeWidth={2}
                // La parte bajo el mouse (o la fila de la leyenda) crece un poco para destacarse
                shape={(props: PieSectorShapeProps, i?: string | number) => (
                  <Sector {...props} outerRadius={Number(props.outerRadius) + (i === activo ? 6 : 0)} />
                )}
                onMouseEnter={(_, i) => setActivo(i)} onMouseLeave={() => setActivo(null)} {...animacion(sinMov)}>
                {partes.map((_, i) => <Cell key={i} fill={color(i)} fillOpacity={activo == null || activo === i ? 1 : 0.55} />)}
              </Pie>
            </PieChart>
          </ResponsiveContainer>
        )}
        {/* Total al centro; no capta el mouse para no tapar el tooltip */}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-base font-extrabold text-slate-900 sm:text-lg" style={{ fontVariantNumeric: "tabular-nums" }}>{formato(total)}</span>
          <span className="text-xs text-slate-600">{etiquetaTotal}</span>
        </div>
      </div>
      <ul className="w-full space-y-1 text-sm sm:max-w-md">
        {partes.map((p, i) => (
          <li key={p.nombre} onMouseEnter={() => setActivo(i)} onMouseLeave={() => setActivo(null)}
            className={`flex items-center gap-2 rounded-md px-2 py-1.5 ${activo === i ? "bg-tabla-hover" : ""}`}>
            <span aria-hidden className="inline-block h-3 w-3 shrink-0 rounded-sm" style={{ background: color(i) }} />
            <span className="flex-1 text-slate-700">{p.nombre}</span>
            <span className="font-semibold text-slate-900" style={{ fontVariantNumeric: "tabular-nums" }}>{formato(p.valor)}</span>
            <span className="w-12 text-right text-slate-600" style={{ fontVariantNumeric: "tabular-nums" }}>{pct(p.valor, total)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
