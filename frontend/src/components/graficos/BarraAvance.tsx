import { INK, INK2 } from "./comun";

type Props = {
  /** 0..100 */
  valor: number;
  etiqueta: string;
  /** posición 0..100 del marcador ámbar (p. ej. avance esperado) */
  marcador?: number;
  etiquetaMarcador?: string;
};

const acotar = (n: number) => Math.min(100, Math.max(0, n));

/** Avance de obra: barra horizontal 0..100 con valor y marcador ámbar opcional. */
export function BarraAvance({ valor, etiqueta, marcador, etiquetaMarcador = "Esperado" }: Props) {
  const v = acotar(valor), m = marcador == null ? null : acotar(marcador);
  return (
    <div style={{ fontVariantNumeric: "tabular-nums" }}>
      <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
        <span style={{ color: INK2 }}>{etiqueta}</span>
        <strong style={{ color: INK }}>{Math.round(v)} %</strong>
      </div>
      <div role="progressbar" aria-label={etiqueta} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v)}
        aria-valuetext={m == null ? `${Math.round(v)} %` : `${Math.round(v)} %, ${etiquetaMarcador.toLowerCase()} ${Math.round(m)} %`}
        className="relative h-2 rounded-full bg-tabla-linea">
        <div className="h-full rounded-full" style={{ width: `${v}%`, background: "var(--color-serie-1)", transition: "width 600ms ease-out" }} />
        {m != null && <span title={`${etiquetaMarcador} ${Math.round(m)} %`} aria-hidden className="absolute -top-1 h-4 w-0.5 rounded-full bg-ambar" style={{ left: `calc(${m}% - 1px)` }} />}
      </div>
    </div>
  );
}
