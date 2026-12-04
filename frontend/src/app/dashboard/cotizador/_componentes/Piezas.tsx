"use client";

/** Piezas de presentación del formulario del cotizador: campo numérico y paso numerado. */
import ErrorCampo from "@/components/ui/ErrorCampo";
import Icono from "@/components/ui/Icono";
import { helpCls, inputCls, labelCls } from "./comun";

/** Campo numérico: conserva el texto tal como se escribe (así «10» no queda «010») y selecciona su contenido al entrar. */
export function NumberField({
  label, help, name, value, onChange, step, suffix, required, max, error, onBlur,
}: {
  label: string; help?: string; name: string; value: string; onChange: (name: string, v: string) => void;
  step?: string; suffix?: string; required?: boolean; max?: number; error?: string; onBlur?: () => void;
}) {
  return (
    <div>
      <label htmlFor={name} className={labelCls}>{label}</label>
      <div className="relative">
        <input
          id={name} name={name} type="number" inputMode="decimal" min="0" max={max} step={step} placeholder="0"
          value={value} required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${name}-error` : help ? `${name}-ayuda` : undefined}
          onFocus={(e) => e.target.select()}
          onBlur={onBlur}
          onWheel={(e) => (e.target as HTMLInputElement).blur()}
          onChange={(e) => onChange(name, e.target.value)}
          className={`${inputCls} ${suffix ? "pr-20" : ""}`}
        />
        {suffix && <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-slate-600 pointer-events-none">{suffix}</span>}
      </div>
      <ErrorCampo id={name} texto={error} />
      {help && <p id={`${name}-ayuda`} className={helpCls}>{help}</p>}
    </div>
  );
}

/** Paso del formulario: número (o marca de completo) en un riel con línea fina, y título con filete. */
export function Paso({ n, titulo, completo, opcional, ultimo, children }: {
  n: number; titulo: string; completo: boolean; opcional?: boolean; ultimo?: boolean; children: React.ReactNode;
}) {
  return (
    <li className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3 sm:gap-x-5">
      <div className="flex flex-col items-center" aria-hidden>
        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold tabular-nums ${
          completo ? "bg-blue-800 text-white" : "border border-slate-400 bg-papel text-slate-700"}`}>
          {completo ? <Icono nombre="check" className="h-4 w-4" /> : n}
        </span>
        {!ultimo && <span className="mt-1 w-px flex-1 bg-borde-fuerte" />}
      </div>
      <section aria-labelledby={`paso-${n}`} className={`min-w-0 ${ultimo ? "" : "pb-10"}`}>
        <h2 id={`paso-${n}`} className="flex flex-wrap items-baseline gap-x-3 border-b border-borde pb-2 text-lg text-slate-900">
          <span className="sr-only">Paso {n}: </span>{titulo}
          {opcional && <span className="text-sm font-normal text-slate-600">Opcional</span>}
          {completo && <span className="inline-flex items-center gap-1 text-sm font-normal text-blue-800"><Icono nombre="check" className="h-3.5 w-3.5" />Completo</span>}
        </h2>
        <div className="mt-4 space-y-5">{children}</div>
      </section>
    </li>
  );
}
