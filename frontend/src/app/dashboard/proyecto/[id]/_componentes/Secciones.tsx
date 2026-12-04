"use client";

/** Marco de cada sección de la ficha y el índice que permite saltar entre ellas. */
import { useEffect, useRef, useState } from "react";

const SECCIONES = [
  { id: "datos", titulo: "Datos del cliente" },
  { id: "costos", titulo: "Costos y valor" },
  { id: "desglose", titulo: "Desglose" },
  { id: "pagos", titulo: "Hitos de pago" },
  { id: "bitacora", titulo: "Bitácora" },
  { id: "ganancias", titulo: "Ganancias" },
  { id: "historial", titulo: "Historial" },
];

/** Sección: una superficie de papel con título y línea fina. `scroll-mt` deja el título visible bajo el selector fijo. */
export function Seccion({ id, titulo, nota, children }: { id: string; titulo: string; nota?: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-t`} className="superficie scroll-mt-16 lg:scroll-mt-6">
      <div className="mb-4 border-b border-borde pb-2">
        <h2 id={`${id}-t`} className="text-xl text-slate-900">{titulo}</h2>
        {nota && <p className="mt-0.5 text-sm text-slate-600">{nota}</p>}
      </div>
      {children}
    </section>
  );
}

/** Índice de secciones: lateral fijo desde lg; en móvil, fichas con scroll horizontal bajo el encabezado. Resalta la sección visible. */
export function IndiceSecciones() {
  const [activa, setActiva] = useState(SECCIONES[0].id);
  const fichas = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const visibles = new Set<string>();
    const obs = new IntersectionObserver((es) => {
      es.forEach((e) => (e.isIntersecting ? visibles.add(e.target.id) : visibles.delete(e.target.id)));
      const primera = SECCIONES.find((s) => visibles.has(s.id));
      if (primera) setActiva(primera.id);
    }, { rootMargin: "-10% 0px -70% 0px" });
    SECCIONES.forEach((s) => { const el = document.getElementById(s.id); if (el) obs.observe(el); });
    return () => obs.disconnect();
  }, []);
  // En el móvil, centra la ficha de la sección activa
  useEffect(() => {
    const c = fichas.current;
    const el = c?.querySelector<HTMLElement>("[aria-current]");
    if (c && el) c.scrollTo({ left: el.offsetLeft - c.clientWidth / 2 + el.clientWidth / 2, behavior: "smooth" });
  }, [activa]);
  return (
    <>
      <nav aria-label="Secciones del proyecto" className="sticky top-0 z-30 border-b border-borde-fuerte bg-arena/95 backdrop-blur lg:hidden">
        <div ref={fichas} className="flex snap-x gap-2 overflow-x-auto py-2">
          {SECCIONES.map((s) => (
            <a key={s.id} href={`#${s.id}`} aria-current={activa === s.id ? "location" : undefined}
              className={`segmento shrink-0 whitespace-nowrap snap-start ${activa === s.id ? "segmento-on" : ""}`}>{s.titulo}</a>
          ))}
        </div>
      </nav>
      <nav aria-label="Secciones del proyecto" className="sticky top-6 hidden self-start lg:block">
        <ul className="space-y-0.5 border-l border-borde-fuerte text-sm">
          {SECCIONES.map((s) => (
            <li key={s.id}>
              <a href={`#${s.id}`} aria-current={activa === s.id ? "location" : undefined}
                className={`-ml-px block border-l-2 py-1.5 pl-3 ${activa === s.id ? "border-ambar font-semibold text-slate-900" : "border-transparent text-slate-600 hover:text-slate-900"}`}>{s.titulo}</a>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}
