"use client";

/** Sección «Costos y valor»: se cambia lo que haya variado y se ve el valor nuevo antes de guardar. */
import type { ChangeEvent, ComponentProps, Dispatch, SetStateAction } from "react";
import ErrorCampo, { type useErrores } from "@/components/ui/ErrorCampo";
import TarifasCotizacion from "@/components/proyecto/TarifasCotizacion";
import Arriendos from "@/components/proyecto/Arriendos";
import { BTN_PRIMARIO } from "@/components/ui/ControlesLista";
import { ajustesDe, ayuda, campo, clp, type Detalle, type FormProyecto, type Item, type Previa } from "./comun";

interface Props {
  cot: Detalle;
  form: Partial<FormProyecto>;
  setForm: Dispatch<SetStateAction<Partial<FormProyecto>>>;
  revest: Item[];
  /** Tarifas vigentes y las que esta cotización cambió solo para sí misma (texto de los campos; vacío = la vigente). */
  vigentes: Record<string, number>;
  ajustes: Record<string, string>;
  setAjustes: Dispatch<SetStateAction<Record<string, string>>>;
  arriendos: ComponentProps<typeof Arriendos>;
  previa: Previa | null;
  motivo: string;
  setMotivo: (m: string) => void;
  err: ReturnType<typeof useErrores>;
  onGuardar: () => void;
}

export default function CostosValor({ cot, form, setForm, revest, vigentes, ajustes, setAjustes, arriendos, previa, motivo, setMotivo, err, onGuardar }: Props) {
  const { errores, limpiar, props: ep } = err;
  const set = (k: keyof FormProyecto) => (e: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });
  const esCasa = cot.tipo_proyecto !== "SOLO_RADIER";
  const dif = previa ? Number(previa.diferencia) : 0;

  return (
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

      {cot.modo_tarifas && (
        <details className="border-t border-slate-300 pt-3" open={(cot.arriendos ?? []).length > 0}>
          <summary className="cursor-pointer font-semibold text-slate-700">Arriendos de equipos</summary>
          <div className="pt-4"><Arriendos {...arriendos} /></div>
        </details>
      )}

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

      {/* Valor actual frente al nuevo y por qué cambia */}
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

      <button type="button" onClick={onGuardar} className={BTN_PRIMARIO}>Guardar cambios</button>
    </div>
  );
}
