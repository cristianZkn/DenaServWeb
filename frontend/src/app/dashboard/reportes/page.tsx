"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import EncabezadoPagina from "@/components/ui/EncabezadoPagina";
import FiltroPeriodo from "@/components/ui/FiltroPeriodo";
import Paginador from "@/components/ui/Paginador";
import TablaResponsiva from "@/components/ui/TablaResponsiva";
import { FilasCargando } from "@/components/ui/Cargando";
import { BTN_PRIMARIO, BTN_SECUNDARIO, ErrorLista } from "@/components/ui/ControlesLista";
import { useCarga } from "@/components/inicio/datos";
import { usePaginacionUrl } from "@/hooks/usePaginacionUrl";
import { parsePeriodo, toRango } from "@/lib/periodo";
import { usePermiso } from "@/lib/rol";

type Tipo = "operativo" | "gerencial" | "periodo";
type Formato = "xlsx" | "pdf" | "csv";
interface Columna { clave: string; titulo: string; tipo: string }
interface Reporte {
  titulo: string; columnas: Columna[]; filas: (string | number | null)[][]; totales: Record<string, number>;
  filtros: string[]; total_filas: number; pagina: number; por_pagina: number;
}

const TIPOS: { clave: Tipo; texto: string; ayuda: string; soloAdmin?: boolean }[] = [
  { clave: "operativo", texto: "Operativo", ayuda: "Detalle de cada cotización: total, lo cobrado, el saldo y el avance de la obra." },
  { clave: "gerencial", texto: "Gerencial", ayuda: "Ganancia por trimestre y estado, con totales y gráfico (solo se ve en el PDF).", soloAdmin: true },
  { clave: "periodo", texto: "Por período", ayuda: "Pagos recibidos por mes y método dentro del período elegido." },
];
const ESTADOS = [["", "Todos"], ["BORRADOR", "Cotizado"], ["ACEPTADA", "En ejecución"], ["FINALIZADA", "Terminada"]];
const FORMATOS: [Formato, string][] = [["xlsx", "Excel"], ["pdf", "PDF"], ["csv", "CSV"]];
const OPCIONES = [20, 50, 100];
const NUMERICAS = ["pesos", "numero", "porcentaje"];

const pesos = (n: number) => "$" + Math.round(n).toLocaleString("es-CL");
const fecha = (iso: string) => iso.slice(0, 10).split("-").reverse().join("-");
function celda(v: string | number | null, tipo: string) {
  if (v === null || v === "") return "";
  if (tipo === "pesos") return pesos(Number(v));
  if (tipo === "porcentaje") return `${Math.round(Number(v))} %`;
  if (tipo === "fecha") return fecha(String(v));
  if (tipo === "mes") return String(v).slice(5, 7) + "-" + String(v).slice(0, 4);
  if (tipo === "numero") return Number(v).toLocaleString("es-CL");
  return String(v);
}

type Fila = Record<string, string>;

/** Tabla de un tipo de reporte. Vive con `key={tipo}` para no mostrar columnas del tipo anterior. */
function Tabla({ url, tipo, pagina, porPagina, onPagina, onPorPagina }: { url: string; tipo: Tipo; pagina: number; porPagina: number; onPagina: (p: number) => void; onPorPagina: (n: number) => void }) {
  const { datos, estado, error, recargar } = useCarga<Reporte>(url);
  const cargando = estado === "cargando", refrescando = estado === "refrescando";
  const cols = datos?.columnas ?? [];
  const columnas = cols.map((c, i) => ({
    clave: c.clave, titulo: c.titulo, principal: i === 0, alinear: NUMERICAS.includes(c.tipo) ? ("der" as const) : ("izq" as const),
  }));
  const filas: Fila[] = (datos?.filas ?? []).map((f, i) => Object.fromEntries([["_i", String(i)], ...f.map((v, k) => [cols[k].clave, celda(v, cols[k].tipo)])]));
  const totales = datos ? cols.filter((c) => c.clave in datos.totales).map((c) => ({ titulo: c.titulo, valor: celda(datos.totales[c.clave], c.tipo) })) : [];

  return (
    <section aria-labelledby="rp-titulo" aria-busy={cargando || refrescando}>
      <h2 id="rp-titulo" className="text-lg font-bold text-slate-900">{datos?.titulo ?? "Reporte"}</h2>
      {datos && <p className="text-sm text-slate-600">{datos.filtros.join(" · ")}</p>}
      <p className="solo-imprimir text-sm text-slate-600">Emitido el {new Date().toLocaleDateString("es-CL")}</p>
      <div className="mt-3">
        {cargando && <FilasCargando filas={6} columnas={5} />}
        {estado === "error" && <ErrorLista texto={error || "No se pudo cargar el reporte."} onReintentar={recargar} />}
        {datos && estado !== "cargando" && estado !== "error" && (
          <div className={refrescando ? "opacity-50 transition-opacity" : "transition-opacity"}>
            {/* Totales de todo el reporte (no solo de la página visible), arriba y a la vista antes de la tabla */}
            {filas.length > 0 && totales.length > 0 && (
              <section aria-label="Totales del reporte" className="mb-4 rounded-md border border-green-200 bg-green-50 px-4 py-3">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-green-800">Totales del reporte</h3>
                <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 lg:grid-cols-5">
                  {totales.map((t) => (
                    <div key={t.titulo}>
                      <dt className="text-sm text-green-900">{t.titulo}</dt>
                      <dd className="text-lg font-semibold text-green-950 tabular-nums">{t.valor}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            )}
            <TablaResponsiva<Fila> leyenda={datos.titulo} columnas={columnas} filas={filas} claveFila={(f) => f._i}
              vacio={<p className="text-slate-600">No hay datos con esos filtros.</p>} />
            {tipo === "operativo" && <div className="no-imprimir"><Paginador total={datos.total_filas} pagina={pagina} porPagina={porPagina} onPagina={onPagina} onPorPagina={onPorPagina} opciones={OPCIONES} /></div>}
          </div>
        )}
      </div>
    </section>
  );
}

/** Reportes con periodo global, resumen visual, tabla paginada, exportación a Excel, PDF y CSV, e impresión limpia (ver @media print en globals.css). */
function Reportes() {
  const verGerencial = usePermiso("reporte_gerencial");
  const { desde, hasta } = toRango(parsePeriodo(useSearchParams()));
  const { pagina, porPagina, setPagina, setPorPagina } = usePaginacionUrl(OPCIONES, 20);
  const [tipo, setTipo] = useState<Tipo>("operativo");
  const [estado, setEstado] = useState("");
  const [texto, setTexto] = useState("");
  const [buscar, setBuscar] = useState("");
  const [exportando, setExportando] = useState<Formato | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const t = setTimeout(() => setBuscar(texto.trim()), 300);
    return () => clearTimeout(t);
  }, [texto]);

  const filtros = (q: URLSearchParams) => {
    q.set("desde", desde); q.set("hasta", hasta);
    if (tipo === "operativo") {
      if (estado) q.set("estado", estado);
      if (buscar) q.set("buscar", buscar);
    }
    return q;
  };
  const consulta = (formato: string) => {
    const q = filtros(new URLSearchParams({ formato }));
    if (formato === "json") { q.set("pagina", String(pagina)); q.set("por_pagina", String(porPagina)); }
    return `/api/reportes/${tipo}/?${q}`;
  };

  const exportar = async (formato: Formato) => {
    setExportando(formato);
    setError("");
    try {
      const r = await fetch(consulta(formato));
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).message || "No se pudo generar el archivo.");
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = /filename="([^"]+)"/.exec(r.headers.get("Content-Disposition") || "")?.[1] || `reporte.${formato}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo generar el archivo.");
    } finally {
      setExportando(null);
    }
  };

  const tipos = TIPOS.filter((t) => !t.soloAdmin || verGerencial);
  const actual = TIPOS.find((t) => t.clave === tipo)!;
  const campo = "block text-sm font-semibold text-slate-700 mb-1";
  return (
    <div className="space-y-6">
      <div className="no-imprimir space-y-4">
        <EncabezadoPagina icono="documento" titulo="Reportes" descripcion="Consulte, exporte a Excel, PDF o CSV e imprima el período que elija." />
        <FiltroPeriodo />
      </div>

      {/* Pestañas en una sola línea; en pantallas angostas se deslizan de lado en vez de saltar de línea */}
      <div role="tablist" aria-label="Tipo de reporte" className="no-imprimir flex gap-2 overflow-x-auto border-b border-borde-fuerte">
        {tipos.map((t) => (
          <button key={t.clave} type="button" role="tab" aria-selected={tipo === t.clave} onClick={() => { setTipo(t.clave); setPagina(1); }}
            className={`!min-h-0 shrink-0 whitespace-nowrap px-4 py-3 text-base font-bold border-b-2 -mb-px cursor-pointer ${tipo === t.clave ? "border-amber-500 text-blue-900" : "border-transparent text-slate-600 hover:text-blue-800"}`}>
            {t.texto}
          </button>
        ))}
      </div>
      <p className="no-imprimir text-slate-600">{actual.ayuda}</p>

      <div className="superficie space-y-4">
      <form onSubmit={(e) => e.preventDefault()} className="no-imprimir flex flex-wrap items-end gap-3" aria-label="Filtros del reporte">
        {tipo === "operativo" && (
          <>
            <div className="w-full sm:w-auto">
              <label htmlFor="rp-estado" className={campo}>Estado</label>
              <select id="rp-estado" value={estado} onChange={(e) => { setEstado(e.target.value); setPagina(1); }}>
                {ESTADOS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
              </select>
            </div>
            <div className="min-w-48 flex-1 sm:max-w-sm">
              <label htmlFor="rp-buscar" className={campo}>Cliente o código</label>
              <input id="rp-buscar" type="search" value={texto} maxLength={60} onChange={(e) => { setTexto(e.target.value); setPagina(1); }} placeholder="Ej: González o COT-2026" />
            </div>
            {(estado || texto) && <button type="button" onClick={() => { setEstado(""); setTexto(""); setPagina(1); }} className="btn btn-fantasma">Limpiar ×</button>}
          </>
        )}
        {/* En móvil, rejilla de 2 columnas con botones del mismo ancho; desde sm, fila a la derecha */}
        <div className="grid w-full grid-cols-2 gap-2 sm:ml-auto sm:flex sm:w-auto sm:flex-wrap" role="group" aria-label="Exportar e imprimir">
          {FORMATOS.map(([f, t]) => (
            <button key={f} type="button" disabled={exportando !== null} onClick={() => exportar(f)} className={BTN_PRIMARIO}>
              {exportando === f ? "Generando…" : `Descargar ${t}`}
            </button>
          ))}
          <button type="button" onClick={() => window.print()} className={BTN_SECUNDARIO}>Imprimir</button>
        </div>
      </form>

      {error && <p role="alert" className="rounded-md border-l-4 border-red-500 bg-red-50 p-3 font-semibold text-red-800">{error}</p>}

      <Tabla key={tipo} url={consulta("json")} tipo={tipo} pagina={pagina} porPagina={porPagina} onPagina={setPagina} onPorPagina={setPorPagina} />
      </div>
      <p className="no-imprimir text-xs text-slate-700">El CSV usa «;» como separador de columnas y codificación UTF-8, y se abre directo en Excel. Cada descarga queda registrada con su nombre.</p>
    </div>
  );
}

export default function ReportesPage() {
  return <Suspense fallback={null}><Reportes /></Suspense>;
}
