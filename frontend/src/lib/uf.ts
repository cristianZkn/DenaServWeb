"use client";

import { useEffect, useState } from "react";

/** Valor de la UF del día (pesos por UF) y su fecha, como lo entrega /api/uf/. */
export type Uf = { valor: number; fecha: string };

export async function cargarUf(): Promise<Uf | null> {
  const r = await fetch("/api/uf/").catch(() => null);
  return r?.ok ? r.json() : null;
}

/** UF del día, o null mientras carga o si no se pudo leer (entonces no se muestra el total en UF). */
export function useUf() {
  const [uf, setUf] = useState<Uf | null>(null);
  useEffect(() => { void cargarUf().then(setUf); }, []);
  return uf;
}

const dos = { minimumFractionDigits: 2, maximumFractionDigits: 2 };

/** «UF 1.234,56» para un monto en pesos. */
export const enUf = (pesos: number, uf: Uf) => `UF ${(Number(pesos) / uf.valor).toLocaleString("es-CL", dos)}`;

/** «1 UF = $41.606,18» */
export const valorUf = (uf: Uf) => `1 UF = $${uf.valor.toLocaleString("es-CL", dos)}`;

/** Monto en pesos y, si hay UF, su equivalente: «$3.578.014 · UF 86,00». */
export const clpYUf = (clp: string, pesos: number, uf?: Uf | null) => (uf ? `${clp} · ${enUf(pesos, uf)}` : clp);

/** «UF del 22-12-2026: $41.606,18» */
export const notaUf = (uf: Uf) => `UF del ${uf.fecha.split("-").reverse().join("-")}: $${uf.valor.toLocaleString("es-CL", dos)}`;
