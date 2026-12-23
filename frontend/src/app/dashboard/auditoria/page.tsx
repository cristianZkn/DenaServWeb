"use client";

import Link from "next/link";
import { Suspense, useCallback, useEffect, useState } from "react";
import EncabezadoPagina from "@/components/ui/EncabezadoPagina";
import Insignia from "@/components/ui/Insignia";
import Icono, { type NombreIcono } from "@/components/ui/Icono";
import Paginador from "@/components/ui/Paginador";
import TablaResponsiva from "@/components/ui/TablaResponsiva";
import { FilasCargando } from "@/components/ui/Cargando";
import { ErrorLista, ZonaLista } from "@/components/ui/ControlesLista";
import { usePaginacionUrl } from "@/hooks/usePaginacionUrl";
import { useParamsUrl } from "@/hooks/useParamsUrl";

interface Registro {
  id: number;
  usuario_nombre: string;
  accion: "CREAR" | "MODIFICAR" | "ELIMINAR" | "EXPORTAR" | "INGRESO" | "RECHAZO" | "ACTUALIZAR";
  entidad: string;
  entidad_id: number;
  detalle: string;
  fecha: string;
  cotizacion_id: number | null;
}

/** Pantalla donde se ve el cambio: el proyecto (cotización, hitos, pagos, obra, bitácora) o la lista de la entidad. */
const destino = (r: Registro): string | null => {
  if (r.cotizacion_id) return `/dashboard/proyecto/${r.cotizacion_id}`;
  const lista: Record<string, string> = {
    Proveedor: "/dashboard/proveedores", CatalogoTipo: "/dashboard/catalogos", Usuario: "/dashboard/usuarios",
    PortafolioProyecto: "/dashboard/portafolio", CasaCatalogo: "/dashboard/portafolio", Tarifa: "/dashboard/tarifas",
    PermisoOperador: "/dashboard/permisos", Precios: "/dashboard/catalogos", TipoArriendo: "/dashboard/tarifas", Combustible: "/dashboard/tarifas",
  };
  return r.accion === "EXPORTAR" ? "/dashboard/reportes" : lista[r.entidad] ?? null;
};

const OPCIONES = [20, 50, 100];
const ENTIDADES: [string, string][] = [
  ["Cotizacion", "Cotizaciones"], ["HitoPago", "Hitos de pago"], ["DetalleRegistro", "Pagos registrados"], ["ObraEjecucion", "Obras"],
  ["BitacoraAvance", "Bitácora"], ["Proveedor", "Proveedores"], ["CatalogoTipo", "Materiales"], ["Usuario", "Usuarios"],
  ["PortafolioProyecto", "Portafolio"], ["CasaCatalogo", "Catálogo de casas"], ["Tarifa", "Tarifas"], ["TipoArriendo", "Arriendos"], ["Combustible", "Combustibles"], ["ContratoNotarial", "Contratos"],
  ["PermisoOperador", "Permisos del Operador"], ["Sesion", "Inicios de sesión"], ["Precios", "Sincronización de precios"],
];
const ACCIONES: Record<Registro["accion"], { texto: string; tono: "verde" | "azul" | "rojo" | "ambar"; icono: NombreIcono }> = {
  CREAR: { texto: "Creó", tono: "verde", icono: "mas" }, MODIFICAR: { texto: "Modificó", tono: "azul", icono: "lapiz" },
  ELIMINAR: { texto: "Eliminó", tono: "rojo", icono: "cerrar" }, EXPORTAR: { texto: "Exportó", tono: "ambar", icono: "externo" },
  INGRESO: { texto: "Inició sesión", tono: "verde", icono: "check" }, RECHAZO: { texto: "Ingreso rechazado", tono: "rojo", icono: "alerta" },
  ACTUALIZAR: { texto: "Actualizó precios", tono: "azul", icono: "dolar" },
};
/** Registros que no apuntan a una fila concreta: no se muestra «n.º». */
const sinNumero = (r: Registro) => r.accion === "EXPORTAR" || r.entidad === "Sesion" || r.entidad === "Precios" || r.entidad === "Combustible";
const nombreEntidad = (e: string) => ENTIDADES.find(([k]) => k === e)?.[1] ?? e;

/** Historial del sistema (solo Admin): quién creó, modificó o eliminó qué, inicios de sesión y sincronizaciones de precios. */
export default function AuditoriaPage() {
  return <Suspense fallback={<FilasCargando />}><Auditoria /></Suspense>;
}

function Auditoria() {
  const { params, escribir } = useParamsUrl();
  const { pagina, porPagina, setPagina, setPorPagina } = usePaginacionUrl(OPCIONES, 50);
  const entidad = params.get("entidad") ?? "";
  const accion = params.get("accion") ?? "";
  const fechaDesde = params.get("fecha_desde") ?? "";
  const fechaHasta = params.get("fecha_hasta") ?? "";
  const [registros, setRegistros] = useState<Registro[]>([]);
  const [hayMas, setHayMas] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [listo, setListo] = useState(false);
  const [error, setError] = useState("");

  const cargar = useCallback(async () => {
    setCargando(true);
    setError("");
    // Se pide una fila de más para saber si existe una página siguiente (el servidor no informa el total).
    const q = new URLSearchParams({ limite: String(porPagina + 1), desde: String((pagina - 1) * porPagina) });
    if (entidad) q.set("entidad", entidad);
    if (accion) q.set("accion", accion);
    if (fechaDesde) q.set("fecha_desde", fechaDesde);
    if (fechaHasta) q.set("fecha_hasta", fechaHasta);
    try {
      const r = await fetch(`/api/auditoria/?${q}`);
      if (!r.ok) throw new Error();
      const datos: Registro[] = await r.json();
      setHayMas(datos.length > porPagina);
      setRegistros(datos.slice(0, porPagina));
      setListo(true);
    } catch {
      setError("No se pudo cargar el historial de cambios.");
    } finally {
      setCargando(false);
    }
  }, [entidad, accion, fechaDesde, fechaHasta, pagina, porPagina]);

  useEffect(() => {
    void Promise.resolve().then(cargar);
  }, [cargar]);

  const filtrado = entidad !== "" || accion !== "" || fechaDesde !== "" || fechaHasta !== "";

  return (
    <div className="space-y-5">
      <EncabezadoPagina icono="documento" titulo="Auditoría" descripcion="Historial de cambios y accesos." />

      <div className="superficie space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="au-entidad" className="mb-1 block text-sm font-semibold text-slate-700">Qué se cambió</label>
          <select id="au-entidad" value={entidad} onChange={(e) => escribir({ entidad: e.target.value || null, pagina: null })} >
            <option value="">Todo</option>
            {ENTIDADES.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="au-accion" className="mb-1 block text-sm font-semibold text-slate-700">Acción</label>
          <select id="au-accion" value={accion} onChange={(e) => escribir({ accion: e.target.value || null, pagina: null })} >
            <option value="">Todas</option>
            {Object.entries(ACCIONES).map(([k, a]) => <option key={k} value={k}>{a.texto}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="au-desde" className="mb-1 block text-sm font-semibold text-slate-700">Desde</label>
          <input id="au-desde" type="date" value={fechaDesde} max={fechaHasta || undefined}
            onChange={(e) => escribir({ fecha_desde: e.target.value || null, pagina: null })} />
        </div>
        <div>
          <label htmlFor="au-hasta" className="mb-1 block text-sm font-semibold text-slate-700">Hasta</label>
          <input id="au-hasta" type="date" value={fechaHasta} min={fechaDesde || undefined}
            onChange={(e) => escribir({ fecha_hasta: e.target.value || null, pagina: null })} />
        </div>
        {filtrado && (
          <button type="button" className="btn btn-secundario"
            onClick={() => escribir({ entidad: null, accion: null, fecha_desde: null, fecha_hasta: null, pagina: null })}>Quitar filtros</button>
        )}
      </div>

      {error && <ErrorLista texto={error} onReintentar={cargar} />}
      {!listo && !error ? <FilasCargando columnas={4} /> : listo && (
        <ZonaLista recargando={cargando}>
          <TablaResponsiva<Registro> leyenda="Historial de cambios, del más reciente al más antiguo" filas={registros} claveFila={(r) => r.id}
            vacio={<p className="py-8 text-center text-slate-600">{filtrado ? "No hay cambios registrados con ese filtro." : "Aún no hay cambios registrados."}</p>}
            columnas={[
              { clave: "fecha", titulo: "Fecha", principal: true, render: (r) => new Date(r.fecha).toLocaleString("es-CL", { dateStyle: "short", timeStyle: "short" }) },
              { clave: "usuario_nombre", titulo: "Usuario" },
              { clave: "accion", titulo: "Acción", render: (r) => <Insignia tono={ACCIONES[r.accion].tono}><Icono nombre={ACCIONES[r.accion].icono} className="h-3 w-3" />{ACCIONES[r.accion].texto}</Insignia> },
              { clave: "detalle", titulo: "Detalle", render: (r) => (
                <span className="font-normal">
                  {destino(r) && r.accion !== "ELIMINAR" ? (
                    <Link href={destino(r)!} className="inline-flex min-h-11 items-center font-semibold text-blue-800 underline underline-offset-2 hover:text-blue-900 md:min-h-0">
                      {nombreEntidad(r.entidad)}{sinNumero(r) ? "" : ` n.º ${r.entidad_id}`}: ver
                    </Link>
                  ) : (
                    <span className="font-semibold text-slate-800">{nombreEntidad(r.entidad)}{sinNumero(r) ? "" : ` n.º ${r.entidad_id}`}</span>
                  )}
                  <span className="block break-words text-slate-600">{r.detalle}</span>
                </span>
              ) },
            ]} />
          {registros.length > 0 && <Paginador hayMas={hayMas} enPagina={registros.length} pagina={pagina} porPagina={porPagina} onPagina={setPagina} onPorPagina={setPorPagina} opciones={OPCIONES} />}
        </ZonaLista>
      )}
      </div>
    </div>
  );
}
