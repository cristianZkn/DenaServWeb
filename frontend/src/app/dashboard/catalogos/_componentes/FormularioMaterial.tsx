"use client";

/**
 * Ventana para agregar o editar un material.
 * Con ficha en línea basta la URL (el servidor lee nombre y precio); sin ficha, o si es una base, el precio se escribe a mano.
 */
import { useEffect, useState } from "react";
import { useDialogo } from "@/components/ui/ConfirmDialog";
import ErrorCampo, { useErrores } from "@/components/ui/ErrorCampo";
import Icono, { type NombreIcono } from "@/components/ui/Icono";
import { BTN_PELIGRO, BTN_PRIMARIO, BTN_SECUNDARIO } from "@/components/ui/ControlesLista";
import { clp, GRUPOS, JSON_HDR, UNIDADES, type Insumo, type Proveedor } from "./comun";

export default function FormularioMaterial({ item, proveedores, onCerrar, onGuardado }: {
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
                  <option value="">{manual ? "Elija una empresa…" : "Detectar por la ficha (Easy, Sodimac, MCT o Ferrelan)"}</option>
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
                  <p className={ayuda}>El nombre y el precio salen de esa página y se actualizan cada semana; el descuento lo pone la empresa. Easy, Sodimac, MCT y Ferrelan se reconocen solas; si la ficha es de otro proveedor, elíjalo arriba en «Empresa».</p>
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
          {item && <button type="button" onClick={eliminar} className={BTN_PELIGRO}>Eliminar</button>}
          <div className="ml-auto flex gap-2">
            <button type="button" onClick={onCerrar} className={BTN_SECUNDARIO}>Cancelar</button>
            <button type="submit" disabled={guardando} className={BTN_PRIMARIO}>
              {guardando ? "Leyendo la ficha…" : "Guardar"}
            </button>
          </div>
        </footer>
      </form>
    </div>
  );
}
