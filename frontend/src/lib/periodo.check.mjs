// Autocomprobación de periodo.ts. Ejecutar desde frontend/: node src/lib/periodo.check.mjs
import assert from "node:assert/strict";
import { parsePeriodo, serializarPeriodo, toRango, etiquetaPeriodo, periodoActual } from "./periodo.ts";

const hoy = new Date(2026, 4, 10); // 10-may-2026 -> T2
const q = (s) => new URLSearchParams(s);

assert.deepEqual(periodoActual(hoy), { tipo: "anio", anio: 2026 }); // por defecto: año completo
assert.deepEqual(parsePeriodo(q(""), hoy), periodoActual(hoy));
assert.deepEqual(parsePeriodo(q("periodo=2026-T1"), hoy), { tipo: "trimestre", anio: 2026, trimestre: 1 });
assert.deepEqual(parsePeriodo(q("periodo=2026"), hoy), { tipo: "anio", anio: 2026 });
assert.deepEqual(parsePeriodo(q("periodo=custom&desde=2026-02-03&hasta=2026-04-15"), hoy), { tipo: "custom", desde: "2026-02-03", hasta: "2026-04-15" });

// rangos
assert.deepEqual(toRango({ tipo: "trimestre", anio: 2026, trimestre: 1 }), { desde: "2026-01-01", hasta: "2026-03-31" });
assert.deepEqual(toRango({ tipo: "trimestre", anio: 2026, trimestre: 2 }), { desde: "2026-04-01", hasta: "2026-06-30" });
assert.deepEqual(toRango({ tipo: "trimestre", anio: 2026, trimestre: 3 }), { desde: "2026-07-01", hasta: "2026-09-30" });
assert.deepEqual(toRango({ tipo: "trimestre", anio: 2026, trimestre: 4 }), { desde: "2026-10-01", hasta: "2026-12-31" }); // T4 termina el 31-dic
assert.deepEqual(toRango({ tipo: "anio", anio: 2024 }), { desde: "2024-01-01", hasta: "2024-12-31" });

// bisiesto: febrero solo existe el 29 en 2024
assert.equal(parsePeriodo(q("periodo=custom&desde=2024-02-01&hasta=2024-02-29"), hoy).tipo, "custom");
assert.deepEqual(parsePeriodo(q("periodo=custom&desde=2026-02-01&hasta=2026-02-29"), hoy), periodoActual(hoy));

// entradas inválidas -> año actual
for (const malo of ["periodo=2026-T5", "periodo=2026-T0", "periodo=26-T1", "periodo=abc", "periodo=1850", "periodo=custom",
  "periodo=custom&desde=2026-05-01&hasta=2026-04-01", // desde > hasta
  "periodo=custom&desde=2026-13-01&hasta=2026-14-01", "periodo=custom&desde=hoy&hasta=2026-04-01"])
  assert.deepEqual(parsePeriodo(q(malo), hoy), periodoActual(hoy), malo);
assert.equal(parsePeriodo(q("periodo=custom&desde=2026-05-01&hasta=2026-05-01"), hoy).tipo, "custom"); // mismo día vale

// ida y vuelta
for (const p of [{ tipo: "trimestre", anio: 2025, trimestre: 4 }, { tipo: "anio", anio: 2023 }, { tipo: "custom", desde: "2026-02-03", hasta: "2026-04-15" }]) {
  const u = new URLSearchParams(serializarPeriodo(p));
  assert.deepEqual(parsePeriodo(u, hoy), p);
}
assert.deepEqual(serializarPeriodo({ tipo: "trimestre", anio: 2026, trimestre: 1 }), { periodo: "2026-T1" });

// etiquetas
assert.equal(etiquetaPeriodo({ tipo: "trimestre", anio: 2026, trimestre: 1 }), "Primer trimestre 2026 (ene–mar)");
assert.equal(etiquetaPeriodo({ tipo: "trimestre", anio: 2026, trimestre: 4 }), "Cuarto trimestre 2026 (oct–dic)");
assert.equal(etiquetaPeriodo({ tipo: "anio", anio: 2026 }), "Año 2026");
assert.equal(etiquetaPeriodo({ tipo: "custom", desde: "2026-02-03", hasta: "2026-04-15" }), "Del 03-02-2026 al 15-04-2026");

console.log("periodo: todo en orden");
