"use client";

import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { animacion, colorSerie, ejeTick, etiquetaRegla, promedioDe, REJILLA, type Fila, type Serie } from "./comun";
import { pesosCompacto } from "./formatos";
import { useAncho, useMontadoGrafico, useSinMovimiento } from "./hooks";
import { Leyenda } from "./Leyenda";
import { TooltipGrafico } from "./Tooltip";

export type BarrasProps = {
  datos: Fila[];
  claveX: string;
  series: Serie[];
  /** formato del valor (tooltip y etiqueta del promedio) */
  formato: (n: number) => string;
  /** formato compacto del eje de valores; por defecto pesosCompacto */
  formatoEje?: (n: number) => string;
  /** formato de las categorías (p. ej. mesCorto) */
  formatoX?: (x: string) => string;
  orientacion?: "vertical" | "horizontal";
  apilado?: boolean;
  promedio?: boolean;
};

/** Gráfico de barras (verticales u horizontales, apiladas o lado a lado) con una o varias series. */
export function Barras({ datos, claveX, series, formato, formatoEje = pesosCompacto, formatoX, orientacion = "vertical", apilado = false, promedio = false }: BarrasProps) {
  const montado = useMontadoGrafico();
  const sinMov = useSinMovimiento();
  const [ref, ancho] = useAncho<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const horiz = orientacion === "horizontal";
  const angosto = ancho > 0 && ancho < 420;
  const prom = promedio ? promedioDe(datos, series, apilado) : null;
  const fx = (v: string) => { const t = formatoX ? formatoX(String(v)) : String(v); return horiz && t.length > 16 ? `${t.slice(0, 15)}…` : t; };

  return (
    <div ref={ref} className="flex h-full flex-col gap-2">
      <Leyenda series={series} />
      <div className="min-h-0 flex-1">
        {montado && (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={datos} layout={horiz ? "vertical" : "horizontal"} barCategoryGap="22%" barGap={2} maxBarSize={28} accessibilityLayer
              margin={{ top: prom != null ? 24 : 8, right: 12, bottom: 0, left: 0 }}
              onMouseMove={(s) => setHover(typeof s?.activeTooltipIndex === "number" ? s.activeTooltipIndex : null)} onMouseLeave={() => setHover(null)}>
              <CartesianGrid stroke={REJILLA} {...(horiz ? { horizontal: false } : { vertical: false })} />
              {horiz ? (
                <>
                  <XAxis type="number" tick={ejeTick} axisLine={false} tickLine={false} tickFormatter={formatoEje} tickCount={angosto ? 3 : 5} />
                  <YAxis type="category" dataKey={claveX} tick={ejeTick} axisLine={false} tickLine={false} width={angosto ? 84 : 120} tickFormatter={fx} interval={0} />
                </>
              ) : (
                <>
                  <XAxis dataKey={claveX} tick={ejeTick} axisLine={false} tickLine={false} tickFormatter={fx} interval="preserveStartEnd" minTickGap={angosto ? 24 : 12} />
                  <YAxis tick={ejeTick} axisLine={false} tickLine={false} tickFormatter={formatoEje} tickCount={angosto ? 4 : 5} width={angosto ? 48 : 60} />
                </>
              )}
              <Tooltip cursor={{ fill: "rgba(24,32,36,0.05)" }} content={(p) => <TooltipGrafico active={p.active} payload={p.payload as never} label={p.label} series={series} formato={formato} formatoX={formatoX} />} />
              {series.map((s, si) => (
                <Bar key={s.clave} dataKey={s.clave} stackId={apilado ? "a" : undefined} fill={colorSerie(s, si)} stroke={apilado ? "var(--color-papel)" : undefined} strokeWidth={apilado ? 2 : 0}
                  radius={apilado && si < series.length - 1 ? 0 : horiz ? [0, 4, 4, 0] : [4, 4, 0, 0]} {...animacion(sinMov)}>
                  {datos.map((_, di) => <Cell key={di} fill={colorSerie(s, si)} fillOpacity={hover === di ? 0.7 : 1} />)}
                </Bar>
              ))}
              {prom != null && (
                <ReferenceLine {...(horiz ? { x: prom } : { y: prom })} stroke="var(--color-ambar)" strokeWidth={2} strokeDasharray={hover == null ? "5 4" : undefined} strokeOpacity={hover == null ? 0.55 : 1} ifOverflow="extendDomain"
                  label={{ content: etiquetaRegla(`Prom. ${formato(prom)}`, horiz) } as never} />
              )}
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}
