"use client";

import { useDialogo } from "@/components/ConfirmDialog";
import ErrorCampo, { useErrores } from "@/components/ErrorCampo";
import { urlSegura } from "@/lib/url";
import { usePermiso } from "@/lib/rol";
import { CATEGORIAS } from "@/lib/categorias";
import Paginador from "@/components/Paginador";
import EncabezadoPagina from "@/components/EncabezadoPagina";
import Insignia from "@/components/Insignia";
import Icono, { type NombreIcono } from "@/components/Icono";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import TablaResponsiva from "@/components/TablaResponsiva";
import { FilasCargando } from "@/components/Cargando";
import { BTN_PRIMARIO, BTN_SECUNDARIO, CampoBusqueda, ErrorLista, FiltroSegmentado, ZonaLista } from "@/components/ControlesLista";
import { usePaginacionUrl } from "@/lib/usePaginacionUrl";
import { useParamsUrl } from "@/lib/useParamsUrl";

const JSON_HDR = { "Content-Type": "application/json" };

interface Insumo {
  id: number;
  categoria: string;
  nombre: string;
  proveedor_id: number | null;
  proveedor: string | null;
  unidad_medida: string;
  url: string;
  precio_base_unitario: number;
  precio_lista: number | null;
  descuento_pct: number;
  costo_neto: number | null;
  m2_por_unidad: number;
  neto_por_m2: number | null;
  mano_obra_m2: number;
  actualizado_en: string | null;
  verificado: boolean;
  activo: boolean;
  ultimo_error: string;
}

interface Proveedor { id: number; razon_social: string; activo?: boolean }
interface Estado {
  estado: "idle" | "running" | "done" | "error";
  resultado: { actualizados?: number; sin_cambio?: number; errores?: { nombre: string; error: string }[]; a_revisar?: { nombre: string; error: string }[]; message?: string } | null;
  ultima_actualizacion: string | null;
  grupos_sin_cobertura: { codigo: string; nombre: string }[];
}

// Las cuatro primeras son obligatorias: siempre debe haber al menos un producto verificado en cada una.
const OBLIGATORIOS = ["TECHUMBRE", "REVESTIMIENTO", "TABIQUERIA", "BASE_RADIER"]; // deben tener un precio leído de su ficha
const GRUPOS = CATEGORIAS.map((c) => ({ ...c, obligatorio: OBLIGATORIOS.includes(c.key) }));
// En lib/categorias las partidas del presupuesto de referencia empiezan en RADIER_CASA: el filtro las muestra en su propia fila.
const INICIO_PARTIDAS = GRUPOS.findIndex((g) => g.key === "RADIER_CASA");

type OpcionCategoria = { k: string; t: string; n: number; falta: boolean };

/** Etiqueta de categoría seleccionable: píldora con su cantidad; en ámbar si a la categoría le falta un producto verificado. */
function Etiqueta({ o, on, onClick }: { o: OpcionCategoria; on: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold md:min-h-9 ${on
        ? "border-blue-900 bg-blue-900 text-white shadow-sm"
        : o.falta ? "border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-100" : "border-borde-fuerte bg-white text-slate-700 hover:border-blue-400 hover:bg-blue-50 hover:text-blue-900"}`}>
      {o.falta && <Icono nombre="alerta" className="h-3.5 w-3.5" />}
      {o.t}
      <span className={`rounded-full px-1.5 py-0.5 text-xs leading-none tabular-nums ${on ? "bg-white/20" : "bg-tabla-cabecera text-slate-700"}`}>{o.n}</span>
      {o.falta && <span className="sr-only">(falta producto verificado)</span>}
    </button>
  );
}

// Unidades en que se vende un material (las mismas que acepta el servidor).
const UNIDADES = [
  { v: "UN", t: "Unidad" }, { v: "M2", t: "m² (metro cuadrado)" }, { v: "ML", t: "Metro lineal" }, { v: "M3", t: "m³ (metro cúbico)" },
  { v: "KG", t: "Kilo" }, { v: "SACO", t: "Saco" }, { v: "CAJA", t: "Caja" }, { v: "ROLLO", t: "Rollo" }, { v: "PLANCHA", t: "Plancha" },
  { v: "BOLSA", t: "Bolsa" }, { v: "LT", t: "Litro" }, { v: "GL", t: "Global" }, { v: "PAR", t: "Par" },
];
const etiquetaUnidad = (u: string) => UNIDADES.find((x) => x.v === u.toUpperCase())?.t ?? u;

type FiltroEstado = "ACTIVOS" | "DESACTIVADOS" | "POR_CONFIRMAR" | "SIN_VERIFICAR" | "TODOS";
const ESTADOS: { k: FiltroEstado; t: string }[] = [
  { k: "ACTIVOS", t: "Activos" }, { k: "DESACTIVADOS", t: "Desactivados" }, { k: "POR_CONFIRMAR", t: "Por confirmar" },
  { k: "SIN_VERIFICAR", t: "Sin verificar" }, { k: "TODOS", t: "Todos" },
];
const cumple = (i: Insumo, f: FiltroEstado) =>
  f === "TODOS" || (f === "ACTIVOS" && i.activo) || (f === "DESACTIVADOS" && !i.activo && i.verificado) ||
  (f === "POR_CONFIRMAR" && !i.activo && !i.verificado) || (f === "SIN_VERIFICAR" && i.activo && !i.verificado);

const clp = (n: number | null | undefined) =>
  n == null ? "—" : n.toLocaleString("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 });

function antiguedad(iso: string | null) {
  if (!iso) return { texto: "Nunca", dias: Infinity };
  const dias = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  return { texto: dias <= 0 ? "Hoy" : dias === 1 ? "Ayer" : `Hace ${dias} días`, dias };
}

export default function CatalogosPage() {
  return <Suspense fallback={<FilasCargando columnas={5} />}><Catalogos /></Suspense>;
}

function Catalogos() {
  const puedeEditar = usePermiso("editar_materiales"); // sin el permiso el Operador consulta y sincroniza precios, pero no edita materiales
  const { params, escribir } = useParamsUrl();
  const { pagina, porPagina, setPagina, setPorPagina } = usePaginacionUrl([20, 50, 100], 20);
  const busqueda = params.get("q") ?? "";
  const pe = params.get("estado");
  const filtroEstado: FiltroEstado = ESTADOS.some((x) => x.k === pe) ? (pe as FiltroEstado) : "ACTIVOS";
  const categoria = params.get("categoria") ?? "TODOS";
  const filtroProveedor = params.get("proveedor") ?? "";
  const [items, setItems] = useState<Insumo[]>([]);
  const [proveedores, setProveedores] = useState<Proveedor[]>([]);
  const [estado, setEstado] = useState<Estado | null>(null);
  const [cargando, setCargando] = useState(true);
  const [listo, setListo] = useState(false);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");
  const [modal, setModal] = useState<Insumo | "nuevo" | null>(null);
  const sondeo = useRef<ReturnType<typeof setInterval> | null>(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const [ri, rp, re] = await Promise.all([
        fetch("/api/insumos/"),
        fetch("/api/proveedores/"),
        fetch("/api/insumos/actualizar-precios/estado"),
      ]);
      if (ri.ok) { setItems(await ri.json()); setListo(true); setError(""); }
      else setError("No se pudo cargar la lista de materiales.");
      if (rp.ok) setProveedores(await rp.json());
      if (re.ok) setEstado(await re.json());
    } catch {
      setError("No hay conexión con el servidor: no se pudo cargar la lista de materiales.");
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(cargar);
    return () => { if (sondeo.current) clearInterval(sondeo.current); };
  }, [cargar]);

  const sincronizando = estado?.estado === "running";

  // Consulta el avance cada 3 s hasta que termina (la lectura de ~20 fichas tarda cerca de un minuto).
  const vigilar = () => {
    if (sondeo.current) clearInterval(sondeo.current);
    sondeo.current = setInterval(async () => {
      const r = await fetch("/api/insumos/actualizar-precios/estado");
      if (!r.ok) return;
      const e: Estado = await r.json();
      setEstado(e);
      if (e.estado !== "running") {
        clearInterval(sondeo.current!);
        const res = e.resultado;
        setAviso(
          e.estado === "error"
            ? ""
            : `Listo: ${res?.actualizados ?? 0} precios nuevos, ${res?.sin_cambio ?? 0} sin cambio, ${res?.errores?.length ?? 0} con problemas.`
        );
        if (e.estado === "error") setError(res?.message || "La actualización falló.");
        cargar();
      }
    }, 3000);
  };

  const sincronizar = async () => {
    setError(""); setAviso("");
    const r = await fetch("/api/insumos/actualizar-precios", { method: "POST" });
    if (r.status === 202 || r.status === 409) {
      setEstado((p) => ({ ...(p as Estado), estado: "running", resultado: null }));
      vigilar();
    } else {
      setError("No se pudo iniciar la actualización.");
    }
  };

  const q = busqueda.trim().toLowerCase();
  const porEstado = items.filter((i) => cumple(i, filtroEstado) && (!filtroProveedor || (i.proveedor ?? "Sin proveedor") === filtroProveedor));
  const nombresProveedor = Array.from(new Set(items.map((i) => i.proveedor ?? "Sin proveedor"))).sort((a, b) => a.localeCompare(b, "es"));
  const filtrados = porEstado
    .filter((i) => categoria === "TODOS" || i.categoria === categoria)
    .filter((i) => !q || `${i.nombre} ${i.proveedor ?? ""}`.toLowerCase().includes(q))
    .sort((a, b) => GRUPOS.findIndex((g) => g.key === a.categoria) - GRUPOS.findIndex((g) => g.key === b.categoria) || a.nombre.localeCompare(b.nombre));
  const pag = Math.min(pagina, Math.max(1, Math.ceil(filtrados.length / porPagina)));
  const visibles = filtrados.slice((pag - 1) * porPagina, pag * porPagina);
  const sinCobertura = estado?.grupos_sin_cobertura ?? [];
  const ultima = antiguedad(estado?.ultima_actualizacion ?? null);
  const problemas = [...(estado?.resultado?.errores ?? []), ...(estado?.resultado?.a_revisar ?? [])];
  const cambiar = (c: Record<string, string | null>) => escribir({ ...c, pagina: null });
  const nombreCategoria = (k: string) => GRUPOS.find((g) => g.key === k)?.label ?? k;

  return (
    <div className="space-y-5">
      <EncabezadoPagina icono="ladrillo" titulo="Materiales y precios"
        descripcion={<>Precios obtenidos de la ficha de cada producto. Última actualización:{" "}
          <strong className={ultima.dias > 8 ? "text-amber-800" : "text-slate-800"}>
            {estado?.ultima_actualizacion ? `${new Date(estado.ultima_actualizacion).toLocaleDateString("es-CL")} · ${ultima.texto.toLowerCase()}` : "nunca"}
          </strong>. Se actualizan solos cada lunes.</>}
        resumen={[{ texto: "Activos", valor: items.filter((i) => i.activo).length }, { texto: "Desactivados", valor: items.filter((i) => !i.activo).length }, { texto: "Total", valor: items.length }]}
        acciones={<>
          <button type="button" onClick={sincronizar} disabled={sincronizando}
            className={BTN_SECUNDARIO}>
            {sincronizando ? "Leyendo precios…" : "Sincronizar precios ahora"}
          </button>
          {puedeEditar && <button type="button" onClick={() => setModal("nuevo")} className={BTN_PRIMARIO}><Icono nombre="mas" className="h-4 w-4" />Agregar material</button>}
        </>} />

      {error && <ErrorLista texto={error} onReintentar={cargar} />}
      {aviso && <div role="status" className="border-l-4 border-green-600 bg-green-50 px-3 py-2 font-semibold text-green-900">{aviso}</div>}
      {sinCobertura.length > 0 && (
        <div className="border-l-4 border-amber-500 bg-amber-50 px-3 py-2 text-amber-900">
          <Icono nombre="alerta" className="mr-1.5 inline h-4 w-4 -mt-0.5" />
          Falta un producto verificado en: <strong>{sinCobertura.map((g) => g.nombre).join(", ")}</strong>. Agregue uno o
          confirme el que está desactivado.
        </div>
      )}
      {problemas.length > 0 && (
        <details className="border-l-4 border-red-600 bg-red-50 px-3 py-2 text-red-900">
          <summary className="font-semibold cursor-pointer">{problemas.length} productos no se pudieron actualizar (se mantiene su precio anterior)</summary>
          <ul className="mt-2 space-y-1 text-sm">
            {problemas.map((p, i) => <li key={i}><strong>{p.nombre}:</strong> {p.error}</li>)}
          </ul>
        </details>
      )}

      <div className="superficie space-y-4">
      <div className="space-y-3">
        <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
          <CampoBusqueda etiqueta="Buscar material" placeholder="Material o proveedor" id="mt-buscar" />
          <div>
            <label htmlFor="mt-prov" className="mb-1 block text-sm font-semibold text-slate-700">Proveedor</label>
            <select id="mt-prov" value={filtroProveedor} onChange={(e) => cambiar({ proveedor: e.target.value || null })} className="sm:!w-56">
              <option value="">Todos los proveedores</option>
              {nombresProveedor.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
        </div>
        <FiltroSegmentado<FiltroEstado> etiqueta="Estado" valor={filtroEstado} onChange={(k) => cambiar({ estado: k === "ACTIVOS" ? null : k })}
          opciones={ESTADOS.map((e) => ({ k: e.k, t: e.t, n: items.filter((i) => cumple(i, e.k)).length }))
            .filter((o) => o.n > 0 || o.k === "ACTIVOS" || o.k === "TODOS" || o.k === filtroEstado)} />
        {/* Categorías ordenadas en dos filas: materiales del cotizador y partidas del presupuesto de referencia */}
        {(() => {
          const opciones: OpcionCategoria[] = GRUPOS.map((g) => ({
            k: g.key, t: g.label, n: porEstado.filter((i) => i.categoria === g.key).length,
            falta: g.obligatorio && sinCobertura.some((s) => s.codigo === g.key),
          }));
          const visible = (o: OpcionCategoria) => o.n > 0 || o.k === categoria || o.falta;
          const filas = [
            { titulo: "Materiales", items: opciones.slice(0, INICIO_PARTIDAS).filter(visible) },
            { titulo: "Presupuesto de referencia", items: opciones.slice(INICIO_PARTIDAS).filter(visible) },
          ].filter((f) => f.items.length > 0);
          const elegir = (k: string) => cambiar({ categoria: k === "TODOS" ? null : k });
          return (
            <div role="group" aria-label="Categoría" className="space-y-2 rounded-md border border-tabla-linea bg-tabla-hover/60 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-slate-700">Categoría</span>
                <Etiqueta o={{ k: "TODOS", t: "Todas", n: porEstado.length, falta: false }} on={categoria === "TODOS"} onClick={() => elegir("TODOS")} />
              </div>
              {filas.map((f) => (
                <div key={f.titulo} className="flex flex-col gap-1.5 sm:flex-row sm:items-start sm:gap-3">
                  <span className="shrink-0 pt-0 text-xs font-semibold uppercase tracking-wide text-slate-600 sm:w-44 sm:pt-2.5">{f.titulo}</span>
                  <div className="flex flex-wrap gap-2">
                    {f.items.map((o) => <Etiqueta key={o.k} o={o} on={o.k === categoria} onClick={() => elegir(o.k)} />)}
                  </div>
                </div>
              ))}
            </div>
          );
        })()}
        <p className="text-sm text-slate-600" aria-live="polite">{filtrados.length} {filtrados.length === 1 ? "material" : "materiales"}</p>
      </div>

      {!listo && !error ? <FilasCargando columnas={6} /> : listo && (
        <ZonaLista recargando={cargando}>
          <TablaResponsiva<Insumo> leyenda="Materiales y precios" filas={visibles} claveFila={(i) => i.id}
            vacio={<p className="py-8 text-center text-slate-600">{items.length === 0
              ? `Aún no hay materiales.${puedeEditar ? " Agrega el primero con «Agregar material»." : ""}`
              : "No hay materiales con estos filtros."}</p>}
            columnas={[
              { clave: "nombre", titulo: "Material", principal: true, render: (i) => (
                <span className={`block font-normal ${i.activo ? "" : "opacity-70"}`}>
                  <span className="block font-semibold text-slate-900">
                    {i.url ? <a href={urlSegura(i.url)} target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">{i.nombre}<Icono nombre="externo" className="ml-1 -mt-0.5 inline h-3.5 w-3.5" /></a> : i.nombre}
                  </span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-1.5">
                    {categoria === "TODOS" && <span className="rounded-full bg-tabla-cabecera px-2 py-0.5 text-xs font-semibold text-slate-700 ring-1 ring-tabla-linea">{nombreCategoria(i.categoria)}</span>}
                    <span className="text-xs text-slate-600">Se vende por {etiquetaUnidad(i.unidad_medida).toLowerCase()}</span>
                    {!i.activo && <Insignia tono="gris"><Icono nombre="cerrar" className="h-3 w-3" />{i.verificado ? "Desactivado" : "Por confirmar"}</Insignia>}
                    {i.activo && !i.verificado && <Insignia tono="ambar"><Icono nombre="alerta" className="h-3 w-3" />Sin verificar</Insignia>}
                  </span>
                  {i.ultimo_error && <span className="block text-xs text-red-700" title={i.ultimo_error}><Icono nombre="alerta" className="mr-1 -mt-0.5 inline h-3.5 w-3.5" />{i.ultimo_error.slice(0, 70)}</span>}
                </span>
              ) },
              { clave: "proveedor", titulo: "Proveedor", render: (i) => i.proveedor ?? "—" },
              { clave: "precio_lista", titulo: "Precio de lista", alinear: "der", render: (i) => (
                <span>{clp(i.precio_lista)}{i.m2_por_unidad > 0 && <span className="block text-xs text-slate-600">por plancha</span>}</span>
              ) },
              { clave: "descuento_pct", titulo: "Desc.", alinear: "der", render: (i) => i.descuento_pct ? <Insignia tono="verde">−{i.descuento_pct}%</Insignia> : "—" },
              { clave: "costo_neto", titulo: "Costo neto", alinear: "der", render: (i) => (
                <span className="font-bold text-slate-900">{clp(i.costo_neto)}{i.neto_por_m2 != null && <span className="block text-xs font-normal text-slate-600">{clp(i.neto_por_m2)} por m²</span>}</span>
              ) },
              { clave: "actualizado_en", titulo: "Actualizado", render: (i) => {
                const a = antiguedad(i.actualizado_en);
                const tono = !i.url ? "gris" : a.dias <= 8 ? "verde" : a.dias <= 15 ? "ambar" : "rojo";
                return (
                  <Insignia tono={tono} titulo={i.actualizado_en ? new Date(i.actualizado_en).toLocaleString("es-CL") : "Precio ingresado a mano"}>
                    <Icono nombre={tono === "verde" ? "check" : tono === "gris" ? "lapiz" : "alerta"} className="h-3 w-3" />{i.url ? a.texto : "Manual"}
                  </Insignia>
                );
              } },
            ]}
            accion={puedeEditar ? (i) => <button type="button" onClick={() => setModal(i)} className={BTN_SECUNDARIO} aria-label={`Editar ${i.nombre}`}>Editar</button> : undefined} />
          {filtrados.length > 0 && <Paginador total={filtrados.length} pagina={pag} porPagina={porPagina} onPagina={setPagina} onPorPagina={setPorPagina} opciones={[20, 50, 100]} />}
        </ZonaLista>
      )}
      </div>

      {modal && (
        <FormularioMaterial
          item={modal === "nuevo" ? null : modal}
          proveedores={proveedores}
          onCerrar={() => setModal(null)}
          onGuardado={(msg) => { setModal(null); setAviso(msg); cargar(); }}
        />
      )}
    </div>
  );
}

function FormularioMaterial({ item, proveedores, onCerrar, onGuardado }: {
  item: Insumo | null; proveedores: Proveedor[]; onCerrar: () => void; onGuardado: (msg: string) => void;
}) {
  const { preguntar, dialogo } = useDialogo();
  const [f, setF] = useState({
    categoria: item?.categoria ?? "TABIQUERIA",
    nombre: item?.nombre ?? "",
    fuente_url: item?.url ?? "",
    m2_por_unidad: item?.m2_por_unidad ? String(item.m2_por_unidad) : "",
    mano_obra_m2: item?.mano_obra_m2 ? String(item.mano_obra_m2) : "",
    precio_base_unitario: item ? String(item.precio_base_unitario) : "",
    proveedor_id: item?.proveedor_id ? String(item.proveedor_id) : "",
    sin_ficha: item ? !item.url : false,
    unidad_medida: item?.unidad_medida || "",
    descuento_pct: item?.descuento_pct ? String(item.descuento_pct) : "",
    activo: item?.activo ?? true,
    verificado: item?.verificado ?? false,
  });
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const { errores, limpiar, props } = useErrores();
  // Las bases se cotizan a mano por m²; cualquier otro material puede ingresarse a mano si su proveedor no tiene ficha en línea.
  const manual = f.categoria === "BASE_TERRENO" || f.sin_ficha;
  const set = (k: string, v: string | boolean) => setF((p) => ({ ...p, [k]: v }));

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!manual && !f.fuente_url.trim()) return setError("Pegue la dirección (URL) de la ficha del producto, o marque que no tiene ficha en línea.");
    if (manual && !f.nombre.trim()) return setError("Escriba el nombre del material.");
    if (!manual && !/^https?:\/\//i.test(f.fuente_url.trim())) return setError("La dirección de la ficha debe comenzar con http:// o https://");
    if (manual && f.nombre.trim().length > 150) return setError("El nombre puede tener hasta 150 caracteres.");
    if (Number(f.precio_base_unitario) < 0 || Number(f.m2_por_unidad) < 0 || Number(f.mano_obra_m2) < 0) return setError("Los precios y medidas no pueden ser negativos.");
    if (manual && !f.proveedor_id) return setError("Elija la empresa a la que se le compra este material.");
    if (f.categoria !== "BASE_TERRENO" && !f.unidad_medida) return setError("Elija la unidad de medida del material (cómo se vende: unidad, caja, plancha, m²…).");
    if (Number(f.descuento_pct) < 0 || Number(f.descuento_pct) > 100) return setError("El descuento debe estar entre 0 y 100 %.");
    setGuardando(true);
    const payload: Record<string, unknown> = {
      categoria: f.categoria, nombre: f.nombre.trim(), activo: f.activo, verificado: f.verificado,
      fuente_url: manual ? "" : f.fuente_url.trim(),
      unidad_medida: f.categoria === "BASE_TERRENO" ? "M2" : f.unidad_medida,
      descuento_pct: Number(f.descuento_pct) || 0,
    };
    if (f.proveedor_id) payload.proveedor_id = Number(f.proveedor_id);
    if (manual) {
      payload.precio_base_unitario = Number(f.precio_base_unitario) || 0;
    }
    if (f.categoria === "REVESTIMIENTO" && f.m2_por_unidad) payload.m2_por_unidad = Number(f.m2_por_unidad);
    payload.mano_obra_m2 = Number(f.mano_obra_m2) || 0;
    try {
      const r = await fetch(item ? `/api/catalogo-tipos/${item.id}` : "/api/catalogo-tipos/", {
        method: item ? "PUT" : "POST", headers: JSON_HDR, body: JSON.stringify(payload),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) return setError(data.message || "No se pudo guardar.");
      onGuardado(item ? "Cambios guardados." : "Material agregado: el precio se leyó de la ficha.");
    } catch {
      setError("No hay conexión con el servidor.");
    } finally {
      setGuardando(false);
    }
  };

  const eliminar = async () => {
    if (!item || !(await preguntar({ titulo: "¿Seguro que desea eliminar este material?", mensaje: `«${item.nombre}» se eliminará de forma definitiva.`, peligro: true }))) return;
    const r = await fetch(`/api/catalogo-tipos/${item.id}`, { method: "DELETE" });
    if (r.ok) onGuardado("Material eliminado.");
    else setError((await r.json().catch(() => ({}))).message || "No se pudo eliminar (puede estar usado en una cotización). Desactívelo en su lugar.");
  };

  // Esc cierra la ventana (también se cierra al hacer clic fuera del recuadro).
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape" && !guardando) onCerrar(); };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  });

  const etiqueta = "block text-sm font-semibold text-slate-700 mb-1";
  const ayuda = "text-sm text-slate-500 mt-1";
  const tarjeta = "rounded-md border border-slate-200 bg-white p-4 space-y-4";
  const titulo = (icono: NombreIcono, texto: string) => (
    <h3 className="flex items-center gap-2 text-base font-extrabold text-blue-900"><Icono nombre={icono} className="h-5 w-5 text-amber-500" />{texto}</h3>
  );
  const conFicha = !manual;
  return (
    <div className="fixed inset-0 bg-blue-950/55 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 z-50" role="dialog" aria-modal="true" aria-labelledby="m-titulo"
      onMouseDown={(e) => { if (e.target === e.currentTarget && !guardando) onCerrar(); }}>
      {dialogo}
      <form onSubmit={guardar} className="bg-slate-50 rounded-[10px] shadow-lg w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden ring-1 ring-black/10">
        <header className="flex items-start gap-3 bg-gradient-to-r from-blue-900 to-blue-700 px-5 py-4 text-white">
          <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-white/15"><Icono nombre="ladrillo" className="h-6 w-6" /></span>
          <div className="min-w-0 mr-auto">
            <h2 id="m-titulo" className="text-xl font-extrabold leading-tight">{item ? "Editar material" : "Agregar material"}</h2>
            <p className="truncate text-sm text-blue-100">{item ? item.nombre : "Complete los datos del producto para poder cotizarlo."}</p>
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className="btn btn-icono btn-fantasma shrink-0 !text-blue-100 hover:!bg-white/15"><Icono nombre="cerrar" className="h-4 w-4 mx-auto" /></button>
        </header>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {error && <div role="alert" className="bg-red-50 border-l-4 border-red-500 text-red-800 p-3 rounded-r-md text-sm font-semibold">{error}</div>}

          {/* Producto */}
          <section className={tarjeta}>
            {titulo("caja", "Producto")}
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className={etiqueta} htmlFor="m-cat">Categoría</label>
                <select id="m-cat" value={f.categoria} onChange={(e) => set("categoria", e.target.value)}>
                  {GRUPOS.map((g) => <option key={g.key} value={g.key}>{g.label}</option>)}
                </select>
              </div>
              <div>
                <label className={etiqueta} htmlFor="m-prov">Empresa (proveedor){manual ? " *" : ""}</label>
                <select {...props("m-prov")} required={manual} value={f.proveedor_id} onChange={(e) => { set("proveedor_id", e.target.value); limpiar("m-prov"); }}>
                  <option value="">{manual ? "Elija una empresa…" : "Detectar por la ficha"}</option>
                  {proveedores.filter((p) => p.activo !== false).map((p) => <option key={p.id} value={p.id}>{p.razon_social}</option>)}
                </select>
                <ErrorCampo id="m-prov" texto={errores["m-prov"]} />
              </div>
            </div>
            <p className={ayuda}>La lista de empresas sale de «Proveedores». ¿Falta una? Agréguela primero en esa sección.</p>

            {f.categoria !== "BASE_TERRENO" && (
              <label className="flex items-start gap-2 cursor-pointer rounded-md bg-slate-50 p-3 ring-1 ring-slate-200">
                <input type="checkbox" className="!w-5 !min-h-0 mt-0.5" checked={f.sin_ficha} onChange={(e) => set("sin_ficha", e.target.checked)} />
                <span className="text-sm">Este material no tiene ficha en línea: ingresaré el precio a mano.</span>
              </label>
            )}

            {manual ? (
              <div>
                <label className={etiqueta} htmlFor="m-nom">Nombre del material *</label>
                <input {...props("m-nom")} required maxLength={150} value={f.nombre} onChange={(e) => { set("nombre", e.target.value); limpiar("m-nom"); }}
                  placeholder={f.categoria === "BASE_TERRENO" ? "Ej: Radier H20 10 cm" : "Ej: Clavos 3 pulgadas"} />
                <ErrorCampo id="m-nom" texto={errores["m-nom"]} />
              </div>
            ) : (
              <>
                <div>
                  <label className={etiqueta} htmlFor="m-url">Dirección de la ficha del producto *</label>
                  <input {...props("m-url")} type="url" required value={f.fuente_url} onChange={(e) => { set("fuente_url", e.target.value); limpiar("m-url"); }}
                    placeholder="https://www.sodimac.cl/sodimac-cl/product/…" />
                  <ErrorCampo id="m-url" texto={errores["m-url"]} />
                  <p className={ayuda}>Hoy se leen solas las fichas de Easy, Sodimac, MCT y Ferrelan. El nombre y el precio salen de esa página; el descuento lo pone la empresa.</p>
                </div>
                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label className={etiqueta} htmlFor="m-nom2">Nombre (opcional)</label>
                    <input id="m-nom2" value={f.nombre} onChange={(e) => set("nombre", e.target.value)} placeholder="Si lo deja vacío se usa el de la tienda" />
                  </div>
                  {f.categoria === "REVESTIMIENTO" && (
                    <div>
                      <label className={etiqueta} htmlFor="m-m2">m² que cubre cada unidad</label>
                      <input id="m-m2" type="number" min="0" step="0.01" value={f.m2_por_unidad} onFocus={(e) => e.target.select()}
                        onChange={(e) => set("m2_por_unidad", e.target.value)} placeholder="Se calcula con las medidas" />
                    </div>
                  )}
                </div>
              </>
            )}

            {f.categoria !== "BASE_TERRENO" && (
              <div>
                <label className={etiqueta} htmlFor="m-uni">Unidad de medida *</label>
                <select {...props("m-uni")} required value={f.unidad_medida} onChange={(e) => { set("unidad_medida", e.target.value); limpiar("m-uni"); }} aria-invalid={errores["m-uni"] || error.includes("unidad de medida") ? true : undefined}>
                  <option value="" disabled>Elija cómo se vende…</option>
                  {UNIDADES.map((u) => <option key={u.v} value={u.v}>{u.t}</option>)}
                </select>
                <ErrorCampo id="m-uni" texto={errores["m-uni"]} />
                <p className={ayuda}>Cómo se vende el producto: por unidad, saco, caja, plancha, rollo, m², etc.</p>
              </div>
            )}
          </section>

          {/* Precio */}
          <section className={tarjeta}>
            {titulo("dolar", "Precio y descuento")}
            {manual ? (
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className={etiqueta} htmlFor="m-pre">{f.categoria === "BASE_TERRENO" ? "Precio por m² (lista)" : "Precio de lista ($)"}</label>
                  <input id="m-pre" type="number" min="0" step="500" value={f.precio_base_unitario} onFocus={(e) => e.target.select()}
                    onChange={(e) => set("precio_base_unitario", e.target.value)} />
                  <p className={ayuda}>Precio normal, sin descuento. Use solo precios reales: el material aparece en el cotizador.</p>
                </div>
                <div>
                  <label className={etiqueta} htmlFor="m-dcto">Descuento (%)</label>
                  <input id="m-dcto" type="number" min="0" max="100" step="0.01" value={f.descuento_pct} onFocus={(e) => e.target.select()}
                    onChange={(e) => set("descuento_pct", e.target.value)} placeholder="0" />
                  <p className={ayuda}>Si consigue un descuento en este producto, escríbalo: se resta al precio de lista.</p>
                </div>
              </div>
            ) : item ? (
              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="rounded-md bg-slate-50 p-3 ring-1 ring-slate-200"><div className="text-xs font-semibold text-slate-500">Precio de lista</div><div className="font-extrabold tabular-nums">{clp(item.precio_lista)}</div></div>
                <div className="rounded-md bg-green-50 p-3 ring-1 ring-green-200"><div className="text-xs font-semibold text-green-800">Descuento</div><div className="font-extrabold tabular-nums text-green-800">{item.descuento_pct ? `−${item.descuento_pct}%` : "Sin descuento"}</div></div>
                <div className="rounded-md bg-blue-50 p-3 ring-1 ring-blue-200"><div className="text-xs font-semibold text-blue-800">Costo neto</div><div className="font-extrabold tabular-nums text-blue-900">{clp(item.costo_neto)}</div></div>
              </div>
            ) : null}
            {conFicha && (
              <>
                <div className="max-w-xs">
                  <label className={etiqueta} htmlFor="m-dcto-ficha">Descuento de la empresa (%)</label>
                  <input id="m-dcto-ficha" type="number" min="0" max="100" step="0.01" value={f.descuento_pct} onFocus={(e) => e.target.select()}
                    onChange={(e) => set("descuento_pct", e.target.value)} placeholder="0" />
                </div>
                <p className="text-sm text-slate-600 rounded-md bg-slate-50 p-3 ring-1 ring-slate-200">
                  El precio de lista se lee de la ficha de la tienda cada lunes. El descuento es el convenio de la empresa: la actualización no lo cambia.
                </p>
              </>
            )}
          </section>

          {/* Instalación */}
          <section className={tarjeta}>
            {titulo("herramienta", "Mano de obra por instalación")}
            <div>
              <label className={etiqueta} htmlFor="m-mo">Tarifa por m² instalado (opcional)</label>
              <input id="m-mo" type="number" min="0" step="100" value={f.mano_obra_m2} onFocus={(e) => e.target.select()}
                onChange={(e) => set("mano_obra_m2", e.target.value)} placeholder="Ej.: 2000 para el OSB Smartside Lap" />
              <p className={ayuda}>
                Tarifa habitual si a cada trabajador se le paga aparte por instalar este material. En cada cotización se puede quitar o cambiar sin
                tocar este valor; si la tarifa sube, edítela aquí una vez: las cotizaciones nuevas la usan y las ya emitidas conservan la suya.
              </p>
            </div>
          </section>

          {/* Estado */}
          <section className={tarjeta}>
            {titulo("check-circulo", "Estado")}
            <label className="flex items-start gap-2 cursor-pointer">
              <input type="checkbox" className="!w-5 !min-h-0 mt-0.5" checked={f.verificado} onChange={(e) => set("verificado", e.target.checked)} />
              <span><strong>Confirmo que es el producto correcto.</strong> <span className="text-sm text-slate-500">Al marcarlo se vuelve a leer el precio de la ficha.</span></span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" className="!w-5 !min-h-0" checked={f.activo} onChange={(e) => set("activo", e.target.checked)} />
              <span>Disponible para cotizar</span>
            </label>
          </section>
        </div>

        <footer className="flex items-center gap-3 border-t border-slate-200 bg-white px-4 sm:px-5 py-3">
          {item && <button type="button" onClick={eliminar} className="btn btn-peligro">Eliminar</button>}
          <div className="ml-auto flex gap-2">
            <button type="button" onClick={onCerrar} className="btn btn-secundario">Cancelar</button>
            <button type="submit" disabled={guardando} className="btn btn-primario">
              {guardando ? "Leyendo la ficha…" : "Guardar"}
            </button>
          </div>
        </footer>
      </form>
    </div>
  );
}
