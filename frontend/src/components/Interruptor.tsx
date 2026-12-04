/**
 * Interruptor deslizante: checkbox real (role="switch", oculto a la vista) + pista y perilla visibles.
 * Va dentro de un <label className="group ..."> que pone el texto: un clic en cualquier parte del label lo cambia.
 * El foco del teclado se marca con un anillo ámbar en la pista.
 */
export default function Interruptor({ id, activo, onChange, etiquetadoPor, descritoPor }: {
  id: string; activo: boolean; onChange: (v: boolean) => void; etiquetadoPor?: string; descritoPor?: string;
}) {
  return (
    <>
      <input id={id} type="checkbox" role="switch" aria-labelledby={etiquetadoPor} aria-describedby={descritoPor} checked={activo}
        onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span aria-hidden className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-ambar peer-focus-visible:ring-offset-2 ${activo ? "bg-blue-600" : "bg-slate-500 group-hover:bg-slate-600"}`}>
        <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform duration-200 ${activo ? "translate-x-[1.375rem]" : "translate-x-0.5"}`} />
      </span>
    </>
  );
}
