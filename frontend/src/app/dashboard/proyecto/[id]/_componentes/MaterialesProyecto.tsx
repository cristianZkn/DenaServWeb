"use client";

/** Sección «Desglose»: materiales del proyecto en una tabla con grupos (etapas y agregados), búsqueda y paginación guardada en la URL. */
import { useState } from "react";
import Icono from "@/components/ui/Icono";
import Paginador from "@/components/ui/Paginador";
import TablaResponsiva, { type Columna } from "@/components/ui/TablaResponsiva";
import { usePaginacionUrl } from "@/hooks/usePaginacionUrl";
import { urlSegura } from "@/lib/url";
import { clp, type Detalle } from "./comun";
import { contiene, normalizar } from "@/lib/buscar";

interface LineaMaterial {
  id: number;
  etapa_obra: string;
  cantidad_calculada: number;
  subtotal_costo: number;
  es_adicional?: boolean;
  catalogo_tipo?: {
    nombre: string;
    unidad_medida: string;
    m2_por_unidad?: number;
    fuente_url?: string;
    proveedor?: { razon_social: string } | null;
  } | null;
}
const ETAPA: Record<string, string> = { ETAPA_1: "Etapa 1", ETAPA_2: "Etapa 2" };

export default function MaterialesProyecto({ cot }: { cot: Detalle }) {
  const lineas = (cot.detalles_insumo ?? []) as unknown as LineaMaterial[];
  const obra = cot as unknown as { modo_tarifas?: boolean; n_trabajadores?: number; dias_obra?: number; lleva_radier?: boolean };
  const agregados = lineas.filter((l) => l.es_adicional);
  const desglose = lineas.filter((l) => !l.es_adicional);
  const etapas = Array.from(new Set(desglose.map((l) => l.etapa_obra || "ETAPA_1"))).sort();
  const suma = (ls: LineaMaterial[]) => ls.reduce((t, l) => t + Number(l.subtotal_costo), 0);
  const unidad = (l: LineaMaterial) => {
    const u = (l.catalogo_tipo?.unidad_medida ?? "").toLowerCase();
    return (l.catalogo_tipo?.m2_por_unidad ?? 0) > 0 || u === "m2" ? "m²" : u;
  };
  const cantidad = (l: LineaMaterial) => `${Number(l.cantidad_calculada).toLocaleString("es-CL", { maximumFractionDigits: 2 })} ${unidad(l)}`;

  const grupos = [
    ...etapas.map((e) => ({ clave: e, nombre: ETAPA[e] ?? e, ayuda: "Desglose calculado según los m² de la casa, para organizar las compras.", filas: desglose.filter((l) => (l.etapa_obra || "ETAPA_1") === e) })),
    ...(agregados.length ? [{ clave: "AGREGADOS", nombre: "Elegidos al cotizar", ayuda: "Los que se eligieron al cotizar: suman al valor de la obra.", filas: agregados }] : []),
  ];
  const [clave, setClave] = useState("");
  const [busca, setBusca] = useState("");
  const { pagina, porPagina, setPagina, setPorPagina } = usePaginacionUrl([10, 20, 50]);
  const grupo = grupos.find((g) => g.clave === clave) ?? grupos[0];
  const q = normalizar(busca.trim());
  const filtradas = grupo ? grupo.filas.filter((l) => contiene(`${l.catalogo_tipo?.nombre ?? ""} ${l.catalogo_tipo?.proveedor?.razon_social ?? ""}`, q)) : [];
  const visibles = filtradas.slice((pagina - 1) * porPagina, pagina * porPagina);

  const columnas: Columna<LineaMaterial>[] = [
    { clave: "material", titulo: "Material", principal: true, render: (l) => l.catalogo_tipo?.fuente_url
      ? <a href={urlSegura(l.catalogo_tipo.fuente_url)} target="_blank" rel="noreferrer" className="hover:underline">{l.catalogo_tipo.nombre}<Icono nombre="externo" className="ml-1 -mt-0.5 inline h-3.5 w-3.5" /></a>
      : (l.catalogo_tipo?.nombre ?? "Material eliminado") },
    { clave: "proveedor", titulo: "Proveedor", render: (l) => l.catalogo_tipo?.proveedor?.razon_social ?? "—" },
    { clave: "cantidad", titulo: "Cantidad", alinear: "der", render: cantidad },
    { clave: "costo", titulo: "Costo", alinear: "der", render: (l) => <strong>{clp(l.subtotal_costo)}</strong> },
  ];

  return (
    <div className="space-y-4">
      {(cot.revestimiento || cot.base_terreno || obra.modo_tarifas) && (
        <p className="text-sm text-slate-700">
          {cot.revestimiento && <>Material exterior: <strong>{cot.revestimiento.nombre}</strong>. </>}
          {cot.base_terreno && <>Base: <strong>{cot.base_terreno.nombre}</strong>. </>}
          {obra.modo_tarifas && <><strong>{obra.n_trabajadores ?? 0}</strong> {obra.n_trabajadores === 1 ? "trabajador" : "trabajadores"} · <strong>{obra.dias_obra ?? 0}</strong> días de construcción{obra.lleva_radier ? " · lleva radier o base" : ""}.</>}
        </p>
      )}
      {lineas.length === 0 ? (
        <p className="py-6 text-slate-600">Este proyecto no tiene una lista de materiales registrada.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <p className="text-sm text-slate-600">{lineas.length} materiales · total <strong className="tabular-nums text-slate-900">{clp(suma(lineas))}</strong></p>
            <div className="w-full sm:w-72">
              <input type="search" aria-label="Buscar material o proveedor" placeholder="Buscar material o proveedor…" value={busca}
                onChange={(e) => { setBusca(e.target.value); setPagina(1); }} />
            </div>
          </div>
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Grupos de materiales">
            {grupos.map((g) => (
              <button key={g.clave} type="button" role="tab" aria-selected={g.clave === grupo.clave}
                onClick={() => { setClave(g.clave); setPagina(1); }}
                className={`segmento ${g.clave === grupo.clave ? "segmento-on" : ""}`}>
                {g.nombre} <span className="opacity-70">({g.filas.length})</span>
              </button>
            ))}
          </div>
          <p className="text-sm text-slate-600">{grupo.ayuda} Subtotal del grupo: <strong className="tabular-nums text-slate-900">{clp(suma(grupo.filas))}</strong></p>
          <TablaResponsiva columnas={columnas} filas={visibles} claveFila={(l) => l.id} leyenda={`Materiales de ${grupo.nombre}`}
            vacio={<p className="py-8 text-center text-slate-600">No hay materiales que coincidan con la búsqueda.</p>} />
          <Paginador total={filtradas.length} pagina={pagina} porPagina={porPagina} onPagina={setPagina} onPorPagina={setPorPagina} />
        </>
      )}
    </div>
  );
}
