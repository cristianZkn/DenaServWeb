"use client";

import { Area, AreaChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { animacion, colorSerie, ejeTick, etiquetaRegla, INK2, promedioDe, REJILLA, type Fila, type Serie } from "./comun";
import { pesosCompacto } from "./formatos";
import { useAncho, useMontadoGrafico, useSinMovimiento } from "./hooks";
import { Leyenda } from "./Leyenda";
import { TooltipGrafico } from "./Tooltip";

export type LineasProps = {
  datos: Fila[];
  claveX: string;
  series: Serie[];
  formato: (n: number) => string;
  formatoEje?: (n: number) => string;
  formatoX?: (x: string) => string;
  /** áreas con relleno suave en vez de líneas */
  area?: boolean;
  promedio?: boolean;
};

/** Gráfico de líneas o áreas en el tiempo, con una o varias series. */
export function Lineas({ datos, claveX, series, formato, formatoEje = pesosCompacto, formatoX, area = false, promedio = false }: LineasProps) {
  const montado = useMontadoGrafico();
  const sinMov = useSinMovimiento();
  const [ref, ancho] = useAncho<HTMLDivElement>();
  const angosto = ancho > 0 && ancho < 420;
  const prom = promedio ? promedioDe(datos, series) : null;
  const Chart = area ? AreaChart : LineChart;

  return (
    <div ref={ref} className="flex h-full flex-col gap-2">
      <Leyenda series={series} tipo={area ? "rect" : "linea"} />
      <div className="min-h-0 flex-1">
        {montado && (
          <ResponsiveContainer width="100%" height="100%">
            <Chart data={datos} accessibilityLayer margin={{ top: prom != null ? 14 : 8, right: 12, bottom: 0, left: 0 }}>
              <CartesianGrid stroke={REJILLA} vertical={false} />
              <XAxis dataKey={claveX} tick={ejeTick} axisLine={false} tickLine={false} tickFormatter={formatoX} interval="preserveStartEnd" minTickGap={angosto ? 28 : 14} />
              <YAxis tick={ejeTick} axisLine={false} tickLine={false} tickFormatter={formatoEje} tickCount={angosto ? 4 : 5} width={angosto ? 48 : 60} />
              <Tooltip cursor={{ stroke: INK2, strokeWidth: 1, strokeOpacity: 0.5 }} content={(p) => <TooltipGrafico active={p.active} payload={p.payload as never} label={p.label} series={series} formato={formato} formatoX={formatoX} />} />
              {series.map((s, i) => {
                const c = colorSerie(s, i);
                const comun = { dataKey: s.clave, stroke: c, strokeWidth: 2, dot: false, activeDot: { r: 4, fill: c, stroke: "var(--color-papel)", strokeWidth: 2 }, ...animacion(sinMov) };
                return area ? <Area key={s.clave} {...comun} fill={c} fillOpacity={0.14} type="monotone" /> : <Line key={s.clave} {...comun} type="monotone" />;
              })}
              {prom != null && <ReferenceLine y={prom} stroke="var(--color-ambar)" strokeWidth={2} strokeDasharray="5 4" ifOverflow="extendDomain" label={{ content: etiquetaRegla(`Prom. ${formato(prom)}`) } as never} />}
            </Chart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}
