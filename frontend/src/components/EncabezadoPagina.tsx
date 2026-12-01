import Icono, { type NombreIcono } from "@/components/Icono";

/** Encabezado común de las pantallas del panel: título expandido con línea fina, descripción, resumen en texto y acciones a la derecha. */
export default function EncabezadoPagina({ icono, titulo, descripcion, acciones, resumen }: {
  icono: NombreIcono; titulo: string; descripcion: React.ReactNode; acciones?: React.ReactNode; resumen?: { texto: string; valor: string | number }[];
}) {
  return (
    <header className="border-b border-slate-300 pb-4">
      <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
        <div className="mr-auto min-w-0">
          <h1 className="flex items-center gap-2.5 text-2xl leading-tight text-slate-900">
            <Icono nombre={icono} className="h-6 w-6 shrink-0 text-blue-600" />{titulo}
          </h1>
          <p className="mt-1 max-w-3xl text-slate-600">{descripcion}</p>
        </div>
        {acciones && <div className="flex flex-wrap items-center gap-2">{acciones}</div>}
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
