"use client";

import { colorSerie, INK, INK2, type Serie } from "./comun";

type Item = { dataKey?: string | number; value?: number | string | null; name?: string | number };
type Props = {
  active?: boolean;
  payload?: readonly Item[];
  label?: string | number;
  series: Serie[];
  formato: (n: number) => string;
  formatoX?: (x: string) => string;
};

/** Contenido de <Tooltip content={...}/> de recharts: valor grande, nombre secundario, clave de línea corta con el color de la serie. */
export function TooltipGrafico({ active, payload, label, series, formato, formatoX }: Props) {
  if (!active || !payload?.length) return null;
  const titulo = label == null ? "" : formatoX ? formatoX(String(label)) : String(label);
  return (
    <div className="rounded-md border border-slate-200 bg-papel px-3 py-2 shadow-sm" style={{ color: INK, fontVariantNumeric: "tabular-nums" }}>
      {titulo && <p className="mb-1 text-xs" style={{ color: INK2 }}>{titulo}</p>}
      <ul className="space-y-1">
        {payload.map((p) => {
          const i = series.findIndex((s) => s.clave === p.dataKey);
          if (i < 0 || typeof p.value !== "number") return null;
          return (
            <li key={String(p.dataKey)} className="flex items-baseline gap-2">
              <span aria-hidden className="inline-block h-0.5 w-3 self-center rounded-full" style={{ background: colorSerie(series[i], i) }} />
              <strong className="text-base font-bold">{formato(p.value)}</strong>
              <span className="text-xs" style={{ color: INK2 }}>{series[i].nombre}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
