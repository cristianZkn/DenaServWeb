import { colorSerie, INK2, type Serie } from "./comun";

/** Leyenda; solo se muestra con 2 o más series. Clave rectangular para barras/áreas, línea para líneas. */
export function Leyenda({ series, tipo = "rect" }: { series: Serie[]; tipo?: "rect" | "linea" }) {
  if (series.length < 2) return null;
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs" style={{ color: INK2 }}>
      {series.map((s, i) => (
        <li key={s.clave} className="flex items-center gap-1.5">
          <span aria-hidden className={`inline-block ${tipo === "linea" ? "h-0.5 w-4 rounded-full" : "h-2.5 w-2.5 rounded-sm"}`} style={{ background: colorSerie(s, i) }} />
          {s.nombre}
        </li>
      ))}
    </ul>
  );
}
