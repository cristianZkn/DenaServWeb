import { FilasCargando, ReglaNivel } from "@/components/ui/Cargando";

export default function Cargando() {
  return (
    <div className="space-y-8">
      <div className="relative border-b border-slate-300 pb-4 pt-3">
        <ReglaNivel etiqueta="Cargando sección" />
        <span className="esqueleto block h-7 w-48" />
        <span className="esqueleto mt-2 block h-4 w-72 max-w-full" />
      </div>
      <FilasCargando filas={6} columnas={4} />
    </div>
  );
}
