/** Filtro global de periodo del panel. URL: `periodo=2026-T1` | `periodo=2026` | `periodo=custom&desde=YYYY-MM-DD&hasta=YYYY-MM-DD`. */
export type Periodo =
  | { tipo: "trimestre"; anio: number; trimestre: 1 | 2 | 3 | 4 }
  | { tipo: "anio"; anio: number }
  | { tipo: "custom"; desde: string; hasta: string };

type Rango = { desde: string; hasta: string };
type Fuente = { get(k: string): string | null };

// Años que acepta el filtro
export const ANIO_MIN = 2000;
export const ANIO_MAX = 2100;
const p2 = (n: number) => String(n).padStart(2, "0");
const ultimoDia = (anio: number, mes: number) => new Date(Date.UTC(anio, mes, 0)).getUTCDate(); // mes 1-12

/** Periodo por defecto del panel: el año en curso completo (hora local) según `hoy`. */
export function periodoActual(hoy: Date = new Date()): Periodo {
  return { tipo: "anio", anio: hoy.getFullYear() };
}

/** true si `s` es una fecha real YYYY-MM-DD (rechaza 2026-02-30). */
export function fechaValida(s: string | null | undefined): s is string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s ?? "");
  if (!m) return false;
  const [a, mes, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return a >= ANIO_MIN && a <= ANIO_MAX && mes >= 1 && mes <= 12 && d >= 1 && d <= ultimoDia(a, mes);
}

/** Lee el periodo de la URL; cualquier valor inválido (o desde > hasta) cae al año actual. */
export function parsePeriodo(params: Fuente, hoy: Date = new Date()): Periodo {
  const defecto = periodoActual(hoy);
  const v = params.get("periodo");
  if (!v) return defecto;
  if (v === "custom") {
    const desde = params.get("desde"), hasta = params.get("hasta");
    return fechaValida(desde) && fechaValida(hasta) && desde <= hasta ? { tipo: "custom", desde, hasta } : defecto;
  }
  const t = /^(\d{4})-T([1-4])$/.exec(v);
  if (t && +t[1] >= ANIO_MIN && +t[1] <= ANIO_MAX) return { tipo: "trimestre", anio: +t[1], trimestre: +t[2] as 1 | 2 | 3 | 4 };
  if (/^\d{4}$/.test(v) && +v >= ANIO_MIN && +v <= ANIO_MAX) return { tipo: "anio", anio: +v };
  return defecto;
}

/** Parámetros de URL del periodo (para mezclar con los demás con set/delete). */
export function serializarPeriodo(p: Periodo): Record<string, string> {
  if (p.tipo === "trimestre") return { periodo: `${p.anio}-T${p.trimestre}` };
  if (p.tipo === "anio") return { periodo: String(p.anio) };
  return { periodo: "custom", desde: p.desde, hasta: p.hasta };
}

/** Fechas desde-hasta (YYYY-MM-DD) que cubre el periodo. */
export function toRango(p: Periodo): Rango {
  if (p.tipo === "custom") return { desde: p.desde, hasta: p.hasta };
  if (p.tipo === "anio") return { desde: `${p.anio}-01-01`, hasta: `${p.anio}-12-31` };
  const m1 = (p.trimestre - 1) * 3 + 1, m2 = m1 + 2;
  return { desde: `${p.anio}-${p2(m1)}-01`, hasta: `${p.anio}-${p2(m2)}-${p2(ultimoDia(p.anio, m2))}` };
}

const ORDINAL = ["Primer", "Segundo", "Tercer", "Cuarto"];
const MESES = ["ene–mar", "abr–jun", "jul–sep", "oct–dic"];
const ddmmaaaa = (iso: string) => iso.split("-").reverse().join("-");

/** Texto del periodo para mostrar, por ejemplo «Primer trimestre 2026 (ene–mar)». */
export function etiquetaPeriodo(p: Periodo): string {
  if (p.tipo === "trimestre") return `${ORDINAL[p.trimestre - 1]} trimestre ${p.anio} (${MESES[p.trimestre - 1]})`;
  if (p.tipo === "anio") return `Año ${p.anio}`;
  return `Del ${ddmmaaaa(p.desde)} al ${ddmmaaaa(p.hasta)}`;
}
