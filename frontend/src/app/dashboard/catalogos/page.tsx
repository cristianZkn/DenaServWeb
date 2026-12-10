"use client";

/**
 * Materiales y precios: lista filtrable del catálogo, sincronización de precios desde las fichas de las tiendas
 * y ventana para agregar o editar materiales. Las piezas están en `_componentes/`.
 */

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { urlSegura } from "@/lib/url";
import { usePermiso } from "@/lib/rol";
import Paginador from "@/components/ui/Paginador";
import EncabezadoPagina from "@/components/ui/EncabezadoPagina";
import Insignia from "@/components/ui/Insignia";
import Icono from "@/components/ui/Icono";
import TablaResponsiva from "@/components/ui/TablaResponsiva";
import { FilasCargando } from "@/components/ui/Cargando";
import { BTN_PRIMARIO, BTN_SECUNDARIO, CampoBusqueda, ErrorLista, FiltroSegmentado, ZonaLista } from "@/components/ui/ControlesLista";
import { usePaginacionUrl } from "@/hooks/usePaginacionUrl";
import { useParamsUrl } from "@/hooks/useParamsUrl";
import { antiguedad, clp, cumple, ESTADOS, etiquetaUnidad, GRUPOS, GRUPOS_ALFA, NO_MATERIAL, type Estado, type FiltroEstado, type Insumo, type Proveedor } from "./_componentes/comun";
import EtiquetaCategoria from "./_componentes/EtiquetaCategoria";
import FormularioMaterial from "./_componentes/FormularioMaterial";
import { contiene, normalizar } from "@/lib/buscar";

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
      if (ri.ok) { setItems((await ri.json() as Insumo[]).filter((i) => i.categoria !== NO_MATERIAL)); setListo(true); setError(""); }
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

  // Consulta el avance cada 3 s hasta que termina. También se retoma al abrir la página con una lectura en curso.
  const vigilar = useCallback(() => {
    if (sondeo.current) clearInterval(sondeo.current);
    sondeo.current = setInterval(async () => {
      const r = await fetch("/api/insumos/actualizar-precios/estado").catch(() => null);
      if (!r?.ok) return;
      const e: Estado = await r.json();
      setEstado(e);
      if (e.estado !== "running") {
        clearInterval(sondeo.current!);
        sondeo.current = null;
        const res = e.resultado;
        setAviso(
          e.estado === "error"
            ? ""
            : `Listo: ${res?.actualizados ?? 0} con cambios, ${res?.sin_cambio ?? 0} sin cambio, ${res?.sin_stock ?? 0} sin stock, ${res?.errores?.length ?? 0} con problemas.`
        );
        if (e.estado === "error") setError(res?.message || "La actualización falló.");
        cargar();
      }
    }, 3000);
  }, [cargar, setAviso, setError, setEstado]);

  useEffect(() => {
    if (sincronizando && !sondeo.current) vigilar();
  }, [sincronizando, vigilar]);

  const sincronizar = async () => {
    if (sincronizando) return;
    setError(""); setAviso("");
    const r = await fetch("/api/insumos/actualizar-precios", { method: "POST" });
    if (r.status === 202 || r.status === 409) {
      setEstado((p) => ({ ...(p as Estado), estado: "running", resultado: null }));
      vigilar();
    } else {
      setError("No se pudo iniciar la actualización.");
    }
  };

  const q = normalizar(busqueda.trim());
  const porEstado = items.filter((i) => cumple(i, filtroEstado) && (!filtroProveedor || (i.proveedor ?? "Sin proveedor") === filtroProveedor));
  const nombresProveedor = Array.from(new Set(items.map((i) => i.proveedor ?? "Sin proveedor"))).sort((a, b) => a.localeCompare(b, "es"));
  const filtrados = porEstado
    .filter((i) => categoria === "TODOS" || i.categoria === categoria)
    .filter((i) => contiene(`${i.nombre} ${i.proveedor ?? ""}`, q))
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
        descripcion={<>Actualizado:{" "}
          <strong className={ultima.dias > 8 ? "text-amber-300" : "text-white"}>
            {estado?.ultima_actualizacion ? `${new Date(estado.ultima_actualizacion).toLocaleDateString("es-CL")} · ${ultima.texto.toLowerCase()}` : "nunca"}
          </strong></>}
        resumen={[{ texto: "Activos", valor: items.filter((i) => i.activo).length }, { texto: "Desactivados", valor: items.filter((i) => !i.activo).length }, { texto: "Total", valor: items.length }]}
        acciones={<>
          <button type="button" onClick={sincronizar} disabled={sincronizando}
            className={BTN_SECUNDARIO}>
            {sincronizando ? `Leyendo precios… ${estado?.total ? `${estado.hechos ?? 0}/${estado.total}` : ""}` : "Sincronizar precios ahora"}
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
          <div className="w-full sm:w-auto">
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
        {/* Categorías en orden alfabético: en móvil, una fila que se desliza con el dedo (no alarga la página);
            desde tablet, una rejilla de columnas iguales */}
        <div role="group" aria-label="Categoría" className="space-y-2 rounded-md border border-tabla-linea bg-tabla-hover/60 p-3">
          <span className="block text-sm font-semibold text-slate-700">Categoría</span>
          <div className="-mx-3 flex snap-x gap-2 overflow-x-auto px-3 pb-1 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-3">
            {[{ k: "TODOS", t: "Todas", n: porEstado.length, falta: false }, ...GRUPOS_ALFA.map((g) => ({
              k: g.key, t: g.label, n: porEstado.filter((i) => i.categoria === g.key).length,
              falta: g.obligatorio && sinCobertura.some((s) => s.codigo === g.key),
            }))].map((o) => <EtiquetaCategoria key={o.k} o={o} on={o.k === categoria} onClick={() => cambiar({ categoria: o.k === "TODOS" ? null : o.k })} />)}
          </div>
        </div>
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
                    {i.sin_stock && <Insignia tono="rojo" titulo="La tienda lo muestra agotado: no se ofrece para cotizar hasta que vuelva a tener stock"><Icono nombre="alerta" className="h-3 w-3" />Sin stock</Insignia>}
                    {!i.activo && !i.sin_stock && <Insignia tono="gris"><Icono nombre="cerrar" className="h-3 w-3" />{i.verificado ? "Desactivado" : "Por confirmar"}</Insignia>}
                    {i.activo && !i.verificado && <Insignia tono="ambar"><Icono nombre="alerta" className="h-3 w-3" />Sin verificar</Insignia>}
                  </span>
                  {i.ultimo_error && <span className="block text-xs text-red-700" title={i.ultimo_error}><Icono nombre="alerta" className="mr-1 -mt-0.5 inline h-3.5 w-3.5" />{i.ultimo_error.slice(0, 70)}</span>}
                </span>
              ) },
              { clave: "proveedor", titulo: "Proveedor", render: (i) => i.proveedor ?? "—" },
              { clave: "precio_lista", titulo: "Precio de lista", alinear: "der", render: (i) => (
                <span className="flex flex-col items-end gap-0.5">
                  {i.precio_normal != null && <span className="text-xs text-slate-500 line-through">{clp(i.precio_normal)}</span>}
                  <span>{clp(i.precio_lista)}</span>
                  {i.oferta_tienda_pct != null && <Insignia tono="ambar" titulo="Oferta que muestra hoy la tienda">Oferta tienda −{i.oferta_tienda_pct}%</Insignia>}
                  {i.m2_por_unidad > 0 && <span className="text-xs text-slate-600">por plancha</span>}
                </span>
              ) },
              { clave: "descuento_pct", titulo: "Desc. empresa", alinear: "der", render: (i) => i.descuento_pct
                ? <Insignia tono="verde" titulo="Descuento de la empresa (convenio), se edita en el material">Desc. empresa −{i.descuento_pct}%</Insignia> : "—" },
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
