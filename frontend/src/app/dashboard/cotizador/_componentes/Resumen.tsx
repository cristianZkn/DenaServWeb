"use client";

/** Valor de la obra: tarjeta con el total y el desglose (columna fija en escritorio) y barra inferior con hoja en el móvil. */
import { useEffect, useRef, useState } from "react";
import { ReglaNivel } from "@/components/ui/Cargando";
import { BTN_PRIMARIO, BTN_SECUNDARIO } from "@/components/ui/ControlesLista";
import Icono from "@/components/ui/Icono";
import { useCierreConEsc } from "@/hooks/useCierreConEsc";
import { enUf, useUf, valorUf } from "@/lib/uf";
import { clp, FASES, type Presupuesto } from "./comun";

interface Props { presupuesto: Presupuesto | null; calculando: boolean; errorCalculo: string; pendientes: string[] }

/** Línea del presupuesto con guía punteada entre el concepto y el monto, como en un presupuesto impreso. */
function Linea({ concepto, monto }: { concepto: string; monto: number }) {
  return (
    <li className="flex items-baseline gap-2 text-slate-700">
      <span>{concepto}</span>
      <span className="flex-1 border-b-2 border-dotted border-slate-300 translate-y-[-3px]" aria-hidden />
      <span className="tabular-nums">{clp(monto)}</span>
    </li>
  );
}

/** Tarjeta con el total, el desglose y el detalle de la lista. */
export function Resumen({ presupuesto, calculando, errorCalculo, pendientes }: Props) {
  const totalLineas = presupuesto ? presupuesto.materialesLinea.length + presupuesto.manoObraDetalle.length : 0;
  const uf = useUf();
  return (
    <div className="overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-sm">
      <div className="bg-blue-900 px-4 py-5 text-white sm:px-6">
        <p className="text-sm text-blue-200">Valor de la obra, IVA incluido</p>
        <p className={`mt-1 text-3xl font-extrabold tabular-nums transition-opacity sm:text-4xl ${calculando ? "opacity-60" : ""}`}>
          {presupuesto ? clp(presupuesto.total) : "—"}
        </p>
        {presupuesto && presupuesto.total > 0 && uf && (
          <p className="mt-0.5 text-sm text-blue-100 tabular-nums">
            <span className="font-semibold text-white">{enUf(presupuesto.total, uf)}</span> · {valorUf(uf)}
          </p>
        )}
        <p role="status" className="mt-1 h-5 text-sm text-blue-200">{calculando ? "Calculando…" : ""}</p>
        {pendientes.length > 0 && (
          <p className="mt-2 rounded-lg bg-white/10 p-2.5 text-sm text-blue-50">
            Aún falta indicar: <strong>{pendientes.join(" y ")}</strong>. Mientras tanto el valor es parcial.
          </p>
        )}
      </div>

      <div className={`space-y-5 px-4 py-5 transition-opacity sm:px-6 ${calculando ? "opacity-60" : ""}`}>
        {errorCalculo && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{errorCalculo}</p>}

        {presupuesto && (
          <>
            <ul className="space-y-2.5 text-base">
              <Linea concepto="Materiales" monto={presupuesto.materiales} />
              <Linea concepto="Mano de obra" monto={presupuesto.manoObra} />
              <Linea concepto="Traslado" monto={presupuesto.flete} />
              {presupuesto.arriendos > 0 && <Linea concepto="Arriendos" monto={presupuesto.arriendos} />}
              {presupuesto.vigas > 0 && <Linea concepto="Vigas a la vista" monto={presupuesto.vigas} />}
              <Linea concepto="Margen de la empresa" monto={presupuesto.ganancia} />
              <li className="border-t border-slate-200 pt-2.5">
                <ul className="space-y-2.5">
                  <Linea concepto="Valor neto" monto={presupuesto.neto} />
                  <Linea concepto={`IVA (${presupuesto.ivaPct.toLocaleString("es-CL")} %)`} monto={presupuesto.iva} />
                </ul>
              </li>
            </ul>

            <section aria-labelledby="detalle-titulo" className="border-t border-slate-200 pt-4">
              <h3 id="detalle-titulo" className="text-base font-bold text-slate-900">Detalle de la lista</h3>
              {totalLineas === 0 ? (
                <p className="py-3 text-sm text-slate-600">Indique los trabajadores y agregue materiales para conformar el valor de la obra.</p>
              ) : (
                <ul className="mt-2 max-h-72 divide-y divide-slate-100 overflow-y-auto pr-1 text-sm">
                  {presupuesto.manoObraDetalle.map((m, i) => (
                    <li key={`mo-${i}`} className="flex items-start justify-between gap-3 py-2">
                      <div>
                        <div className="font-semibold text-slate-800">{m.concepto}</div>
                        <div className="text-slate-600">{m.m2.toLocaleString("es-CL")} m² × {clp(m.tarifa)} × {m.trabajadores} trab.</div>
                      </div>
                      <span className="whitespace-nowrap font-bold tabular-nums">{clp(m.subtotal)}</span>
                    </li>
                  ))}
                  {presupuesto.materialesLinea.map((a) => (
                    <li key={`mat-${a.id}`} className="flex items-start justify-between gap-3 py-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-800">{a.nombre}</div>
                        <div className="text-slate-600">{a.cantidad.toLocaleString("es-CL")} {a.unidad.toLowerCase()}</div>
                      </div>
                      <span className="whitespace-nowrap font-bold tabular-nums">{clp(a.subtotal)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {presupuesto.hitos.length > 0 && (
              <div className="border-t border-slate-200 pt-4">
                <h3 className="mb-2 text-base font-bold text-slate-900">Forma de pago</h3>
                <div className="mb-3 flex h-2.5 overflow-hidden rounded-full" aria-hidden>
                  {presupuesto.hitos.map((h, i) => (
                    <div key={h.fase} style={{ width: `${h.porcentaje}%` }} className={i === 0 ? "bg-blue-900" : i === 1 ? "bg-blue-600" : "bg-blue-300"} />
                  ))}
                </div>
                <ul className="space-y-2 text-sm">
                  {presupuesto.hitos.map((h) => <Linea key={h.fase} concepto={`${FASES[h.fase] || h.fase} ${h.porcentaje}%`} monto={h.monto} />)}
                </ul>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** Pantallas pequeñas: barra inferior (sobre la navegación) con el total siempre visible, y el desglose en una hoja que Esc cierra. */
export function BarraMovil({ guardando, ...props }: Props & { guardando: boolean }) {
  const { presupuesto, calculando } = props;
  const [abierto, setAbierto] = useState(false);
  const cerrar = () => setAbierto(false);
  useCierreConEsc(cerrar);
  const botonCerrarRef = useRef<HTMLButtonElement>(null);
  const botonAbrirRef = useRef<HTMLButtonElement>(null);
  // El foco pasa a la hoja al abrirla y vuelve al botón al cerrarla.
  useEffect(() => {
    if (abierto) botonCerrarRef.current?.focus();
    else if (document.activeElement === document.body) botonAbrirRef.current?.focus();
  }, [abierto]);

  return (
    <>
      <div className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom)+1px)] z-30 flex items-center gap-3 border-t border-slate-300 bg-papel px-4 py-2 lg:hidden">
        {calculando && <ReglaNivel etiqueta="Recalculando el valor de la obra" />}
        <button ref={botonAbrirRef} type="button" onClick={() => setAbierto(true)} aria-haspopup="dialog" aria-expanded={abierto}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left">
          <span className="min-w-0">
            <span className="block text-xs text-slate-600">Valor de la obra · ver desglose</span>
            <span className={`block truncate text-lg font-bold tabular-nums text-slate-900 transition-opacity ${calculando ? "opacity-50" : ""}`}>{presupuesto ? clp(presupuesto.total) : "—"}</span>
          </span>
          <Icono nombre="chevron-izq" className="h-4 w-4 shrink-0 rotate-90 text-slate-600" />
        </button>
        <button type="submit" disabled={guardando || !presupuesto} className={`${BTN_PRIMARIO} shrink-0`}>
          {guardando ? "Guardando…" : "Guardar"}
        </button>
      </div>

      {abierto && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={cerrar} aria-hidden />
          <div role="dialog" aria-modal="true" aria-labelledby="desglose-titulo"
            className="absolute inset-x-0 bottom-0 max-h-[85dvh] overflow-y-auto rounded-t-[10px] bg-papel px-4 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
            <div className="flex items-center justify-between gap-3 border-b border-slate-300 pb-2">
              <h2 id="desglose-titulo" className="text-lg text-slate-900">Desglose del valor</h2>
              <button ref={botonCerrarRef} type="button" onClick={cerrar} className={BTN_SECUNDARIO}>
                <Icono nombre="cerrar" className="h-4 w-4" />Cerrar
              </button>
            </div>
            <div className="mt-3"><Resumen {...props} /></div>
          </div>
        </div>
      )}
    </>
  );
}
