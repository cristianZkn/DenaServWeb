"use client";

/** Paginación reutilizable: «Mostrando 11–20 de 56», selector de filas y botones anterior / siguiente con números.
 *  Si el total no se conoce, pase `hayMas` (y `enPagina`, filas de la página) en vez de `total`: muestra «Mostrando 11–20» y solo «siguiente». */
export default function Paginador({ total, hayMas, enPagina, pagina, porPagina, onPagina, onPorPagina, opciones = [10, 20, 50] }: {
  total?: number; hayMas?: boolean; enPagina?: number; pagina: number; porPagina: number; onPagina: (p: number) => void; onPorPagina?: (n: number) => void; opciones?: number[];
}) {
  const conocido = total !== undefined;
  const paginas = conocido ? Math.max(1, Math.ceil(total / porPagina)) : pagina + (hayMas ? 1 : 0);
  const actual = conocido ? Math.min(pagina, paginas) : pagina;
  const filas = conocido ? total : enPagina ?? porPagina;
  const desde = filas === 0 ? 0 : (actual - 1) * porPagina + 1;
  const hasta = conocido ? Math.min(total, actual * porPagina) : (actual - 1) * porPagina + filas;
  const haySiguiente = actual < paginas;
  const hayNav = conocido ? paginas > 1 : actual > 1 || !!hayMas;

  // Números visibles: primera, última y las vecinas de la actual, con «…» en los saltos.
  const numeros: (number | "…")[] = [];
  if (conocido) {
    for (let p = 1; p <= paginas; p++) {
      if (p === 1 || p === paginas || Math.abs(p - actual) <= 1) numeros.push(p);
      else if (numeros[numeros.length - 1] !== "…") numeros.push("…");
    }
  }

  const boton = "!min-h-0 h-9 min-w-9 px-3 rounded-md border text-sm font-semibold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed focus-visible:!outline-[#c27c1e]";
  const neutro = "border-slate-300 bg-white text-slate-800 hover:bg-papel";
  return (
    <nav aria-label="Paginación" className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-300 text-sm text-slate-700 tabular-nums">
      <div className="flex items-center gap-3">
        <span>Mostrando <strong className="text-slate-900">{desde}–{hasta}</strong>{conocido && <> de <strong className="text-slate-900">{total}</strong></>}</span>
        {onPorPagina && (
          <label className="flex items-center gap-1.5">
            <span className="sr-only sm:not-sr-only">Filas</span>
            <select value={porPagina} onChange={(e) => onPorPagina(Number(e.target.value))} aria-label="Filas por página"
              className="!min-h-0 !h-11 sm:!h-9 !w-auto !py-0 !px-2 text-sm">
              {opciones.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          </label>
        )}
      </div>
      {hayNav && (
        <div className="flex items-center gap-1 sm:hidden">
          <button type="button" onClick={() => onPagina(actual - 1)} disabled={actual === 1} className={`${boton} ${neutro} !h-11 !min-w-11`} aria-label="Página anterior">‹</button>
          <span className="px-2 font-semibold text-slate-900" aria-label={conocido ? `Página ${actual} de ${paginas}` : `Página ${actual}`}>{conocido ? `${actual} / ${paginas}` : actual}</span>
          <button type="button" onClick={() => onPagina(actual + 1)} disabled={!haySiguiente} className={`${boton} ${neutro} !h-11 !min-w-11`} aria-label="Página siguiente">›</button>
        </div>
      )}
      {hayNav && (
        <div className="hidden sm:flex items-center gap-1">
          <button type="button" onClick={() => onPagina(actual - 1)} disabled={actual === 1} className={`${boton} ${neutro}`} aria-label="Página anterior">‹</button>
          {conocido ? numeros.map((n, i) =>
            n === "…" ? (
              <span key={`e${i}`} className="px-1 text-slate-500" aria-hidden>…</span>
            ) : (
              <button key={n} type="button" onClick={() => onPagina(n)} aria-current={n === actual ? "page" : undefined}
                className={`${boton} ${n === actual ? "border-[#c27c1e] bg-[#c27c1e]/15 text-slate-900 border-b-2" : neutro}`}>{n}</button>
            )
          ) : <span className="px-2 font-semibold text-slate-900" aria-current="page">Página {actual}</span>}
          <button type="button" onClick={() => onPagina(actual + 1)} disabled={!haySiguiente} className={`${boton} ${neutro}`} aria-label="Página siguiente">›</button>
        </div>
      )}
    </nav>
  );
}
