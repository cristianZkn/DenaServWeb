/**
 * Kit de gráficos (recharts). Uso:
 *   <Grafico titulo="Venta neta" estado={estado} alto={260} tabla={{columnas, filas}} onReintentar={recargar}>
 *     <Barras datos={d} claveX="mes" formatoX={mesCorto} series={[{clave:"neto", nombre:"Venta neta"}]} formato={pesos} promedio orientacion={movil ? "horizontal" : "vertical"} />
 *   </Grafico>
 * `Barras`/`Lineas` llenan el alto de `Grafico`; el color sigue el índice de la serie (serie-1..5), nunca el ranking.
 * `useMovil()` (<640px) decide la orientación; `useSinMovimiento()` apaga animaciones. Formatos en `formatos.ts`.
 */
export { Grafico, type EstadoGrafico, type TablaGrafico } from "./Grafico";
export { Barras, type BarrasProps } from "./Barras";
export { Lineas, type LineasProps } from "./Lineas";
export { Dona, type DonaProps } from "./Dona";
export { BarraAvance } from "./BarraAvance";
export { TooltipGrafico } from "./Tooltip";
export { Leyenda } from "./Leyenda";
export type { Serie, Fila } from "./comun";
export { useMovil, useMediaQuery, useAncho, useSinMovimiento } from "./hooks";
export * from "./formatos";
