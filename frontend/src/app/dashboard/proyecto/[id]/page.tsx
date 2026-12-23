"use client";

/** Ficha interna de un proyecto: datos del cliente, cambios de valor, materiales, pagos, bitácora, ganancias e historial. */

import { Suspense, use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Icono from "@/components/ui/Icono";
import { useDialogo } from "@/components/ui/ConfirmDialog";
import { usePermiso } from "@/lib/rol";
import { erroresDatosCliente } from "@/lib/validar";
import { useErrores } from "@/components/ui/ErrorCampo";
import { errorAjuste, tarifasPersonalizadas, valoresDesde } from "@/lib/tarifas";
import ContratoNotarial from "@/components/proyecto/ContratoNotarial";
import { bajarContrato, unirContrato } from "@/lib/contrato";
import BitacoraAvance, { type RegistroBitacora } from "@/components/proyecto/BitacoraAvance";
import { etiquetaEstado } from "@/lib/estados";
import { fotoPrivadaADataUrl } from "@/lib/imagenes";
import PagoModal from "@/components/proyecto/PagoModal";
import type { HitoPago } from "@/lib/pagos";
import EncabezadoPagina from "@/components/ui/EncabezadoPagina";
import Insignia from "@/components/ui/Insignia";
import { diasParaVencer, textoVence, POCOS_DIAS } from "@/lib/vigencia";
import { FilasCargando, ReglaNivel } from "@/components/ui/Cargando";
import { BTN_PRIMARIO, BTN_SECUNDARIO } from "@/components/ui/ControlesLista";
import { ajustesDe, clp, JSON_HDR, type Cambio, type Detalle, type FormProyecto, type Ganancias, type Item, type Previa } from "./_componentes/comun";
import { IndiceSecciones, Seccion } from "./_componentes/Secciones";
import DatosCliente, { type CampoCliente } from "./_componentes/DatosCliente";
import CostosValor from "./_componentes/CostosValor";
import { arriendosParaEnviar, lineasDesde, useTiposArriendo, type LineaArriendo } from "@/components/proyecto/Arriendos";
import { cargarUf } from "@/lib/uf";
import MaterialesProyecto from "./_componentes/MaterialesProyecto";
import CronogramaPagos from "./_componentes/CronogramaPagos";

const TONO_ESTADO = { BORRADOR: "ambar", ACEPTADA: "verde", FINALIZADA: "azul" } as const;

export default function ProyectoInternoPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<FilasCargando filas={6} columnas={3} />}>
      <ProyectoInterno params={params} />
    </Suspense>
  );
}

function ProyectoInterno({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const { preguntar, dialogo } = useDialogo();
  const puedeEliminar = usePermiso("eliminar_proyectos");
  const puedeEliminarConPagos = usePermiso("eliminar_proyectos_con_pagos");
  const err = useErrores();
  const { marcar, fallar } = err;

  // ---- Datos del proyecto y avisos
  const [cot, setCot] = useState<Detalle | null>(null);
  const [gan, setGan] = useState<Ganancias | null>(null);
  const [cambios, setCambios] = useState<Cambio[]>([]);
  const [revest, setRevest] = useState<Item[]>([]);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [recargando, setRecargando] = useState(false);

  // ---- Lo que se está editando
  const [form, setForm] = useState<Partial<FormProyecto>>({});
  const [motivo, setMotivo] = useState("");
  const [previa, setPrevia] = useState<Previa | null>(null);
  const [avance, setAvance] = useState(0);
  const [bitacora, setBitacora] = useState<RegistroBitacora[]>([]);
  // Tarifas vigentes y las que esta cotización cambió solo para sí misma (texto de los campos; vacío = la vigente).
  const [vigentes, setVigentes] = useState<Record<string, number>>({});
  const [ajustes, setAjustes] = useState<Record<string, string>>({});
  const [tiposArriendo, setTiposArriendo] = useTiposArriendo();
  const [arriendos, setArriendos] = useState<LineaArriendo[]>([]);
  useEffect(() => {
    fetch("/api/tarifas/")
      .then((r) => (r.ok ? r.json() : []))
      .then((ts: { clave: string; valor: number }[]) => setVigentes(Object.fromEntries(ts.map((x) => [x.clave, Number(x.valor)]))))
      .catch(() => {});
  }, []);

  /** Trae el proyecto, sus ganancias y el historial, y deja el formulario con los valores guardados. */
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
      setArriendos(lineasDesde(c.arriendos));
      const o = c.obras_ejecucion?.[0];
      setAvance(o ? Number(o.porcentaje_avance_real) : 0);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar el proyecto.");
    } finally {
      setRecargando(false);
    }
  }, [id]);

  const recargar = () => { setRecargando(true); return cargar(); };

  useEffect(() => {
    cargar(); // primera carga: sin regla de nivel (se muestra el esqueleto)
    fetch("/api/catalogo-tipos/?categoria=REVESTIMIENTO&activo=true").then(async (r) => { if (r.ok) setRevest(await r.json()); });
  }, [cargar]);

  /** Cuerpo del PATCH: solo los datos del cliente, o además todo lo que afecta el valor. */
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
      // Solo cotizaciones por tarifas: las que se apartan de la vigente.
      ...(cot?.modo_tarifas ? {
        tarifas_personalizadas: tarifasPersonalizadas(ajustes, vigentes, ajustesDe(cot, Number(form.m2_vigas_vista) || 0)),
        arriendos: arriendosParaEnviar(arriendos),
      } : {}),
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
  }, [form, cot, ajustes, vigentes, arriendos]);

  const avisar = (texto: string, esError = false) => {
    setMsg(esError ? "" : texto);
    setError(esError ? texto : "");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // ---- Guardar datos del cliente
  const erroresCliente = () => erroresDatosCliente({
    nombre: form.cliente_nombre ?? "", telefono: form.cliente_telefono ?? "", rut: form.cliente_rut ?? "", direccion: form.direccion_terreno ?? "",
  });
  /** Valida un solo dato del cliente al salir del campo (RUN y teléfono solo si se escribieron). */
  const validarCliente = (clave: CampoCliente, id: string) => marcar(id, erroresCliente()[clave] ?? "");
  const guardarDatos = async () => {
    const ed = erroresCliente();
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

  // ---- Guardar el cambio de valor (pide motivo y confirmación si el total cambia)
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

  // ---- Acciones del encabezado: pagos, resúmenes, eliminar y PDF
  const [pagando, setPagando] = useState<HitoPago | null>(null);
  const [resumen, setResumen] = useState<{ texto: string; origen: string; motivo?: string; para: string } | null>(null);
  const [resumiendo, setResumiendo] = useState(false);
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

  // La ficha de la empresa es el documento detallado: todos los materiales, la mano de obra, el traslado y la bitácora con fotos.
  const descargarPdf = async () => {
    if (!cot) return; // cotizado: sin control interno (las ganancias existen desde que es obra)
    const [rd, { pdf }, { default: FichaEmpresaPdf }, uf] = await Promise.all([
      fetch(`/api/cotizaciones/${id}/desglose`),
      import("@react-pdf/renderer"),
      import("@/app/cotizacion/[uuid]/FichaEmpresaPdf"),
      cargarUf(),
    ]);
    if (!rd.ok) return avisar("No se pudo preparar la ficha de la empresa.", true);
    const desglose = await rd.json();
    const registros = await Promise.all(
      bitacora.map(async (b) => ({ ...b, fotos: (await Promise.all(b.fotos.slice(0, 3).map(fotoPrivadaADataUrl))).filter((f): f is string => !!f) }))
    );
    const ficha = await pdf(<FichaEmpresaPdf c={cot} desglose={desglose} interno={gan} bitacora={registros} uf={uf} />).toBlob();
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
        <button type="button" onClick={() => { setError(""); recargar(); }} className={`${BTN_PRIMARIO} mt-4`}>Reintentar</button>
      </div>
    );
  }
  if (!cot) return <div className="mx-auto max-w-6xl py-6"><FilasCargando filas={6} columnas={3} /></div>;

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
            <button type="button" onClick={descargarPdf} className={BTN_PRIMARIO}>Ficha de la empresa (PDF)</button>
            {cot.token_publico && <Link href={`/cotizacion/${cot.token_publico}`} className={BTN_SECUNDARIO}>Ficha del cliente</Link>}
            <button type="button" onClick={() => resumir("interno")} disabled={resumiendo} className={BTN_SECUNDARIO}>{resumiendo ? "Resumiendo…" : "Resumir proyecto"}</button>
            <button type="button" onClick={() => resumir("cliente")} disabled={resumiendo} className={BTN_SECUNDARIO}>Mensaje para el cliente</button>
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
              <button type="button" onClick={() => navigator.clipboard.writeText(resumen.texto).then(() => avisar("Texto copiado."))} className={BTN_SECUNDARIO}>Copiar texto</button>
            </section>
          )}
          {msg && <p role="status" className="border-l-4 border-green-600 bg-green-50 px-4 py-3 font-semibold text-green-900">{msg}</p>}
          {error && (
            <p role="alert" className="flex flex-wrap items-center gap-3 border-l-4 border-red-600 bg-red-50 px-4 py-3 font-semibold text-red-800">
              {error}
              <button type="button" onClick={() => { setError(""); recargar(); }} className={BTN_SECUNDARIO}>Reintentar</button>
            </p>
          )}

          <Seccion id="datos" titulo="Datos del cliente" nota="La modificación de estos datos no altera el valor de la obra.">
            <DatosCliente form={form} setForm={setForm} err={err} validar={validarCliente} onGuardar={guardarDatos} />
          </Seccion>

          <Seccion id="costos" titulo="Costos y valor" nota="Cambie lo que haya variado. Abajo verá cuánto quedaría el valor de la casa antes de guardar.">
            <CostosValor cot={cot} form={form} setForm={setForm} revest={revest} vigentes={vigentes}
              ajustes={ajustes} setAjustes={setAjustes}
              arriendos={{ tipos: tiposArriendo, setTipos: setTiposArriendo, lineas: arriendos, onCambiar: setArriendos }} previa={previa} motivo={motivo} setMotivo={setMotivo}
              err={err} onGuardar={guardarValor} />
          </Seccion>

          <Seccion id="desglose" titulo="Desglose de materiales">
            <MaterialesProyecto cot={cot} />
          </Seccion>

          <Seccion id="pagos" titulo="Hitos de pago" nota="Pagos del contrato, en el orden en que se cobran.">
            <CronogramaPagos hitos={cot.hitos_pago} onPagar={setPagando} />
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
