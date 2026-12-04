const miles = (n: number) => String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
const dec = (n: number, d = 1) => n.toFixed(d).replace(/\.0+$/, "").replace(".", ",");
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** CLP completo: "$ 1.234.567". */
export const pesos = (n: number) => `${n < 0 ? "-" : ""}$ ${miles(n)}`;

/** CLP compacto para ejes: "$ 1,2 M", "$ 850 mil". */
export function pesosCompacto(n: number) {
  const a = Math.abs(n), s = n < 0 ? "-" : "";
  if (a >= 1e9) return `${s}$ ${dec(a / 1e9)} MM`;
  if (a >= 1e6) return `${s}$ ${dec(a / 1e6)} M`;
  if (a >= 1e3) return `${s}$ ${Math.round(a / 1e3)} mil`;
  return `${s}$ ${Math.round(a)}`;
}

/** Porcentaje: 12.34 -> "12,3 %". */
export const porcentaje = (n: number) => `${dec(n)} %`;

/** Entero con separador de miles: 12345 -> "12.345". */
export const entero = (n: number) => `${n < 0 ? "-" : ""}${miles(n)}`;

/** "2026-01" -> "ene 26". Valores que no calzan se devuelven tal cual. */
export function mesCorto(ym: string) {
  const m = /^(\d{4})-(\d{2})/.exec(ym);
  return m && +m[2] >= 1 && +m[2] <= 12 ? `${MESES[+m[2] - 1]} ${m[1].slice(2)}` : ym;
}
