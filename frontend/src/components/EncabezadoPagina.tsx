import Icono, { type NombreIcono } from "@/components/Icono";

/** Encabezado común de las pantallas del panel: título con línea fina, descripción, resumen en texto y acciones a la derecha. */
export default function EncabezadoPagina({ icono, titulo, descripcion, acciones, resumen }: {
  icono: NombreIcono; titulo: string; descripcion: React.ReactNode; acciones?: React.ReactNode; resumen?: { texto: string; valor: string | number }[];
}) {
  return (
    <header className="border-b-2 border-blue-900 pb-4">
      {/* En escritorio las acciones quedan siempre a la derecha del título, aunque la descripción sea larga */}
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:gap-6">
        <div className="min-w-0 md:flex-1">
          <h1 className="flex items-center gap-2.5 text-2xl leading-tight text-slate-900">
            <Icono nombre={icono} className="h-6 w-6 shrink-0 text-blue-600" />{titulo}
          </h1>
          <p className="mt-1 max-w-3xl text-slate-600">{descripcion}</p>
        </div>
        {acciones && <div className="flex shrink-0 flex-wrap items-center gap-2 md:justify-end">{acciones}</div>}
      </div>
      {resumen && resumen.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-600">
          {resumen.map((r) => (
            <li key={r.texto}>{r.texto}: <strong className="font-semibold text-slate-900 tabular-nums">{r.valor}</strong></li>
          ))}
        </ul>
      )}
    </header>
  );
}
