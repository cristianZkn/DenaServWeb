"use client";

import EncabezadoPagina from "@/components/ui/EncabezadoPagina";
import { useDialogo } from "@/components/ui/ConfirmDialog";
import ErrorCampo, { useErrores } from "@/components/ui/ErrorCampo";
import Icono from "@/components/ui/Icono";
import Insignia from "@/components/ui/Insignia";
import { FilasCargando, ReglaNivel } from "@/components/ui/Cargando";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { usePermiso } from "@/lib/rol";
import { FiltroSegmentado } from "@/components/ui/ControlesLista";
import { useParamsUrl } from "@/hooks/useParamsUrl";
import { useTiposArriendo, type TipoArriendo } from "@/components/proyecto/Arriendos";

const JSON_HDR = { "Content-Type": "application/json" };

interface Tarifa {
  clave: string;
  grupo: string;
  nombre: string;
  unidad: string;
  descripcion: string;
  valor: number;
  valor_de_fabrica: number;
  modificada: boolean;
}

interface Combustible {
  tipo: string;
  nombre: string;
  precio: number | null;
  manual: boolean;
  zona: string;
  fuente: string;
  actualizado_en: string | null;
}
const fmt = (n: number) => n.toLocaleString("es-CL", { maximumFractionDigits: 2 });

const btn = "btn btn-secundario";
const btnPrimario = "btn btn-primario";
// Listas de valores en filas: nombre a la izquierda y el valor con sus botones en una columna fija, alineada en todas las filas.
const lista = "divide-y divide-slate-200 overflow-hidden rounded-md border border-slate-200 bg-white";
const fila = "grid gap-3 px-4 py-3 md:grid-cols-[minmax(0,1fr)_26rem] md:items-center";
const acciones = "flex flex-wrap items-center gap-2";

export default function TarifasPage() {
  return <Suspense fallback={<FilasCargando filas={5} columnas={2} />}><Tarifas /></Suspense>;
}

function Tarifas() {
  const { params, escribir } = useParamsUrl();
  const puedeEditar = usePermiso("editar_tarifas"); // sin el permiso los valores se ven, pero no se cambian
  const [tarifas, setTarifas] = useState<Tarifa[]>([]);
  const [editando, setEditando] = useState<Record<string, string>>({}); // clave -> texto que se está escribiendo
  const [guardando, setGuardando] = useState("");
  const [guardado, setGuardado] = useState(""); // clave recién guardada (se apaga sola)
  const [loading, setLoading] = useState(true);
  const [falloTarifas, setFalloTarifas] = useState(false);
  const [comb, setComb] = useState<{ filas: Combustible[]; error: string | null }>({ filas: [], error: null });
  const [editandoComb, setEditandoComb] = useState<Record<string, string>>({});
  const [consultando, setConsultando] = useState(true);
  const { preguntar, dialogo } = useDialogo();
  const { errores, limpiar, fallar, props: ep } = useErrores();
  const avisar = (mensaje: string) => void preguntar({ titulo: "No se pudo completar la acción", mensaje, soloAviso: true });
  const temporizador = useRef<ReturnType<typeof setTimeout>>(undefined);
  const marcarGuardado = (clave: string) => {
    setGuardado(clave);
    clearTimeout(temporizador.current);
    temporizador.current = setTimeout(() => setGuardado(""), 2500);
  };
  useEffect(() => () => clearTimeout(temporizador.current), []);

  const cargarTarifas = useCallback(() => {
    fetch("/api/tarifas/")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setTarifas)
      .catch(() => setFalloTarifas(true))
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => { cargarTarifas(); }, [cargarTarifas]);

  const leerComb = async () => {
    try {
      const res = await fetch("/api/combustibles/estado/", { cache: "no-store" });
      if (res.ok) setComb(await res.json());
      else avisar("No se pudo cargar el precio del combustible.");
    } finally {
      setConsultando(false);
    }
  };
  const consultarCne = async () => {
    setConsultando(true);
    const r = await fetch("/api/combustibles/actualizar/", { method: "POST" }).catch(() => null);
    if (!r?.ok) avisar((await r?.json().catch(() => null))?.message || "La CNE no respondió; se mantienen los precios guardados.");
    await leerComb();
  };
  useEffect(() => { leerComb(); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fijarComb = async (c: Combustible) => {
    const id = `c-${c.tipo}`;
    const valor = Number(editandoComb[c.tipo]);
    if (fallar(!Number.isFinite(valor) || valor <= 0 ? { [id]: "Ingrese el precio por litro, mayor que 0." } : {})) return;
    setGuardando(id);
    const res = await fetch(`/api/combustibles/${c.tipo}`, { method: "PUT", headers: JSON_HDR, body: JSON.stringify({ valor }) });
    const data = await res.json().catch(() => ({}));
    setGuardando("");
    if (!res.ok) return avisar(data.message || "No se pudo guardar el precio.");
    setComb(data);
    setEditandoComb((prev) => { const resto = { ...prev }; delete resto[c.tipo]; return resto; });
    marcarGuardado(id);
  };

  const volverACne = async (c: Combustible) => {
    const res = await fetch(`/api/combustibles/${c.tipo}`, { method: "DELETE" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return avisar(data.message || "No se pudo volver al precio de la CNE.");
    setComb(data);
  };

  const reemplazar = (t: Tarifa) => {
    setTarifas((prev) => prev.map((x) => (x.clave === t.clave ? t : x)));
    setEditando((prev) => { const resto = { ...prev }; delete resto[t.clave]; return resto; });
  };

  const guardar = async (t: Tarifa) => {
    const id = `t-${t.clave}`;
    const texto = editando[t.clave];
    const valor = Number(texto);
    if (fallar(texto === undefined || texto.trim() === "" || !Number.isFinite(valor) || valor < 0 ? { [id]: "Ingrese un valor numérico mayor o igual a 0." } : {})) return;
    setGuardando(id);
    const res = await fetch(`/api/tarifas/${t.clave}`, { method: "PUT", headers: JSON_HDR, body: JSON.stringify({ valor }) });
    setGuardando("");
    if (!res.ok) return avisar((await res.json().catch(() => ({}))).message || "No se pudo guardar el valor.");
    reemplazar(await res.json());
    marcarGuardado(id);
  };

  const restablecer = async (t: Tarifa) => {
    if (!(await preguntar({ titulo: `¿Volver «${t.nombre}» a su valor original?`, mensaje: `Quedará en ${fmt(t.valor_de_fabrica)} ${t.unidad}.`, peligro: true }))) return;
    const res = await fetch(`/api/tarifas/${t.clave}`, { method: "DELETE" });
    if (!res.ok) return avisar("No se pudo restablecer el valor.");
    reemplazar(await res.json());
  };

  const textoGuardar = (id: string) => (guardando === id ? "Guardando…" : guardado === id ? "Guardado" : "Guardar");
  const grupos = Array.from(new Set(tarifas.map((t) => t.grupo)));
  // Un grupo a la vez (pestañas guardadas en la URL): evita una página larguísima de tarifas.
  const pedido = params.get("grupo");
  const grupo = pedido && grupos.includes(pedido) ? pedido : grupos[0];

  return (
    <div className="space-y-6">
      {dialogo}
      <EncabezadoPagina icono="dolar" titulo="Tarifas"
        descripcion="Valores base del cotizador." />

      {/* Tarifas */}
        <section aria-labelledby="tar-titulo" className="superficie space-y-4">
          <div className="border-b border-borde pb-2">
            <h2 id="tar-titulo" className="text-xl text-slate-900">Tarifas del cálculo</h2>
            <p className="text-sm text-slate-600">Valores con que se calculan las cotizaciones nuevas. Las ya guardadas no cambian.</p>
          </div>
          {loading ? (
            <FilasCargando filas={5} columnas={2} />
          ) : falloTarifas ? (
            <div role="alert" className="space-y-3 py-4">
              <p className="text-red-700">No se pudieron cargar las tarifas.</p>
              <button type="button" onClick={() => { setLoading(true); setFalloTarifas(false); cargarTarifas(); }} className={btnPrimario}>Reintentar</button>
            </div>
          ) : (
            <>
              <FiltroSegmentado etiqueta="Grupo" valor={grupo} onChange={(g) => escribir({ grupo: g === grupos[0] ? null : g })}
                opciones={grupos.map((g) => ({ k: g, t: g, n: tarifas.filter((t) => t.grupo === g).length }))} />
              <div>
                <ul className={lista}>
                  {tarifas.filter((t) => t.grupo === grupo).map((t) => {
                    const id = `t-${t.clave}`;
                    const texto = editando[t.clave];
                    const sinGuardar = texto !== undefined && Number(texto) !== t.valor;
                    return (
                      <li key={t.clave} className={fila}>
                        <div className="min-w-0">
                          <label htmlFor={id} className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">
                            {t.nombre}
                            {t.modificada && <Insignia tono="ambar"><Icono nombre="lapiz" className="h-3 w-3" />Modificada</Insignia>}
                          </label>
                          <p className="text-sm text-slate-600">{t.descripcion}</p>
                          {t.modificada && <p className="mt-0.5 text-xs text-slate-600 tabular-nums">Valor original: {fmt(t.valor_de_fabrica)} {t.unidad}</p>}
                        </div>
                        <div className={acciones}>
                          <div className="relative">
                            <input {...ep(id)} required readOnly={!puedeEditar} type="number" inputMode="decimal" min="0" step="any"
                              value={texto ?? String(t.valor)}
                              onFocus={(e) => e.target.select()}
                              onWheel={(e) => (e.target as HTMLInputElement).blur()}
                              onChange={(e) => { setEditando({ ...editando, [t.clave]: e.target.value }); limpiar(id); }}
                              className="!w-40 pr-14 text-right tabular-nums" />
                            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-slate-600">{t.unidad}</span>
                          </div>
                          {puedeEditar && (
                            <>
                              {t.modificada && <button type="button" onClick={() => restablecer(t)} className={btn}>Restablecer</button>}
                              {(sinGuardar || guardando === id || guardado === id) && (
                                <button type="button" onClick={() => guardar(t)} disabled={!sinGuardar || guardando === id} className={btnPrimario}>{textoGuardar(id)}</button>
                              )}
                            </>
                          )}
                        </div>
                        {(sinGuardar || errores[id]) && (
                          <div className="md:col-start-2">
                            {sinGuardar && <p className="text-sm text-slate-600 tabular-nums">Antes: {fmt(t.valor)} {t.unidad}</p>}
                            <ErrorCampo id={id} texto={errores[id]} />
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            </>
          )}
        </section>

        {/* Combustibles */}
        <section aria-labelledby="comb-titulo" className="superficie relative space-y-4">
          {consultando && <ReglaNivel etiqueta="Consultando precios" />}
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-borde pb-2">
            <div className="min-w-64 flex-1">
              <h2 id="comb-titulo" className="text-xl text-slate-900">Precio del combustible</h2>
              <p className="text-sm text-slate-600">
                Se consulta a la CNE (Bencina en Línea). Si no responde, o quiere usar otro valor, escríbalo aquí: el precio manual rige hasta que vuelva al de la CNE.
              </p>
            </div>
            <button type="button" onClick={() => consultarCne()} disabled={consultando} className={btn}>{consultando ? "Consultando…" : "Consultar a la CNE"}</button>
          </div>
          {comb.error && (
            <p role="alert" className="border-l-4 border-ambar bg-amber-50 px-3 py-2 text-sm text-amber-900">
              {comb.error} Puede ingresar los precios a mano mientras tanto.
            </p>
          )}
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {comb.filas.map((c) => {
              const id = `c-${c.tipo}`;
              const texto = editandoComb[c.tipo];
              const sinGuardar = texto !== undefined && texto !== "" && Number(texto) !== c.precio;
              return (
                <li key={c.tipo} className="flex flex-col gap-3 rounded-md border border-slate-200 bg-white p-4">
                  <div>
                    <label htmlFor={id} className="flex flex-wrap items-center justify-between gap-2 font-semibold text-slate-900">
                      {c.nombre}
                      {c.precio === null ? (
                        <Insignia tono="rojo"><Icono nombre="alerta" className="h-3 w-3" />Sin precio</Insignia>
                      ) : c.manual ? (
                        <Insignia tono="ambar"><Icono nombre="lapiz" className="h-3 w-3" />Manual</Insignia>
                      ) : (
                        <Insignia tono="verde"><Icono nombre="check-circulo" className="h-3 w-3" />CNE</Insignia>
                      )}
                    </label>
                    <p className="mt-1 text-xs text-slate-600">
                      {c.precio === null
                        ? "Aún no hay un precio: ingréselo a mano o consulte a la CNE."
                        : `${c.fuente}${c.zona ? ` · ${c.zona}` : ""} · ${c.actualizado_en ? new Date(c.actualizado_en).toLocaleString("es-CL", { dateStyle: "short", timeStyle: "short" }) : ""}`}
                    </p>
                    {puedeEditar && c.manual && (
                      <button type="button" onClick={() => volverACne(c)} className="mt-1 text-xs font-semibold text-slate-800 underline underline-offset-2 hover:text-slate-950">
                        Volver al precio de la CNE
                      </button>
                    )}
                  </div>
                  <div className="mt-auto flex flex-wrap items-center gap-2">
                    <div className="relative w-full">
                      <input {...ep(id)} required readOnly={!puedeEditar} type="number" inputMode="numeric" min="1" step="1" placeholder="Ej.: 1500"
                        value={texto ?? (c.precio === null ? "" : String(c.precio))}
                        onFocus={(e) => e.target.select()} onWheel={(e) => (e.target as HTMLInputElement).blur()}
                        onChange={(e) => { setEditandoComb({ ...editandoComb, [c.tipo]: e.target.value }); limpiar(id); }}
                        className="!w-full pr-12 text-right tabular-nums" />
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-slate-600">$/L</span>
                    </div>
                    {puedeEditar && (
                      <>
                        {(sinGuardar || guardando === id || guardado === id) && (
                          <button type="button" onClick={() => fijarComb(c)} disabled={!sinGuardar || guardando === id} className={btnPrimario}>{textoGuardar(id)}</button>
                        )}
                      </>
                    )}
                  </div>
                  {sinGuardar && c.precio !== null && <p className="text-sm text-slate-600 tabular-nums">Antes: $ {fmt(c.precio)} por litro</p>}
                  <ErrorCampo id={id} texto={errores[id]} />
                </li>
              );
            })}
          </ul>
        </section>

      <SeccionArriendos puedeEditar={puedeEditar} avisar={avisar} preguntar={preguntar} />
    </div>
  );
}

/** Equipos que se arriendan para las obras: valor por día por defecto, alta de nuevos y desactivación. */
function SeccionArriendos({ puedeEditar, avisar, preguntar }: { puedeEditar: boolean; avisar: (m: string) => void; preguntar: ReturnType<typeof useDialogo>["preguntar"] }) {
  const [tipos, setTipos] = useTiposArriendo();
  const puedeEliminar = usePermiso("eliminar_arriendos"); // sin el permiso el Operador solo desactiva
  const [editando, setEditando] = useState<Record<number, { nombre: string; precio: string }>>({});
  const [nuevo, setNuevo] = useState({ nombre: "", precio: "" });
  const [guardando, setGuardando] = useState<number | "nuevo" | null>(null);

  const enviar = async (url: string, metodo: string, cuerpo: object) => {
    const r = await fetch(url, { method: metodo, headers: JSON_HDR, body: JSON.stringify(cuerpo) }).catch(() => null);
    const d = await r?.json().catch(() => ({}));
    if (!r?.ok) { avisar(d?.message || "No se pudo guardar el arriendo."); return null; }
    return d as TipoArriendo;
  };
  const reemplazar = (t: TipoArriendo) => setTipos(tipos.map((x) => (x.id === t.id ? t : x)));

  const guardar = async (t: TipoArriendo, activo = t.activo) => {
    const e = editando[t.id] ?? { nombre: t.nombre, precio: String(t.precio_dia) };
    const precio = Number(e.precio);
    if (e.nombre.trim().length < 2 || e.precio.trim() === "" || !Number.isFinite(precio) || precio < 0) return avisar("Escriba el nombre y un valor por día de 0 o más.");
    setGuardando(t.id);
    const r = await enviar(`/api/arriendos/${t.id}`, "PUT", { nombre: e.nombre, precio_dia: precio, activo });
    setGuardando(null);
    if (!r) return;
    reemplazar(r);
    setEditando((prev) => { const resto = { ...prev }; delete resto[t.id]; return resto; });
  };

  const eliminar = async (t: TipoArriendo) => {
    if (!(await preguntar({ titulo: `¿Eliminar «${t.nombre}»?`, mensaje: "Dejará de aparecer en Tarifas y en el cotizador. No se puede deshacer.", peligro: true }))) return;
    setGuardando(t.id);
    const r = await fetch(`/api/arriendos/${t.id}`, { method: "DELETE" }).catch(() => null);
    setGuardando(null);
    if (!r?.ok) return avisar((await r?.json().catch(() => null))?.message || "No se pudo eliminar el arriendo.");
    setTipos(tipos.filter((x) => x.id !== t.id));
  };

  const crear = async () => {
    const precio = Number(nuevo.precio);
    if (nuevo.nombre.trim().length < 2 || nuevo.precio.trim() === "" || !Number.isFinite(precio) || precio < 0) return avisar("Escriba el nombre y un valor por día de 0 o más.");
    setGuardando("nuevo");
    const r = await enviar("/api/arriendos/", "POST", { nombre: nuevo.nombre, precio_dia: precio });
    setGuardando(null);
    if (!r) return;
    setTipos([...tipos, r].sort((a, b) => a.nombre.localeCompare(b.nombre, "es")));
    setNuevo({ nombre: "", precio: "" });
  };

  return (
    <section aria-labelledby="arr-titulo" className="superficie space-y-4">
      <div className="border-b border-borde pb-2">
        <h2 id="arr-titulo" className="text-xl text-slate-900">Arriendos de equipos</h2>
        <p className="text-sm text-slate-600">
          Valor por día con que cada equipo entra a las cotizaciones nuevas. En cada cotización se puede usar otro valor; las ya guardadas no cambian.
          Un arriendo desactivado deja de ofrecerse, pero las cotizaciones que lo usan lo conservan. Solo se puede eliminar un arriendo que ninguna cotización usa.
        </p>
      </div>
      <ul className={lista}>
        {tipos.map((t) => {
          const e = editando[t.id];
          const sinGuardar = !!e && (e.nombre.trim() !== t.nombre || Number(e.precio) !== Number(t.precio_dia));
          const valor = e ?? { nombre: t.nombre, precio: String(t.precio_dia) };
          const cambiar = (campo: "nombre" | "precio", v: string) => setEditando({ ...editando, [t.id]: { ...valor, [campo]: v } });
          return (
            <li key={t.id} className={`${fila} ${t.activo ? "" : "bg-slate-50"}`}>
              <div className="flex min-w-0 items-center gap-2">
                <label htmlFor={`arr-n-${t.id}`} className="sr-only">Nombre</label>
                <input id={`arr-n-${t.id}`} readOnly={!puedeEditar} maxLength={80} value={valor.nombre} onChange={(ev) => cambiar("nombre", ev.target.value)}
                  className="min-w-0 flex-1 font-semibold" />
                {!t.activo && <Insignia tono="ambar">Inactivo</Insignia>}
              </div>
              <div className={acciones}>
                <div className="relative">
                  <label htmlFor={`arr-p-${t.id}`} className="sr-only">Valor por día de {t.nombre}</label>
                  <input id={`arr-p-${t.id}`} readOnly={!puedeEditar} type="number" inputMode="numeric" min="0" step="1000" value={valor.precio}
                    onFocus={(ev) => ev.target.select()} onWheel={(ev) => (ev.target as HTMLInputElement).blur()}
                    onChange={(ev) => cambiar("precio", ev.target.value)} className="!w-40 pr-14 text-right tabular-nums" />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-slate-600">$/día</span>
                </div>
                {puedeEditar && (
                  <>
                    <button type="button" onClick={() => guardar(t, !t.activo)} disabled={guardando === t.id} className={btn}>{t.activo ? "Desactivar" : "Activar"}</button>
                    {puedeEliminar && <button type="button" onClick={() => eliminar(t)} disabled={guardando === t.id} className="btn btn-peligro">Eliminar</button>}
                    {sinGuardar && <button type="button" onClick={() => guardar(t)} disabled={guardando === t.id} className={btnPrimario}>{guardando === t.id ? "Guardando…" : "Guardar"}</button>}
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {puedeEditar && (
        <div className="flex flex-wrap items-end gap-3 border-t border-borde pt-4">
          <div className="min-w-56 flex-1">
            <label htmlFor="arr-nuevo" className="mb-1 block text-sm font-semibold text-slate-800">Nuevo arriendo</label>
            <input id="arr-nuevo" maxLength={80} placeholder="Ej.: Carretilla de cemento" value={nuevo.nombre} onChange={(ev) => setNuevo({ ...nuevo, nombre: ev.target.value })} />
          </div>
          <div>
            <label htmlFor="arr-nuevo-p" className="mb-1 block text-sm font-semibold text-slate-800">Valor por día ($)</label>
            <input id="arr-nuevo-p" type="number" inputMode="numeric" min="0" step="1000" value={nuevo.precio}
              onWheel={(ev) => (ev.target as HTMLInputElement).blur()} onChange={(ev) => setNuevo({ ...nuevo, precio: ev.target.value })} className="!w-40 tabular-nums" />
          </div>
          <button type="button" onClick={crear} disabled={guardando === "nuevo"} className={btnPrimario}>{guardando === "nuevo" ? "Agregando…" : "Agregar"}</button>
        </div>
      )}
    </section>
  );
}
