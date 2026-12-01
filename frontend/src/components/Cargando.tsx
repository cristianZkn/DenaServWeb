/** Regla de nivel indeterminada: línea ámbar con burbuja que recorre el borde superior del contenedor (el padre debe ser `relative`). */
export function ReglaNivel({ etiqueta = "Cargando" }: { etiqueta?: string }) {
  return (
    <div role="progressbar" aria-busy="true" aria-label={etiqueta} className="pointer-events-none absolute inset-x-0 top-0 h-2.5 overflow-hidden">
      <span className="regla-viaje absolute inset-y-0 left-0 block">
        <span className="absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 bg-ambar" />
        <span className="regla-burbuja absolute right-0 top-1/2 h-2 w-2 -translate-y-1/2 rounded-full bg-ambar" />
      </span>
    </div>
  );
}

const ALTURAS = [0.45, 0.7, 0.55, 0.9, 0.65, 0.8, 0.5, 0.75]; // fijas: el dibujo no cambia entre renders

/** Marcador de un gráfico mientras se calcula: barras que se vierten o una línea que se traza. Ocupa el mismo alto que el gráfico final. */
export function GraficoCargando({ tipo = "barras", texto = "Cargando gráfico…", height = 220 }: { tipo?: "barras" | "linea"; texto?: string; height?: number }) {
  return (
    <div role="status" aria-live="polite" className="relative">
      <ReglaNivel etiqueta={texto} />
      <svg viewBox="0 0 400 100" preserveAspectRatio="none" width="100%" height={height} aria-hidden className="block pt-3 text-slate-300">
        <line x1="0" x2="400" y1="99" y2="99" stroke="currentColor" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        {tipo === "barras"
          ? ALTURAS.map((h, i) => <rect key={i} x={12 + i * 48} y={100 - h * 96} width="30" height={h * 96} rx="2" fill="var(--color-serie-1)" opacity="0.35" className="vertido" style={{ animationDelay: `${i * 0.12}s` }} />)
          : <path d="M0 80 C40 60 70 85 110 55 S180 30 220 50 S300 75 340 35 S385 25 400 20" pathLength={1} fill="none" stroke="var(--color-serie-1)" strokeWidth="2.5" strokeLinecap="round" vectorEffect="non-scaling-stroke" className="trazo" />}
      </svg>
      <p className="mt-1 text-sm text-slate-600">{texto}</p>
    </div>
  );
}

/** Esqueleto con forma de tabla. */
export function FilasCargando({ filas = 5, columnas = 4 }: { filas?: number; columnas?: number }) {
  return (
    <div role="status" aria-busy="true" className="space-y-3">
      <span className="sr-only">Cargando datos…</span>
      {Array.from({ length: filas + 1 }, (_, i) => (
        <div key={i} aria-hidden className="grid gap-4" style={{ gridTemplateColumns: `repeat(${columnas}, minmax(0, 1fr))` }}>
          {Array.from({ length: columnas }, (_, j) => <span key={j} className={`esqueleto block ${i === 0 ? "h-3 w-2/3" : "h-5"}`} style={{ animationDelay: `${(i + j) * 0.06}s` }} />)}
        </div>
      ))}
    </div>
  );
}
