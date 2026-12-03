import type { ReactNode } from "react";

export type Columna<T> = {
  clave: string;
  titulo: string;
  render?: (fila: T) => ReactNode;
  alinear?: "izq" | "der" | "centro";
  /** Columna que hace de título de cada tarjeta en pantallas angostas. */
  principal?: boolean;
};

const ALINEAR = { izq: "text-left", der: "text-right", centro: "text-center" } as const;

/** Tabla real desde md; en pantallas angostas cada fila es un bloque etiqueta/valor, sin scroll horizontal. */
export default function TablaResponsiva<T extends object>({ columnas, filas, claveFila, vacio, accion, leyenda }: {
  columnas: Columna<T>[]; filas: T[]; claveFila: (fila: T) => string | number; vacio: ReactNode; accion?: (fila: T) => ReactNode;
  /** Nombre de la tabla para lectores de pantalla (<caption> oculto). */
  leyenda?: string;
}) {
  if (filas.length === 0) return <>{vacio}</>;
  const valor = (c: Columna<T>, f: T): ReactNode => (c.render ? c.render(f) : String((f as Record<string, unknown>)[c.clave] ?? "—"));
  const principal = columnas.find((c) => c.principal) ?? columnas[0];
  const resto = columnas.filter((c) => c !== principal);

  return (
    <>
      <table className="hidden md:table w-full text-sm tabular-nums">
        {leyenda && <caption className="sr-only">{leyenda}</caption>}
        <thead>
          <tr className="border-b border-borde bg-tabla-cabecera text-slate-600">
            {columnas.map((c) => <th key={c.clave} scope="col" className={`py-2 px-3 font-semibold ${ALINEAR[c.alinear ?? "izq"]}`}>{c.titulo}</th>)}
            {accion && <th scope="col" className="py-2 px-3"><span className="sr-only">Acciones</span></th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-tabla-linea">
          {filas.map((f) => (
            <tr key={claveFila(f)}>
              {columnas.map((c) => c === principal
                ? <th key={c.clave} scope="row" className={`py-2.5 px-3 font-semibold text-slate-900 ${ALINEAR[c.alinear ?? "izq"]}`}>{valor(c, f)}</th>
                : <td key={c.clave} className={`py-2.5 px-3 ${ALINEAR[c.alinear ?? "izq"]}`}>{valor(c, f)}</td>)}
              {accion && <td className="py-2.5 px-3 text-right">{accion(f)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="md:hidden divide-y divide-tabla-linea border-y border-tabla-linea tabular-nums">
        {filas.map((f) => (
          <li key={claveFila(f)} className="flex flex-wrap items-start gap-3 py-3">
            <div className="min-w-0 flex-1 basis-48">
              <p className="font-semibold text-slate-900 break-words">{valor(principal, f)}</p>
              <dl className="mt-1 space-y-0.5 text-sm">
                {resto.map((c) => (
                  <div key={c.clave} className="flex justify-between gap-3">
                    <dt className="text-slate-600">{c.titulo}</dt>
                    <dd className="text-right text-slate-900 min-w-0 break-words">{valor(c, f)}</dd>
                  </div>
                ))}
              </dl>
            </div>
            {accion && <div className="max-w-full">{accion(f)}</div>}{/* si las acciones no caben al lado, bajan a su propia línea */}
          </li>
        ))}
      </ul>
    </>
  );
}
