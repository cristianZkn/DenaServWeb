"use client";

/** Sección «Hitos de pago»: línea de tiempo con cada pago del contrato y el botón para registrarlo. */
import Icono from "@/components/ui/Icono";
import Insignia from "@/components/ui/Insignia";
import { BTN_PRIMARIO, BTN_SECUNDARIO } from "@/components/ui/ControlesLista";
import { ETIQUETA_ESTADO, NOMBRE_HITO, textoBotonPago, type HitoPago } from "@/lib/pagos";
import { clp } from "./comun";

const TONO_HITO = { PENDIENTE: "gris", ABONADO: "ambar", PAGADO: "verde" } as const;
/** Fecha corta; las fechas sin hora se leen como día local para que no se corran un día. */
const fechaCl = (f: string) => new Date(f.length === 10 ? `${f}T00:00:00` : f).toLocaleDateString("es-CL");

export default function CronogramaPagos({ hitos, onPagar }: { hitos: HitoPago[]; onPagar: (h: HitoPago) => void }) {
  return (
    <ol className="relative">
      {hitos.map((h, i) => {
        const pagado = h.estado === "PAGADO";
        const ultimo = i === hitos.length - 1;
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
              <button type="button" onClick={() => onPagar(h)} className={pagado ? BTN_SECUNDARIO : BTN_PRIMARIO}>{textoBotonPago(h)}</button>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
