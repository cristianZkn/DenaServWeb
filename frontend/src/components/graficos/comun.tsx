import type { ReactElement } from "react";

export type Serie = { clave: string; nombre: string; /** índice de color fijo 0..4; por defecto la posición en `series` */ indice?: number };
export type Fila = Record<string, string | number | null>;

// Colores de texto y rejilla de los gráficos
export const INK = "#182024", INK2 = "#4f5b61", REJILLA = "rgba(24,32,36,0.1)";
/** Color de la serie (paleta de 5 colores definida en globals.css). */
export const colorSerie = (s: Serie, pos: number) => `var(--color-serie-${(((s.indice ?? pos) % 5) + 5) % 5 + 1})`;

/** Estilo del texto de los ejes. */
export const ejeTick = { fill: INK2, fontSize: 12, fontFamily: "inherit" } as const;
/** Animación de entrada; `sin` = la persona pidió menos movimiento. */
export const animacion = (sin: boolean) => ({ isAnimationActive: !sin, animationDuration: 600, animationEasing: "ease-out" as const });

/** Promedio de los valores de las series; apilado: promedio del total por fila. */
export function promedioDe(datos: Fila[], series: Serie[], apilado = false) {
  const v = apilado
    ? datos.map((d) => series.reduce((t, s) => t + (Number(d[s.clave]) || 0), 0))
    : datos.flatMap((d) => series.map((s) => d[s.clave])).filter((x): x is number => typeof x === "number");
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

type VB = { x?: number; y?: number; width?: number; height?: number };

/** Burbuja redondeada de la «regla de nivel». `vertical`: la línea es x=valor (barras horizontales). */
export function etiquetaRegla(texto: string, vertical = false) {
  const w = texto.length * 6.4 + 14;
  return function EtiquetaRegla({ viewBox }: { viewBox?: VB }): ReactElement {
    const vb = viewBox ?? {};
    const x = vertical ? (vb.x ?? 0) - w / 2 : (vb.x ?? 0) + (vb.width ?? 0) - w;
    const y = vertical ? (vb.y ?? 0) - 22 : (vb.y ?? 0) - 11;
    return (
      <g pointerEvents="none">
        <rect x={x} y={y} width={w} height={20} rx={10} fill="var(--color-ambar)" />
        <text x={x + w / 2} y={y + 14} textAnchor="middle" fontSize={11} fontWeight={600} fill="#fff" style={{ fontVariantNumeric: "tabular-nums" }}>{texto}</text>
      </g>
    );
  };
}
