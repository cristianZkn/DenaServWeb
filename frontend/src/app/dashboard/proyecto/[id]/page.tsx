"use client";

import Icono from "@/components/ui/Icono";
import { useDialogo } from "@/components/ui/ConfirmDialog";
import { urlSegura } from "@/lib/url";
import { usePermiso } from "@/lib/rol";

import { Suspense, use, useCallback, useEffect, useRef, useState } from "react";
import Paginador from "@/components/ui/Paginador";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { erroresDatosCliente, formatearRut, formatearTelefono } from "@/lib/validar";
import ErrorCampo, { useErrores } from "@/components/ui/ErrorCampo";
import TarifasCotizacion from "@/components/proyecto/TarifasCotizacion";
import { AJUSTE_DIAS_RADIER, AJUSTE_MANO_OBRA, AJUSTE_RENDIMIENTO, AJUSTE_VIGAS, errorAjuste, tarifasPersonalizadas, valoresDesde, type AjusteTarifa } from "@/lib/tarifas";
import ContratoNotarial from "@/components/proyecto/ContratoNotarial";
import { bajarContrato, unirContrato } from "@/lib/contrato";
import BitacoraAvance, { type RegistroBitacora } from "@/components/proyecto/BitacoraAvance";
import { etiquetaEstado } from "@/lib/estados";
import { fotoPrivadaADataUrl } from "@/lib/imagenes";
import PagoModal from "@/components/proyecto/PagoModal";
import { ETIQUETA_ESTADO, textoBotonPago, type HitoPago } from "@/lib/pagos";
import type { FichaData } from "@/app/cotizacion/[uuid]/FichaPdf";
import EncabezadoPagina from "@/components/ui/EncabezadoPagina";
import Insignia from "@/components/ui/Insignia";
import { diasParaVencer, textoVence, POCOS_DIAS } from "@/lib/vigencia";
import TablaResponsiva, { type Columna } from "@/components/ui/TablaResponsiva";
import { usePaginacionUrl } from "@/hooks/usePaginacionUrl";
import { FilasCargando, ReglaNivel } from "@/components/ui/Cargando";

const JSON_HDR = { "Content-Type": "application/json" };

interface Item {
  id: number;
  nombre: string;
  precio_base_unitario: number;
}
type Hito = HitoPago;
interface Obra {
  id: number;
  porcentaje_avance_real: number;
}
interface Detalle extends FichaData {
  modo_lista?: boolean;
  modo_tarifas?: boolean;
  lleva_radier?: boolean;
  tarifas_personalizadas?: Record<string, number>;
  cliente_rut?: string | null;
  distancia_flete_km: number;
  token_publico?: string;
  tiene_contrato?: boolean;
  base_terreno?: { nombre: string } | null;
  revestimiento?: { nombre: string } | null;
  detalles_insumo?: { id: number; etapa_obra: string; es_adicional?: boolean; subtotal_costo: number; cantidad_calculada: number }[];
  id: number;
  estado: string;
  vence_el?: string | null;
  tipo_proyecto: string;
  base_terreno_id: number | null;
  revestimiento_id: number | null;
  ganancia_m2: number;
  m2_vigas_vista: number;
  radier_m2: number;
  ajuste_monto: number;
  hitos_pago: Hito[];
  obras_ejecucion: Obra[];
}
interface Ganancias {
  neto_cobrado: number;
  costo_presupuestado: number;
  ganancia_estimada: number;
  avance_real: number;
  avance_minimo: number;
  avance_maximo: number;
}
interface Cambio {
  id: number;
  fecha: string;
  usuario: string;
  total_anterior: number;
  total_nuevo: number;
  motivo: string;
}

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

const clp = (n: number | string) => (Math.round(Number(n)) < 0 ? "−$" : "$") + Math.abs(Math.round(Number(n))).toLocaleString("es-CL");
const NOMBRE_HITO: Record<string, string> = {
  ANTICIPO_40: "1.º pago: anticipo (40 %)",
  AVANCE_30: "2.º pago: al llegar al 50 % de avance (30 %)",
  ENTREGA_30: "3.º pago: al entregar las llaves (30 %)",
};

const campo = "block text-sm font-semibold text-slate-800 mb-1";
const ayuda = "text-sm text-slate-600 mt-1";
const btn = "btn btn-secundario";
const btnPrimario = "btn btn-primario";

const SECCIONES = [
  { id: "datos", titulo: "Datos del cliente" },
  { id: "costos", titulo: "Costos y valor" },
  { id: "desglose", titulo: "Desglose" },
  { id: "pagos", titulo: "Hitos de pago" },
  { id: "bitacora", titulo: "Bitácora" },
  { id: "ganancias", titulo: "Ganancias" },
  { id: "historial", titulo: "Historial" },
];

const fechaCl = (f: string) => new Date(f.length === 10 ? `${f}T00:00:00` : f).toLocaleDateString("es-CL");
const TONO_HITO = { PENDIENTE: "gris", ABONADO: "ambar", PAGADO: "verde" } as const;
const TONO_ESTADO = { BORRADOR: "ambar", ACEPTADA: "verde", FINALIZADA: "azul" } as const;

/** Sección: una superficie de papel con título y línea fina. `scroll-mt` deja el título visible bajo el selector fijo. */
function Seccion({ id, titulo, nota, children }: { id: string; titulo: string; nota?: string; children: React.ReactNode }) {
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
function IndiceSecciones() {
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

/** Materiales con los que se trabaja el proyecto: una tabla con grupos (etapas y agregados), búsqueda y paginación guardada en la URL. */
function MaterialesProyecto({ cot }: { cot: Detalle }) {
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
  const q = busca.trim().toLowerCase();
  const filtradas = grupo ? grupo.filas.filter((l) => !q || `${l.catalogo_tipo?.nombre ?? ""} ${l.catalogo_tipo?.proveedor?.razon_social ?? ""}`.toLowerCase().includes(q)) : [];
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

/** Tarifas que esta cotización puede ajustar según su tipo (la ganancia ya tiene su propio campo en «Opciones avanzadas»). */
const ajustesDe = (c: Detalle, vigas: number): AjusteTarifa[] => [
  ...(c.tipo_proyecto !== "SOLO_RADIER" ? [AJUSTE_MANO_OBRA] : []),
  ...(c.tipo_proyecto !== "SOLO_RADIER" && vigas > 0 ? [AJUSTE_VIGAS] : []),
  ...(c.lleva_radier ? [AJUSTE_DIAS_RADIER] : []),
  AJUSTE_RENDIMIENTO,
];

export default function ProyectoInternoPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<FilasCargando filas={6} columnas={3} />}>
      <ProyectoInterno params={params} />
    </Suspense>
  );
}

function ProyectoInterno({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [cot, setCot] = useState<Detalle | null>(null);
  const [gan, setGan] = useState<Ganancias | null>(null);
  const [cambios, setCambios] = useState<Cambio[]>([]);
  const [bases, setBases] = useState<Item[]>([]);
  const [revest, setRevest] = useState<Item[]>([]);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [recargando, setRecargando] = useState(false);

  const [form, setForm] = useState<Record<string, any>>({});
  const [motivo, setMotivo] = useState("");
  const [previa, setPrevia] = useState<{ total_anterior: string; total_nuevo: string; diferencia: string; causas?: { concepto: string; diferencia: string }[] } | null>(null);
  const [avance, setAvance] = useState(0);
  const [bitacora, setBitacora] = useState<RegistroBitacora[]>([]);
  // Tarifas vigentes y las que esta cotización cambió solo para sí misma (texto de los campos; vacío = la vigente).
  const [vigentes, setVigentes] = useState<Record<string, number>>({});
  const [ajustes, setAjustes] = useState<Record<string, string>>({});
  useEffect(() => {
    fetch("/api/tarifas/")
      .then((r) => (r.ok ? r.json() : []))
      .then((ts: { clave: string; valor: number }[]) => setVigentes(Object.fromEntries(ts.map((x) => [x.clave, Number(x.valor)]))))
      .catch(() => {});
  }, []);

  const cargar = useCallback(async () => {
    try {
      const [rc, rg, rh] = await Promise.all([
        fetch(`/api/cotizaciones/${id}`),
        fetch(`/api/cotizaciones/${id}/ganancias`),
        fetch(`/api/cotizaciones/${id}/cambios`),
      ]);
      if (!rc.ok) throw new Error("No se encontró el proyecto.");
      const c: Detalle = await rc.json();
      setCot(c);
      setGan(rg.ok ? await rg.json() : null);
      setCambios(rh.ok ? await rh.json() : []);
      setForm({
        cliente_nombre: c.cliente_nombre,
        cliente_telefono: c.cliente_telefono || "",
        cliente_rut: c.cliente_rut || "",
        direccion_terreno: c.direccion_terreno,
        superficie_m2: c.superficie_m2,
        distancia_flete_km: c.distancia_flete_km,
        base_terreno_id: c.base_terreno_id ?? "",
        revestimiento_id: c.revestimiento_id ?? "",
        m2_vigas_vista: c.m2_vigas_vista,
        ganancia_m2: c.ganancia_m2,
        radier_m2: c.radier_m2,
        ajuste_monto: c.ajuste_monto,
      });
      setAjustes(valoresDesde(c.tarifas_personalizadas));
      const o = c.obras_ejecucion?.[0];
      setAvance(o ? Number(o.porcentaje_avance_real) : 0);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setRecargando(false);
    }
  }, [id]);

  const recargar = () => { setRecargando(true); return cargar(); };

  useEffect(() => {
    cargar(); // primera carga: sin regla de nivel (se muestra el esqueleto)
    Promise.all([
      fetch("/api/catalogo-tipos/?categoria=BASE_TERRENO&activo=true"),
      fetch("/api/catalogo-tipos/?categoria=REVESTIMIENTO&activo=true"),
    ]).then(async ([a, b]) => {
      if (a.ok) setBases(await a.json());
      if (b.ok) setRevest(await b.json());
    });
  }, [cargar]);

  const payload = (aplicar: boolean, soloDatos = false) => {
    const datos = {
      cliente_nombre: form.cliente_nombre,
      cliente_telefono: form.cliente_telefono || null,
      cliente_rut: form.cliente_rut || null,
      direccion_terreno: form.direccion_terreno,
    };
    if (soloDatos) return { ...datos, aplicar };
    return {
      ...datos,
      superficie_m2: Number(form.superficie_m2),
      distancia_flete_km: Number(form.distancia_flete_km),
      base_terreno_id: form.base_terreno_id ? Number(form.base_terreno_id) : null,
      revestimiento_id: form.revestimiento_id ? Number(form.revestimiento_id) : null,
      m2_vigas_vista: Number(form.m2_vigas_vista) || 0,
      ganancia_m2: Number(form.ganancia_m2) || 0,
      radier_m2: Number(form.radier_m2) || 0,
      ajuste_monto: Number(form.ajuste_monto) || 0,
      // Solo cotizaciones por tarifas: las que se apartan de la vigente. Vacío vuelve a todas las vigentes.
      ...(cot?.modo_tarifas ? { tarifas_personalizadas: tarifasPersonalizadas(ajustes, vigentes, ajustesDe(cot, Number(form.m2_vigas_vista) || 0)) } : {}),
      motivo,
      aplicar,
    };
  };

  // Vista previa del valor nuevo mientras se escribe
  useEffect(() => {
    if (!cot || !form.superficie_m2) return;
    const t = setTimeout(async () => {
      const res = await fetch(`/api/cotizaciones/${id}`, { method: "PATCH", headers: JSON_HDR, body: JSON.stringify(payload(false)) });
      setPrevia(res.ok ? await res.json() : null);
    }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form, cot, ajustes, vigentes]);

  const avisar = (texto: string, esError = false) => {
    setMsg(esError ? "" : texto);
    setError(esError ? texto : "");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const { errores, limpiar, marcar, fallar, props: ep } = useErrores();
  /** Valida un solo dato del cliente al salir del campo (RUN y teléfono solo si se escribieron). */
  const validarCliente = (clave: "nombre" | "rut" | "telefono" | "direccion", id: string) =>
    marcar(id, erroresDatosCliente({
      nombre: form.cliente_nombre ?? "", telefono: form.cliente_telefono ?? "", rut: form.cliente_rut ?? "", direccion: form.direccion_terreno ?? "",
    })[clave] ?? "");
  const guardarDatos = async () => {
    const ed = erroresDatosCliente({ nombre: form.cliente_nombre, telefono: form.cliente_telefono, rut: form.cliente_rut, direccion: form.direccion_terreno });
    const porCampo: Record<string, string> = {};
    if (ed.nombre) porCampo["pd-nombre"] = ed.nombre;
    if (ed.rut) porCampo["pd-rut"] = ed.rut;
    if (ed.telefono) porCampo["pd-tel"] = ed.telefono;
    if (ed.direccion) porCampo["pd-dir"] = ed.direccion;
    if (fallar(porCampo)) return;
    const res = await fetch(`/api/cotizaciones/${id}`, { method: "PATCH", headers: JSON_HDR, body: JSON.stringify(payload(true, true)) });
    if (!res.ok) return avisar((await res.json()).message || "No se pudo guardar.", true);
    avisar("Listo: los datos del cliente quedaron guardados.");
    recargar();
  };

  const guardarValor = async () => {
    const dif = previa ? Number(previa.diferencia) : 0;
    const errorTarifa = cot?.modo_tarifas ? ajustesDe(cot, Number(form.m2_vigas_vista) || 0).map((a) => errorAjuste(a, ajustes[a.clave] ?? "")).find(Boolean) : "";
    if (errorTarifa) return avisar(errorTarifa, true);
    if (dif !== 0 && !motivo.trim()) { fallar({ "pv-motivo": "Complete este campo." }); return avisar("Escriba por qué cambia el valor (por ejemplo: subió el precio del zinc).", true); }
    const texto = `El valor de la casa pasará de ${clp(previa!.total_anterior)} a ${clp(previa!.total_nuevo)}. ¿Confirma el cambio?`;
    if (!(await preguntar({ titulo: dif === 0 ? "¿Guardar los cambios?" : "¿Confirma el cambio de valor?", mensaje: dif === 0 ? undefined : texto }))) return;
    const res = await fetch(`/api/cotizaciones/${id}`, { method: "PATCH", headers: JSON_HDR, body: JSON.stringify(payload(true)) });
    const data = await res.json();
    if (!res.ok) return avisar(data.message || "No se pudo guardar.", true);
    setMotivo("");
    avisar(Number(data.diferencia) ? `Listo: el valor de la casa ahora es ${clp(data.total_nuevo)}.` : "Listo: cambios guardados.");
    recargar();
  };

  const [pagando, setPagando] = useState<Hito | null>(null);
  const router = useRouter();
  const [resumen, setResumen] = useState<{ texto: string; origen: string; motivo?: string; para: string } | null>(null);
  const [resumiendo, setResumiendo] = useState(false);
  const avisarResumen = (t: string) => avisar(t);
  const resumir = async (para: "interno" | "cliente") => {
    setResumiendo(true);
    try {
      const res = await fetch(`/api/cotizaciones/${id}/resumen/?para=${para}`, { method: "POST", headers: JSON_HDR });
      const d = await res.json().catch(() => null);
      if (!res.ok) return avisar(d?.message || "No se pudo generar el resumen.", true);
      setResumen({ ...d, para });
    } finally {
      setResumiendo(false);
    }
  };

  const cancelarCotizacion = async () => {
    if (!cot) return;
    const ok = await preguntar({
      titulo: "¿Seguro que desea eliminar este proyecto?",
      mensaje: `Se eliminarán «${cot.codigo_cotizacion}» de ${cot.cliente_nombre}, su lista, su bitácora, su avance y sus pagos. Esta acción no se puede deshacer.`,
      peligro: true,
    });
    if (!ok) return;
    const res = await fetch(`/api/cotizaciones/${id}`, { method: "DELETE", headers: JSON_HDR });
    if (!res.ok) return avisar((await res.json().catch(() => null))?.message || "No se pudo eliminar el proyecto.", true);
    router.push("/dashboard/proyectos");
  };
  const { preguntar, dialogo } = useDialogo();
  const puedeEliminar = usePermiso("eliminar_proyectos");
  const puedeEliminarConPagos = usePermiso("eliminar_proyectos_con_pagos");

  // La ficha de la empresa es el documento detallado: todos los materiales, la mano de obra, el traslado y la bitácora con fotos.
  const descargarPdf = async () => {
    if (!cot || !gan) return;
    const [rd, { pdf }, { default: FichaEmpresaPdf }] = await Promise.all([
      fetch(`/api/cotizaciones/${id}/desglose`),
      import("@react-pdf/renderer"),
      import("@/app/cotizacion/[uuid]/FichaEmpresaPdf"),
    ]);
    if (!rd.ok) return avisar("No se pudo preparar la ficha de la empresa.", true);
    const desglose = await rd.json();
    const registros = await Promise.all(
      bitacora.map(async (b) => ({ ...b, fotos: (await Promise.all(b.fotos.slice(0, 3).map(fotoPrivadaADataUrl))).filter((f): f is string => !!f) }))
    );
    const ficha = await pdf(<FichaEmpresaPdf c={cot} desglose={desglose} interno={gan} bitacora={registros} />).toBlob();
    const blob = await unirContrato(ficha, cot.tiene_contrato ? await bajarContrato(`/api/cotizaciones/${id}/contrato/`) : null);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${cot.codigo_cotizacion}-empresa.pdf`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  if (error && !cot) {
    return (
      <div role="alert" className="mx-auto max-w-md py-16 text-center">
        <p className="text-lg text-red-700">{error}</p>
        <button type="button" onClick={() => { setError(""); recargar(); }} className={`${btnPrimario} mt-4`}>Reintentar</button>
      </div>
    );
  }
  if (!cot) return <div className="mx-auto max-w-6xl py-6"><FilasCargando filas={6} columnas={3} /></div>;

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });
  const esCasa = cot.tipo_proyecto !== "SOLO_RADIER";
  const dif = previa ? Number(previa.diferencia) : 0;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      {dialogo}
      <EncabezadoPagina icono="obra" titulo={cot.cliente_nombre}
        descripcion={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>{cot.direccion_terreno} · {cot.superficie_m2} m² · {cot.codigo_cotizacion}</span>
            <Insignia tono={TONO_ESTADO[cot.estado as keyof typeof TONO_ESTADO] ?? "gris"}>
              <Icono nombre={cot.estado === "FINALIZADA" ? "check-circulo" : "obra"} className="h-3.5 w-3.5" />{etiquetaEstado(cot.estado)}
            </Insignia>
            {(() => {
              const d = diasParaVencer(cot.estado, cot.vence_el);
              if (d === null) return null;
              return (
                <>
                  <Insignia tono={d <= POCOS_DIAS ? "ambar" : "gris"}><Icono nombre="reloj" className="h-3.5 w-3.5" />{textoVence(d)}</Insignia>
                  <span className="text-xs">Si no se registra el primer pago antes del {new Date(cot.vence_el!).toLocaleDateString("es-CL")}, esta cotización se eliminará.</span>
                </>
              );
            })()}
          </span>
        }
        resumen={[{ texto: "Valor total, IVA incluido", valor: clp(cot.costo_total) }]}
        acciones={
          <>
            <button type="button" onClick={descargarPdf} className={btnPrimario}>Ficha de la empresa (PDF)</button>
            {cot.token_publico && <Link href={`/cotizacion/${cot.token_publico}`} className={btn}>Ficha del cliente</Link>}
            <button type="button" onClick={() => resumir("interno")} disabled={resumiendo} className={btn}>{resumiendo ? "Resumiendo…" : "Resumir proyecto"}</button>
            <button type="button" onClick={() => resumir("cliente")} disabled={resumiendo} className={btn}>Mensaje para el cliente</button>
            {/* con abonos registrados se necesita además el permiso de eliminar con pagos (el servidor lo exige igual) */}
            {puedeEliminar && (puedeEliminarConPagos || !cot.hitos_pago.some((h) => Number(h.monto_abonado) > 0)) && (
              <button type="button" onClick={cancelarCotizacion} className="btn btn-peligro">Eliminar proyecto</button>
            )}
          </>
        } />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-10 gap-y-0 lg:grid-cols-[11rem_minmax(0,1fr)]">{/* sin columna explícita la barra de secciones estira la grilla en el móvil */}
        <IndiceSecciones />

        <div className="relative min-w-0 space-y-6 pt-6">
          {recargando && <ReglaNivel etiqueta="Actualizando proyecto" />}

          {resumen && (
            <section aria-label="Resumen generado" className="superficie space-y-3 border-l-4 !border-l-ambar">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg text-slate-900">{resumen.para === "cliente" ? "Mensaje para el cliente" : "Resumen del proyecto"}</h2>
                  <p className="text-sm text-slate-600">{resumen.origen === "ia" ? "Redactado con IA a partir de los datos del proyecto. Revíselo antes de enviarlo." : `Resumen automático sin IA. ${resumen.motivo || ""}`}</p>
                </div>
                <button type="button" onClick={() => setResumen(null)} className="btn btn-fantasma">Cerrar</button>
              </div>
              <p className="whitespace-pre-line leading-relaxed text-slate-800">{resumen.texto}</p>
              <button type="button" onClick={() => navigator.clipboard.writeText(resumen.texto).then(() => avisarResumen("Texto copiado."))} className={btn}>Copiar texto</button>
            </section>
          )}
          {msg && <p role="status" className="border-l-4 border-green-600 bg-green-50 px-4 py-3 font-semibold text-green-900">{msg}</p>}
          {error && (
            <p role="alert" className="flex flex-wrap items-center gap-3 border-l-4 border-red-600 bg-red-50 px-4 py-3 font-semibold text-red-800">
              {error}
              <button type="button" onClick={() => { setError(""); recargar(); }} className="btn btn-secundario">Reintentar</button>
            </p>
          )}

          <Seccion id="datos" titulo="Datos del cliente" nota="La modificación de estos datos no altera el valor de la obra.">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className={campo} htmlFor="pd-nombre">Nombre del cliente *</label>
                <input {...ep("pd-nombre")} onBlur={() => validarCliente("nombre", "pd-nombre")} value={form.cliente_nombre ?? ""} onChange={(e) => { setForm({ ...form, cliente_nombre: e.target.value }); limpiar("pd-nombre"); }} maxLength={80} />
                <ErrorCampo id="pd-nombre" texto={errores["pd-nombre"]} />
              </div>
              <div>
                <label className={campo} htmlFor="pd-rut">RUN del cliente</label>
                <input {...ep("pd-rut")} onBlur={() => validarCliente("rut", "pd-rut")} autoComplete="off" value={form.cliente_rut ?? ""} onChange={(e) => { setForm({ ...form, cliente_rut: formatearRut(e.target.value) }); limpiar("pd-rut"); }} placeholder="12.345.678-5" maxLength={12} />
                <ErrorCampo id="pd-rut" texto={errores["pd-rut"]} />
              </div>
              <div>
                <label className={campo} htmlFor="pd-tel">Teléfono</label>
                <input {...ep("pd-tel")} onBlur={() => validarCliente("telefono", "pd-tel")} type="tel" value={form.cliente_telefono ?? ""} onChange={(e) => { setForm({ ...form, cliente_telefono: formatearTelefono(e.target.value) }); limpiar("pd-tel"); }} placeholder="+56 9 8765 4321" maxLength={16} />
                <ErrorCampo id="pd-tel" texto={errores["pd-tel"]} />
              </div>
              <div>
                <label className={campo} htmlFor="pd-dir">Dirección del terreno *</label>
                <input {...ep("pd-dir")} onBlur={() => validarCliente("direccion", "pd-dir")} value={form.direccion_terreno ?? ""} onChange={(e) => { setForm({ ...form, direccion_terreno: e.target.value }); limpiar("pd-dir"); }} maxLength={150} />
                <ErrorCampo id="pd-dir" texto={errores["pd-dir"]} />
              </div>
            </div>
            <button type="button" onClick={guardarDatos} className={`${btnPrimario} mt-4`}>Guardar datos</button>
          </Seccion>

          <Seccion id="costos" titulo="Costos y valor" nota="Cambie lo que haya variado. Abajo verá cuánto quedaría el valor de la casa antes de guardar.">
            <div className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className={campo} htmlFor="pv-m2">Metros cuadrados de la casa</label>
                  <input id="pv-m2" type="number" min="1" step="0.5" value={form.superficie_m2 ?? ""} onChange={set("superficie_m2")} />
                </div>
                <div>
                  <label className={campo} htmlFor="pv-km">Distancia total ida y vuelta (km)</label>
                  <input id="pv-km" type="number" min="0" value={form.distancia_flete_km ?? ""} onChange={set("distancia_flete_km")} />
                </div>
                {cot.modo_lista ? null : esCasa ? (
                  <div className="sm:col-span-2">
                    <label className={campo} htmlFor="pv-rev">Material exterior de la casa</label>
                    <select id="pv-rev" value={form.revestimiento_id ?? ""} onChange={set("revestimiento_id")}>
                      <option value="">Sin elegir</option>
                      {revest.map((r) => (
                        <option key={r.id} value={r.id}>{r.nombre} ({clp(r.precio_base_unitario)} por m²)</option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="sm:col-span-2">
                    <label className={campo} htmlFor="pv-radier">Precio del radier por m²</label>
                    <input id="pv-radier" type="number" min="0" step="500" value={form.radier_m2 ?? ""} onChange={set("radier_m2")} />
                  </div>
                )}
              </div>

              <div className="space-y-2 border-l-4 border-ambar bg-amber-50 p-4">
                <h3 className="text-base text-slate-900">Ajuste manual del valor total</h3>
                <p className={ayuda}>
                  Utilícelo cuando un costo haya variado (por ejemplo, el alza del zinc). Ingrese un monto positivo para <strong>sumar</strong> o
                  negativo para <strong>descontar</strong>; por ejemplo, -50000.
                </p>
                <div className="sm:max-w-xs">
                  <label className={campo} htmlFor="pv-ajuste">Monto a sumar o restar ($)</label>
                  <input id="pv-ajuste" type="number" step="1000" value={form.ajuste_monto ?? ""} onChange={set("ajuste_monto")} />
                </div>
              </div>

              <details className="border-y border-slate-300 py-3" open={Object.keys(cot.tarifas_personalizadas ?? {}).length > 0}>
                <summary className="cursor-pointer font-semibold text-slate-700">Opciones avanzadas</summary>
                <div className="grid gap-4 pt-4 sm:grid-cols-2">
                  {esCasa && !cot.modo_lista && (
                    <>
                      <div>
                        <label className={campo} htmlFor="pv-vigas">Metros con vigas a la vista</label>
                        <input id="pv-vigas" type="number" min="0" value={form.m2_vigas_vista ?? ""} onChange={set("m2_vigas_vista")} />
                        <p className={ayuda}>Suma el adicional por m² vigente (ver Tarifas).</p>
                      </div>
                      <div>
                        <label className={campo} htmlFor="pv-gan">Ganancia de la empresa por m² ($)</label>
                        <input id="pv-gan" type="number" min="0" step="1000" value={form.ganancia_m2 ?? ""} onChange={set("ganancia_m2")} />
                      </div>
                      <div className="sm:col-span-2">
                        <label className={campo} htmlFor="pv-base">Tipo de base</label>
                        <select id="pv-base" value={form.base_terreno_id ?? ""} onChange={set("base_terreno_id")}>
                          <option value="">Sin elegir</option>
                          {bases.map((b) => <option key={b.id} value={b.id}>{b.nombre}</option>)}
                        </select>
                      </div>
                    </>
                  )}
                </div>
                {cot.modo_tarifas && (
                  <div className="pt-4">
                    <TarifasCotizacion ajustes={ajustesDe(cot, Number(form.m2_vigas_vista) || 0)} vigentes={vigentes} valores={ajustes}
                      onCambiar={(clave, texto) => setAjustes((prev) => ({ ...prev, [clave]: texto }))} />
                  </div>
                )}
              </details>

              <div aria-live="polite" className="space-y-1 border-t-2 border-blue-900 pt-3 tabular-nums">
                {previa ? (
                  <>
                    <p>Valor actual: <strong>{clp(previa.total_anterior)}</strong></p>
                    <p className="text-2xl font-bold text-blue-900">Valor nuevo: {clp(previa.total_nuevo)}</p>
                    <p className={`font-bold ${dif > 0 ? "text-red-700" : dif < 0 ? "text-green-700" : "text-slate-600"}`}>
                      {dif === 0 ? "Sin cambios en el valor" : dif > 0 ? `Sube ${clp(dif)}` : `Baja ${clp(-dif)}`}
                    </p>
                    {dif !== 0 && !!previa.causas?.length && (
                      <div className="pt-1">
                        <p className="text-sm font-semibold text-slate-700">Por qué cambia el valor:</p>
                        <ul className="list-disc pl-6 text-sm text-slate-700">
                          {previa.causas.map((c) => (
                            <li key={c.concepto}>{c.concepto}: <strong className={Number(c.diferencia) > 0 ? "text-red-700" : "text-green-700"}>
                              {Number(c.diferencia) > 0 ? "+" : "−"}{clp(Math.abs(Number(c.diferencia)))}</strong></li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {dif !== 0 && <p className={ayuda}>La diferencia se distribuye entre los pagos aún no recibidos.</p>}
                  </>
                ) : (
                  <p className="text-slate-500">Calculando…</p>
                )}
              </div>

              {dif !== 0 && (
                <div>
                  <label className={campo} htmlFor="pv-motivo">Motivo de la modificación *</label>
                  <input {...ep("pv-motivo")} required value={motivo} onChange={(e) => { setMotivo(e.target.value); limpiar("pv-motivo"); }} placeholder="Ej: subió el precio del zinc" />
                  <ErrorCampo id="pv-motivo" texto={errores["pv-motivo"]} />
                </div>
              )}

              <button type="button" onClick={guardarValor} className={btnPrimario}>Guardar cambios</button>
            </div>
          </Seccion>

          <Seccion id="desglose" titulo="Desglose de materiales">
            <MaterialesProyecto cot={cot} />
          </Seccion>

          <Seccion id="pagos" titulo="Hitos de pago" nota="Pagos del contrato, en el orden en que se cobran.">
            <ol className="relative">
              {cot.hitos_pago.map((h, i) => {
                const pagado = h.estado === "PAGADO";
                const ultimo = i === cot.hitos_pago.length - 1;
                return (
                  <li key={h.id} className="relative pb-6 pl-9 last:pb-0">
                    {!ultimo && <span aria-hidden className="absolute bottom-0 left-[0.6875rem] top-6 w-px bg-slate-300" />}
                    <span aria-hidden className={`absolute left-0 top-0.5 flex h-6 w-6 items-center justify-center rounded-full border-2 ${pagado ? "border-green-700 bg-green-700 text-white" : h.estado === "ABONADO" ? "border-ambar bg-papel" : "border-slate-400 bg-papel"}`}>
                      {pagado ? <Icono nombre="check" className="h-3.5 w-3.5" /> : <span className="text-xs font-bold text-slate-600 tabular-nums">{i + 1}</span>}
                    </span>
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <p className="text-sm text-slate-600">{NOMBRE_HITO[h.fase] || h.fase}</p>
                        <p className="text-2xl font-bold tabular-nums text-slate-900">{clp(h.monto_pago)}</p>
                        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600">
                          <Insignia tono={TONO_HITO[h.estado as keyof typeof TONO_HITO] ?? "gris"}>
                            <Icono nombre={pagado ? "check-circulo" : "alerta"} className="h-3.5 w-3.5" />{ETIQUETA_ESTADO[h.estado] || h.estado}
                          </Insignia>
                          <span>{h.fecha_pago ? `Fecha de pago: ${fechaCl(h.fecha_pago)}` : "Sin fecha de pago"}</span>
                        </p>
                        {h.estado === "ABONADO" && (
                          <p className="mt-1 text-sm font-semibold tabular-nums text-orange-900">Abonado {clp(h.monto_abonado)} · falta {clp(h.monto_pendiente)}</p>
                        )}
                      </div>
                      <button type="button" onClick={() => setPagando(h)} className={pagado ? btn : btnPrimario}>{textoBotonPago(h)}</button>
                    </div>
                  </li>
                );
              })}
            </ol>
          </Seccion>

          <Seccion id="bitacora" titulo="Bitácora y contrato" nota="Avance de la obra, fotos y contrato notarial.">
            <div className="space-y-6">
              <BitacoraAvance
                cotizacionId={cot.id}
                avanceActual={avance}
                minimo={gan?.avance_minimo ?? 0}
                maximo={gan?.avance_maximo ?? 0}
                onCambio={recargar}
                onRegistros={setBitacora}
              />
              <ContratoNotarial cotizacionId={cot.id} adjunto={!!cot.tiene_contrato} onCambio={recargar} />
            </div>
          </Seccion>

          <Seccion id="ganancias" titulo="Ganancias">
            {gan ? (
              <dl className="max-w-md space-y-2 tabular-nums">
                <div className="flex justify-between gap-4"><dt>{gan.ganancia_estimada < 0 ? "Pérdida estimada" : "Ganancia estimada"}</dt><dd className="text-lg font-bold">{clp(gan.ganancia_estimada)}</dd></div>
                <div className="flex justify-between gap-4 text-sm text-slate-600"><dt>Cobrado sin IVA</dt><dd>{clp(gan.neto_cobrado)}</dd></div>
              </dl>
            ) : (
              <p className="text-slate-600">Aún no hay datos de ganancias para este proyecto.</p>
            )}
          </Seccion>

          <Seccion id="historial" titulo={`Historial de modificaciones del valor (${cambios.length})`}>
            {cambios.length === 0 ? (
              <p className="text-slate-600">Este proyecto no registra modificaciones de valor.</p>
            ) : (
              <ul className="divide-y divide-slate-200 border-y border-slate-200">
                {cambios.map((c) => (
                  <li key={c.id} className="py-3">
                    <strong className="tabular-nums">{clp(c.total_anterior)} <Icono nombre="flecha-der" className="-mt-0.5 inline h-3.5 w-3.5" /> {clp(c.total_nuevo)}</strong> · {c.motivo}
                    <div className="text-sm text-slate-600">{c.usuario} · {new Date(c.fecha).toLocaleDateString("es-CL")}</div>
                  </li>
                ))}
              </ul>
            )}
          </Seccion>

          {pagando && <PagoModal hito={pagando} onClose={() => setPagando(null)} onSaved={() => { avisar("Listo: los pagos quedaron actualizados. El estado y el avance se ajustaron según lo pagado."); recargar(); }} />}
        </div>
      </div>
    </div>
  );
}
