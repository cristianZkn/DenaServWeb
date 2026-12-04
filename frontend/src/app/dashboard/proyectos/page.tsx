"use client";

import Icono from "@/components/ui/Icono";
import EncabezadoPagina from "@/components/ui/EncabezadoPagina";
import { useDialogo } from "@/components/ui/ConfirmDialog";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Insignia from "@/components/ui/Insignia";
import { diasParaVencer, textoVence, POCOS_DIAS } from "@/lib/vigencia";
import Paginador from "@/components/ui/Paginador";
import TablaResponsiva from "@/components/ui/TablaResponsiva";
import FiltroPeriodo from "@/components/ui/FiltroPeriodo";
import { FilasCargando } from "@/components/ui/Cargando";
import { BTN_PRIMARIO, BTN_SECUNDARIO, CampoBusqueda, ErrorLista, FiltroSegmentado } from "@/components/ui/ControlesLista";
import { ZonaLista } from "@/components/ui/ControlesLista";
import { usePaginacionUrl } from "@/hooks/usePaginacionUrl";
import { useParamsUrl } from "@/hooks/useParamsUrl";
import { useCierreConEsc } from "@/hooks/useCierreConEsc";
import { parsePeriodo, periodoActual, serializarPeriodo, toRango } from "@/lib/periodo";
import { ESTADOS_PROYECTO, etiquetaEstado } from "@/lib/estados";
import PagoModal from "@/components/proyecto/PagoModal";
import { COLOR_ESTADO, ETIQUETA_ESTADO, NOMBRE_HITO, clp, textoBotonPago, type HitoPago } from "@/lib/pagos";

interface CatalogoTipo {
  id: number;
  nombre: string;
  categoria: string;
}

interface Cotizacion {
  id: number;
  codigo_cotizacion: string;
  token_publico: string;
  cliente_nombre: string;
  cliente_telefono: string | null;
  cliente_rut?: string | null;
  direccion_terreno: string;
  superficie_m2: number;
  costo_total: number;
  estado: string;
  tipo_proyecto?: string;
  nivelacion_modalidad?: string;
  nivelacion_m3?: number;
  costo_nivelacion?: number;
  fecha_creacion: string;
  vence_el?: string | null;
  base_terreno?: CatalogoTipo | null;
  revestimiento?: CatalogoTipo | null;
  hitos_pago?: HitoPago[];
}

/** Respuesta de GET /api/cotizaciones/: `conteos` respeta el periodo (para los filtros) y `resumen` cuenta todo (encabezado). */
interface PaginaProyectos {
  items: Cotizacion[];
  total: number;
  pagina: number;
  conteos: Record<string, number>;
  resumen: Record<string, number>;
}

const PAGINA_VACIA: PaginaProyectos = { items: [], total: 0, pagina: 1, conteos: {}, resumen: {} };

/** Medianoche LOCAL de un día YYYY-MM-DD en ISO (con zona), para que el periodo siga el calendario de Chile y no el UTC. */
const inicioDelDia = (dia: string, sumarDias = 0) => {
  const f = new Date(`${dia}T00:00:00`);
  f.setDate(f.getDate() + sumarDias);
  return f.toISOString();
};

const ICONO_ESTADO ={ BORRADOR: "borrador", ACEPTADA: "obra", FINALIZADA: "check-circulo" } as const;
const TONO_ESTADO = { BORRADOR: "ambar", ACEPTADA: "verde", FINALIZADA: "azul" } as const;

export default function ProyectosPage() {
  return <Suspense fallback={<FilasCargando columnas={5} />}><Proyectos /></Suspense>;
}

function Proyectos() {
  const { params, escribir } = useParamsUrl();
  const { pagina, porPagina, setPagina, setPorPagina } = usePaginacionUrl([10, 20, 50], 10);
  const q = (params.get("q") ?? "").trim();
  // Las tarjetas del panel principal llegan con ?estado=BORRADOR | ACEPTADA | FINALIZADA.
  const e = params.get("estado");
  const filtro = e && ESTADOS_PROYECTO.some((x) => x.key === e) ? e : "TODOS";
  // El periodo solo filtra si la dirección lo trae; sin él se ven todos los proyectos.
  const conPeriodo = params.has("periodo");
  const rango = toRango(parsePeriodo(params));
  // Una página del listado: el servidor filtra, cuenta y pagina (ya no se descargan todos los proyectos).
  const [listado, setListado] = useState<PaginaProyectos>(PAGINA_VACIA);
  const [loading, setLoading] = useState(true);
  const [listo, setListo] = useState(false);
  const [error, setError] = useState("");
  const [selectedCotizacion, setSelectedCotizacion] = useState<Cotizacion | null>(null);
  const [modalHitosAbierto, setModalHitosAbierto] = useState(false);
  const [hitos, setHitos] = useState<HitoPago[]>([]);
  const [pagando, setPagando] = useState<HitoPago | null>(null);
  const [hitosCargando, setHitosCargando] = useState(false);

  // Visita técnica al terreno: cubicación del estabilizado (no va en la cotización inicial)
  const [visita, setVisita] = useState<Cotizacion | null>(null);
  const [espesor, setEspesor] = useState(10);
  const [aridoEmpresa, setAridoEmpresa] = useState(true);
  const [previa, setPrevia] = useState<{ m3: number; costo: number; total_nuevo: number } | null>(null);
  const [guardandoVisita, setGuardandoVisita] = useState(false);

  const llamarNivelacion = async (cot: Cotizacion, aplicar: boolean) => {
    const res = await fetch(`/api/cotizaciones/${cot.id}/nivelacion`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ espesor_cm: espesor, arido_empresa: aridoEmpresa, aplicar }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || "Error al calcular");
    return data;
  };

  useEffect(() => {
    if (!visita) return;
    const t = setTimeout(() => {
      llamarNivelacion(visita, false).then(setPrevia).catch(() => setPrevia(null));
    }, 300);
    return () => clearTimeout(t);
  }, [visita, espesor, aridoEmpresa]);

  const abrirVisita = (c: Cotizacion) => {
    setVisita(c);
    setEspesor(10);
    setAridoEmpresa(c.nivelacion_modalidad !== "CLIENTE");
    setPrevia(null);
  };

  const guardarVisita = async () => {
    if (!visita) return;
    setGuardandoVisita(true);
    try {
      await llamarNivelacion(visita, true);
      setVisita(null);
      fetchCotizaciones();
    } catch (error: unknown) {
      void preguntar({
        titulo: "No se pudo guardar",
        mensaje: error instanceof Error ? error.message : "No se pudo guardar la nivelación.",
        soloAviso: true,
      });
    } finally {
      setGuardandoVisita(false);
    }
  };
  const router = useRouter();
  const { preguntar, dialogo } = useDialogo();
  // Esc cierra solo la ventana de más arriba: el pago y la confirmación tienen su propio cierre.
  useCierreConEsc(() => {
    if (pagando || document.querySelector('[role="alertdialog"]')) return;
    if (visita) setVisita(null);
    else setModalHitosAbierto(false);
  });

  const fetchCotizaciones = useCallback(async () => {
    setLoading(true);
    setError("");
    const consulta = new URLSearchParams({ pagina: String(pagina), por_pagina: String(porPagina) });
    if (q) consulta.set("buscar", q.slice(0, 60)); // el servidor acepta hasta 60 caracteres
    if (filtro !== "TODOS") consulta.set("estado", filtro);
    if (conPeriodo) {
      // `hasta` es exclusivo en el servidor: se manda la medianoche del día siguiente al último del periodo.
      consulta.set("desde", inicioDelDia(rango.desde));
      consulta.set("hasta", inicioDelDia(rango.hasta, 1));
    }
    try {
      const res = await fetch(`/api/cotizaciones/?${consulta}`);

      if (res.ok) {
        setListado(await res.json());
        setListo(true);
      } else if (res.status === 401) {
        router.push("/login");
      } else {
        setError("No fue posible obtener la lista de proyectos.");
      }
    } catch {
      setError("Error de red al conectar con el servidor backend.");
    } finally {
      setLoading(false);
    }
  }, [router, pagina, porPagina, q, filtro, conPeriodo, rango.desde, rango.hasta]);

  useEffect(() => {
    void Promise.resolve().then(fetchCotizaciones);
  }, [fetchCotizaciones]);

  const abrirGestionHitos = async (cotizacion: Cotizacion) => {
    setSelectedCotizacion(cotizacion);
    setModalHitosAbierto(true);
    setHitos([]);
    setHitosCargando(true);
    try {
      const res = await fetch(`/api/cotizaciones/${cotizacion.id}/hitos`, {
      });
      if (res.ok) {
        setHitos(await res.json());
      }
    } catch (e) {
      console.error(e);
    } finally {
      setHitosCargando(false);
    }
  };

  const cuenta = (estado: string) => listado.conteos[estado] ?? 0;

  return (
    <div className="space-y-5">
      {dialogo}
      <EncabezadoPagina icono="carpeta" titulo="Proyectos" descripcion="Cotizaciones y obras: valor, pagos, estado y ficha del cliente."
        resumen={ESTADOS_PROYECTO.map((x) => ({ texto: x.plural, valor: listado.resumen[x.key] ?? 0 }))}
        acciones={<Link href="/dashboard/cotizador" className={BTN_PRIMARIO}><Icono nombre="mas" className="h-4 w-4" />Nuevo proyecto</Link>} />

      <div className="superficie borde-verde space-y-4">
      <div className="space-y-3">
        <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
          <CampoBusqueda etiqueta="Buscar proyecto" placeholder="Cliente, código, dirección, teléfono o RUN" id="py-buscar" />
          <FiltroSegmentado etiqueta="Estado" valor={filtro} onChange={(k) => escribir({ estado: k === "TODOS" ? null : k, pagina: null })}
            opciones={[{ k: "TODOS", t: "Todos", n: cuenta("TODOS") }, ...ESTADOS_PROYECTO.map((x) => ({ k: x.key as string, t: x.plural, n: cuenta(x.key) }))]} />
        </div>
        {conPeriodo ? (
          <div className="space-y-2">
            <FiltroPeriodo />
            <button type="button" onClick={() => escribir({ periodo: null, desde: null, hasta: null, pagina: null })} className={BTN_SECUNDARIO}>Ver todas las fechas</button>
          </div>
        ) : (
          <p className="flex flex-wrap items-center gap-3 text-sm text-slate-600">
            Mostrando proyectos de todas las fechas.
            <button type="button" onClick={() => escribir({ ...serializarPeriodo(periodoActual()), pagina: null })} className={BTN_SECUNDARIO}>Filtrar por periodo</button>
          </p>
        )}
      </div>

      {error && <ErrorLista texto={error} onReintentar={fetchCotizaciones} />}

      {!listo && !error ? <FilasCargando columnas={5} /> : listo && (
        <ZonaLista recargando={loading}>
          <TablaResponsiva<Cotizacion> leyenda="Proyectos" filas={listado.items} claveFila={(c) => c.id}
            vacio={<p className="py-8 text-center text-slate-600">{!listado.resumen.TODOS
              ? "Aún no hay proyectos. Crea el primero con «Nuevo proyecto»."
              : "Ningún proyecto coincide con los filtros o la búsqueda."}</p>}
            columnas={[
              { clave: "cliente_nombre", titulo: "Cliente", principal: true, render: (c) => (
                <span className="block"><span className="block">{c.cliente_nombre}</span>
                  <span className="block text-xs font-normal text-slate-600">
                    <span className="font-mono font-semibold text-blue-800">{c.codigo_cotizacion}</span>
                    {" · "}{c.tipo_proyecto === "SOLO_RADIER" ? "Solo radier" : "Casa"}
                    {" · "}{new Date(c.fecha_creacion).toLocaleDateString("es-CL")}
                    {c.cliente_telefono ? ` · ${c.cliente_telefono}` : ""}
                  </span></span>
              ) },
              { clave: "direccion_terreno", titulo: "Dirección", render: (c) => (
                <span className="block break-words font-normal text-slate-800">{c.direccion_terreno}<span className="block text-xs text-slate-600">{c.superficie_m2} m²</span>{c.nivelacion_modalidad && <span className="block text-xs text-slate-600">Estabilizado: {c.nivelacion_modalidad === "EMPRESA" ? "empresa" : "cliente"}</span>}</span>
              ) },
              { clave: "costo_total", titulo: "Valor total", alinear: "der", render: (c) => <span className="font-bold text-slate-900">${Number(c.costo_total).toLocaleString("es-CL")}</span> },
              { clave: "estado", titulo: "Estado", render: (c) => (
                <span className="block">
                  <Insignia tono={TONO_ESTADO[c.estado as keyof typeof TONO_ESTADO] ?? "gris"}>
                    <Icono nombre={ICONO_ESTADO[c.estado as keyof typeof ICONO_ESTADO] ?? "ayuda"} className="h-3 w-3" />{etiquetaEstado(c.estado)}
                  </Insignia>
                  {(() => {
                    const d = diasParaVencer(c.estado, c.vence_el);
                    if (d === null) return null;
                    return d <= POCOS_DIAS
                      ? <Insignia tono="ambar"><Icono nombre="reloj" className="h-3 w-3" />{textoVence(d)}</Insignia>
                      : <span className="mt-1 block text-xs text-slate-600">{textoVence(d)}</span>;
                  })()}
                </span>
              ) },
            ]}
            accion={(c) => (
              <div className="acciones-fila">
                {c.tipo_proyecto !== "SOLO_RADIER" ? (
                  <button type="button" onClick={() => abrirVisita(c)} className={BTN_SECUNDARIO}
                    title={c.nivelacion_modalidad ? `Estabilizado: ${c.nivelacion_modalidad === "EMPRESA" ? "lo pone la empresa" : "lo compra el cliente"}` : "Medir el relleno de estabilizado tras la visita al terreno"}
                    aria-label={c.nivelacion_modalidad ? `Estabilizado: ${c.nivelacion_modalidad === "EMPRESA" ? "lo pone la empresa" : "lo compra el cliente"}` : undefined}>
                    {c.nivelacion_modalidad ? "Estabilizado" : "Medir estabilizado"}
                  </button>
                ) : <span aria-hidden className={`${BTN_SECUNDARIO} invisible hidden md:inline-flex`}>Medir estabilizado</span>}
                <button type="button" onClick={() => abrirGestionHitos(c)} className={BTN_SECUNDARIO}>Ver pagos</button>
                <Link href={`/cotizacion/${c.token_publico}`} className={BTN_SECUNDARIO} title="Abrir la ficha que ve el cliente">Ficha del cliente</Link>
                <Link href={`/dashboard/proyecto/${c.id}`} className={BTN_PRIMARIO}>Administrar</Link>
              </div>
            )} />
          {listado.total > 0 && <Paginador total={listado.total} pagina={listado.pagina} porPagina={porPagina} onPagina={setPagina} onPorPagina={setPorPagina} opciones={[10, 20, 50]} />}
        </ZonaLista>
      )}
      </div>

      {/* Modal de visita técnica (estabilizado) */}
      {visita && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-3 sm:p-4 z-50" role="dialog" aria-modal="true" aria-labelledby="visita-titulo">
          <div className="bg-white rounded-[10px] shadow-lg max-w-md w-full max-h-[92vh] overflow-y-auto p-4 sm:p-6 border border-slate-200 space-y-4">
            <div className="flex justify-between items-start border-b pb-3">
              <div>
                <h2 id="visita-titulo" className="text-lg font-bold text-slate-900">Visita técnica: {visita.codigo_cotizacion}</h2>
                <p className="text-xs text-slate-500">
                  Cubicación del estabilizado (polvo de roca) para la base del radier ({visita.superficie_m2} m²).
                </p>
              </div>
              <button onClick={() => setVisita(null)} aria-label="Cerrar" autoFocus className="btn btn-icono btn-fantasma shrink-0">
                <Icono nombre="cerrar" className="h-4 w-4 mx-auto" />
              </button>
            </div>
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">Espesor de la capa (cm)</label>
              <input type="number" min="1" value={espesor} onChange={(e) => setEspesor(parseFloat(e.target.value) || 0)} />
            </div>
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">Quién lo adquiere</label>
              <select value={String(aridoEmpresa)} onChange={(e) => setAridoEmpresa(e.target.value === "true")}>
                <option value="true">La empresa (se suma al valor informado)</option>
                <option value="false">El cliente lo compra directamente</option>
              </select>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-md p-3 text-sm space-y-1">
              {previa ? (
                <>
                  <div>Volumen a informar al cliente: <strong>{Number(previa.m3).toLocaleString("es-CL")} m³</strong></div>
                  <div>Costo sumado: <strong>${Number(previa.costo).toLocaleString("es-CL")}</strong></div>
                  <div>Nuevo total (IVA incl.): <strong>${Number(previa.total_nuevo).toLocaleString("es-CL")}</strong></div>
                </>
              ) : (
                <div className="text-slate-400">Calculando...</div>
              )}
              <p className="text-[11px] text-slate-500 pt-1">
                La diferencia se reparte entre los hitos de pago aún pendientes.
              </p>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t">
              <button onClick={() => setVisita(null)} className="btn btn-secundario">
                Cancelar
              </button>
              <button
                onClick={guardarVisita}
                disabled={guardandoVisita || !previa}
                className="btn btn-primario"
              >
                {guardandoVisita ? "Guardando..." : "Guardar"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Hitos de Pago */}
      {modalHitosAbierto && selectedCotizacion && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 z-50" role="dialog" aria-modal="true" aria-labelledby="hitos-titulo">
          <div className="bg-white rounded-[10px] shadow-lg max-w-2xl w-full max-h-[92vh] overflow-y-auto p-4 sm:p-6 border border-slate-200 space-y-4">
            <div className="flex justify-between items-center border-b pb-3">
              <div>
                <h2 id="hitos-titulo" className="text-xl font-bold text-slate-900">
                  Pagos del contrato: {selectedCotizacion.codigo_cotizacion}
                </h2>
                <p className="text-xs text-slate-500">
                  Cliente: {selectedCotizacion.cliente_nombre} | Total: ${Number(selectedCotizacion.costo_total).toLocaleString("es-CL")}
                </p>
              </div>
              <button
                onClick={() => setModalHitosAbierto(false)}
                aria-label="Cerrar"
                autoFocus
                className="btn btn-icono btn-fantasma shrink-0"
              >
                <Icono nombre="cerrar" className="h-4 w-4 mx-auto" />
              </button>
            </div>

            <div className="space-y-3">
              {hitos.length === 0 ? (
                <div className="p-6 text-center text-slate-400">{hitosCargando ? "Cargando hitos..." : "No se pudieron cargar los hitos de pago."}</div>
              ) : (
                hitos.map((hito, idx) => (
                  <div
                    key={hito.id}
                    className={`p-4 rounded-md border flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 transition-colors ${
                      hito.estado === "PAGADO"
                        ? "bg-green-50/60 border-green-200"
                        : hito.estado === "ABONADO"
                        ? "bg-orange-50/60 border-orange-200"
                        : "bg-slate-50 border-slate-200"
                    }`}
                  >
                    <div>
                      <div className="font-bold text-slate-800">
                        {NOMBRE_HITO[hito.fase] || `${idx + 1}. ${hito.fase.replace(/_/g, " ")}`}
                      </div>
                      <div className="text-lg font-black text-slate-900 mt-1">{clp(hito.monto_pago)}</div>
                      {hito.estado === "ABONADO" && (
                        <div className="text-sm text-orange-900 font-semibold">
                          Abonado {clp(hito.monto_abonado)} · falta {clp(hito.monto_pendiente)}
                        </div>
                      )}
                      {hito.fecha_pago && hito.estado !== "PENDIENTE" && (
                        <div className="text-xs text-slate-500 mt-0.5">Último pago: {hito.fecha_pago}</div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <span className={`px-2.5 py-1 rounded border text-sm font-bold ${COLOR_ESTADO[hito.estado] || ""}`}>
                        {ETIQUETA_ESTADO[hito.estado] || hito.estado}
                      </span>
                      <button
                        onClick={() => setPagando(hito)}
                        className={hito.estado === "PAGADO" ? BTN_SECUNDARIO : BTN_PRIMARIO}
                      >
                        {textoBotonPago(hito)}
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="flex justify-end pt-3 border-t">
              <button
                onClick={() => setModalHitosAbierto(false)}
                className={BTN_SECUNDARIO}
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
      {pagando && (
        <PagoModal
          hito={pagando}
          onClose={() => setPagando(null)}
          onSaved={(h) => {
            setHitos((prev) => prev.map((x) => (x.id === h.id ? h : x)));
            fetchCotizaciones();
          }}
        />
      )}
    </div>
  );
}
