import Icono, { type NombreIcono } from "@/components/ui/Icono";

/**
 * Encabezado común de las pantallas del panel: tarjeta verde (como el menú lateral) con título, descripción,
 * resumen en cifras y acciones a la derecha. Los botones dentro toman colores claros vía .encabezado-verde (globals.css).
 */
export default function EncabezadoPagina({ icono, titulo, descripcion, acciones, resumen }: {
  icono: NombreIcono; titulo: string; descripcion: React.ReactNode; acciones?: React.ReactNode; resumen?: { texto: string; valor: string | number }[];
}) {
  return (
    <header className="encabezado-verde rounded-lg bg-gradient-to-br from-blue-800 to-blue-950 px-5 py-5 text-white shadow-sm md:px-6">
      {/* En escritorio las acciones quedan siempre a la derecha del título, aunque la descripción sea larga */}
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:gap-6">
        <div className="flex min-w-0 items-start gap-3 md:flex-1">
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-ambar sm:h-11 sm:w-11">
            <Icono nombre={icono} className="h-5 w-5 sm:h-6 sm:w-6" />
          </span>
          <div className="min-w-0">
            <h1 className="text-2xl leading-tight text-white">{titulo}</h1>
            <div className="mt-1 max-w-3xl text-blue-100">{descripcion}</div>
          </div>
        </div>
        {acciones && <div className="flex shrink-0 flex-wrap items-center gap-2 [&>*]:grow md:justify-end md:[&>*]:grow-0">{acciones}</div>}
      </div>
      {resumen && resumen.length > 0 && (
        <ul className="mt-4 grid grid-cols-2 gap-2 border-t border-white/15 pt-4 sm:flex sm:flex-wrap [&>li:last-child:nth-child(odd)]:col-span-2">
          {resumen.map((r) => (
            <li key={r.texto} className="rounded-md bg-white/10 px-3 py-2">
              <span className="block text-xs text-blue-100">{r.texto}</span>
              <strong className="block text-lg font-extrabold leading-6 text-white tabular-nums">{r.valor}</strong>
            </li>
          ))}
        </ul>
      )}
    </header>
  );
}
