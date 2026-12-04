import Link from "next/link";

// Páginas de detalle cuyo «padre» en el menú es otra sección.
const PADRE: Record<string, string> = { proyecto: "proyectos" };
const EXTRA: Record<string, string> = { proyecto: "Proyecto", cotizador: "Cotizador" };

/** Ruta de migas del panel («Proyectos / Proyecto»). `titulos` mapea el primer segmento tras /dashboard al nombre del menú. Oculta en /dashboard. */
export default function Migas({ pathname, titulos }: { pathname: string; titulos: Record<string, string> }) {
  const segs = pathname.split("/").filter(Boolean).slice(1);
  if (segs.length === 0) return null;
  const nombre = (s: string) => titulos[s] ?? EXTRA[s] ?? s.charAt(0).toUpperCase() + s.slice(1);
  const [primero] = segs;
  const padre = PADRE[primero];
  const items: { href?: string; label: string }[] = padre
    ? [{ href: `/dashboard/${padre}`, label: nombre(padre) }, { label: nombre(primero) }]
    : segs.length > 1
      ? [{ href: `/dashboard/${primero}`, label: nombre(primero) }, { label: "Detalle" }]
      : [{ label: nombre(primero) }];

  if (items.length < 2) return null; // en una sección del menú la miga repetiría el título de la página

  return (
    <nav aria-label="Ruta" className="mb-3 text-sm text-slate-600">
      <ol className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {items.map((it, i) => (
          <li key={it.label} className="flex items-center gap-2">
            {i > 0 && <span aria-hidden className="text-slate-400">/</span>}
            {it.href ? <Link href={it.href} className="inline-flex min-h-6 items-center rounded-sm underline-offset-2 hover:text-blue-900 hover:underline">{it.label}</Link> : <span aria-current="page" className="font-semibold text-slate-900">{it.label}</span>}
          </li>
        ))}
      </ol>
    </nav>
  );
}
