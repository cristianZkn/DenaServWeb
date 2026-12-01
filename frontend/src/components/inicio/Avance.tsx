"use client";

import Link from "next/link";
import { BarraAvance } from "@/components/graficos";
import Paginador from "@/components/Paginador";
import TablaResponsiva from "@/components/TablaResponsiva";
import { FilasCargando } from "@/components/Cargando";
import { ErrorLista } from "@/components/ControlesLista";
import { usePaginacionUrl } from "@/lib/usePaginacionUrl";
import { FiltrosGrafico, useFiltros } from "./Filtros";
import { conFiltros, useCarga } from "./datos";

interface Obra { id: number; codigo_cotizacion: string; cliente_nombre: string; avance: number }
const OPCIONES = [10, 20, 50];

/** Avance de obras: la API entrega la lista completa, se pagina en el cliente. Requiere <Suspense> arriba. */
export default function Avance() {
  const { pagina, porPagina, setPagina, setPorPagina } = usePaginacionUrl(OPCIONES, 10);
  const f = useFiltros(() => setPagina(1));
  const { datos, estado, error, recargar } = useCarga<Obra[]>(conFiltros("/api/cotizaciones/progreso/", f.qs));
  const filas = datos ?? [];
  const paginas = Math.max(1, Math.ceil(filas.length / porPagina));
  const actual = Math.min(pagina, paginas);
  const visibles = filas.slice((actual - 1) * porPagina, actual * porPagina);
  const refrescando = estado === "refrescando";

  return (
    <section className="superficie" aria-labelledby="av-titulo" aria-busy={estado === "cargando" || refrescando}>
      <h2 id="av-titulo" className="text-lg font-bold text-slate-900">Avance de obras en ejecución</h2>
      <p className="text-sm text-slate-600">Todas las obras en ejecución, sin importar el período. El avance es el porcentaje de obra terminada.</p>
      <div className="mt-2 flex flex-wrap items-center gap-2"><FiltrosGrafico f={f} /></div>
      <div className="mt-3">
        {estado === "cargando" && <FilasCargando filas={5} columnas={3} />}
        {estado === "error" && <ErrorLista texto={error || "No se pudo cargar el avance de las obras."} onReintentar={recargar} />}
        {(estado === "listo" || refrescando) && (
          <div className={refrescando ? "opacity-50 transition-opacity" : "transition-opacity"}>
            <TablaResponsiva<Obra>
              leyenda="Avance de obras en ejecución"
              columnas={[
                { clave: "cliente_nombre", titulo: "Cliente", principal: true, render: (o) => <Link href={`/dashboard/proyecto/${o.id}`} className="text-blue-900 underline-offset-2 hover:underline">{o.cliente_nombre}</Link> },
                { clave: "codigo_cotizacion", titulo: "Código" },
                { clave: "avance", titulo: "Avance", render: (o) => <div className="min-w-40"><BarraAvance valor={Number(o.avance)} etiqueta="Avance" /></div> },
              ]}
              filas={visibles} claveFila={(o) => o.id}
              vacio={<p className="text-slate-600">{f.activo ? "Ninguna obra coincide con los filtros." : "No hay obras en ejecución. Cuando se pague por completo el anticipo (40 %) de un proyecto, pasará a «En ejecución» y aparecerá aquí."}</p>} />
            {filas.length > 0 && <Paginador total={filas.length} pagina={actual} porPagina={porPagina} onPagina={setPagina} onPorPagina={setPorPagina} opciones={OPCIONES} />}
          </div>
        )}
      </div>
    </section>
  );
}
