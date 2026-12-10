"use client";

import Link from "next/link";
import { useState } from "react";
import { BarraAvance } from "@/components/graficos";
import Paginador from "@/components/ui/Paginador";
import TablaResponsiva from "@/components/ui/TablaResponsiva";
import { FilasCargando } from "@/components/ui/Cargando";
import { CampoBusqueda, ErrorLista, FiltroSegmentado } from "@/components/ui/ControlesLista";
import { usePaginacionUrl } from "@/hooks/usePaginacionUrl";
import { useParamsUrl } from "@/hooks/useParamsUrl";
import { useCarga } from "./datos";
import { contiene, normalizar } from "@/lib/buscar";

interface Obra { id: number; codigo_cotizacion: string; cliente_nombre: string; avance: number }
const OPCIONES = [10, 20, 50];

// Tramos de avance [desde, hasta): el último incluye el 100 %. Cubren todos los valores, también los con decimales.
const TRAMOS = [
  { k: "TODAS", t: "Todas", desde: 0, hasta: Infinity },
  { k: "INICIO", t: "Menos de 25 %", desde: 0, hasta: 25 },
  { k: "MEDIO", t: "25 a 74 %", desde: 25, hasta: 75 },
  { k: "FINAL", t: "75 % o más", desde: 75, hasta: Infinity },
] as const;
type Tramo = (typeof TRAMOS)[number]["k"];

/** Avance de obras: la API entrega todas las obras en ejecución; la búsqueda, el tramo y la paginación se aplican aquí. Requiere <Suspense> arriba. */
export default function Avance() {
  const { pagina, porPagina, setPagina, setPorPagina } = usePaginacionUrl(OPCIONES, 10);
  const { params } = useParamsUrl();
  const q = normalizar((params.get("q") ?? "").trim());
  const [tramo, setTramo] = useState<Tramo>("TODAS");
  const { datos, estado, error, recargar } = useCarga<Obra[]>("/api/cotizaciones/progreso/");
  const { desde, hasta } = TRAMOS.find((x) => x.k === tramo)!;
  const filas = (datos ?? []).filter((o) => {
    const a = Number(o.avance);
    return a >= desde && a < hasta && contiene(`${o.cliente_nombre} ${o.codigo_cotizacion}`, q);
  });
  const filtrado = tramo !== "TODAS" || q !== "";
  const paginas = Math.max(1, Math.ceil(filas.length / porPagina));
  const actual = Math.min(pagina, paginas);
  const visibles = filas.slice((actual - 1) * porPagina, actual * porPagina);
  const refrescando = estado === "refrescando";

  return (
    <section className="superficie" aria-labelledby="av-titulo" aria-busy={estado === "cargando" || refrescando}>
      <h2 id="av-titulo" className="text-lg font-bold text-slate-900">Avance de obras en ejecución</h2>
      <p className="text-sm text-slate-600">Todas las obras en ejecución, sin importar el período.</p>
      <div className="mt-3 flex flex-wrap items-end gap-x-4 gap-y-3">
        <CampoBusqueda etiqueta="Buscar obra" placeholder="Cliente o código" id="av-buscar" />
        <FiltroSegmentado<Tramo> etiqueta="Avance" valor={tramo} onChange={(k) => { setTramo(k); setPagina(1); }}
          opciones={TRAMOS.map(({ k, t }) => ({ k, t }))} />
      </div>
      <div className="mt-3">
        {estado === "cargando" && <FilasCargando filas={5} columnas={3} />}
        {estado === "error" && <ErrorLista texto={error || "No se pudo cargar el avance de las obras."} onReintentar={recargar} />}
        {(estado === "listo" || refrescando) && (
          <div className={refrescando ? "opacity-50 transition-opacity" : "transition-opacity"}>
            <TablaResponsiva<Obra>
              leyenda="Avance de obras en ejecución"
              columnas={[
                { clave: "cliente_nombre", titulo: "Cliente", principal: true, render: (o) => <Link href={`/dashboard/proyecto/${o.id}`} className="inline-flex min-h-11 items-center text-blue-900 underline-offset-2 hover:underline md:min-h-0">{o.cliente_nombre}</Link> },
                { clave: "codigo_cotizacion", titulo: "Código" },
                { clave: "avance", titulo: "Avance", render: (o) => <div className="min-w-40"><BarraAvance valor={Number(o.avance)} etiqueta="Avance" /></div> },
              ]}
              filas={visibles} claveFila={(o) => o.id}
              vacio={<p className="text-slate-600">{filtrado ? "Ninguna obra coincide con la búsqueda o el tramo elegido." : "No hay obras en ejecución. Cuando se pague por completo el anticipo (40 %) de un proyecto, pasará a «En ejecución» y aparecerá aquí."}</p>} />
            {filas.length > 0 && <Paginador total={filas.length} pagina={actual} porPagina={porPagina} onPagina={setPagina} onPorPagina={setPorPagina} opciones={OPCIONES} />}
          </div>
        )}
      </div>
    </section>
  );
}
