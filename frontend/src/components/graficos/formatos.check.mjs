// Autocomprobación de formatos.ts. Ejecutar desde frontend/: node src/components/graficos/formatos.check.mjs
import assert from "node:assert/strict";
import { pesos, pesosCompacto, porcentaje, entero, mesCorto } from "./formatos.ts";

assert.equal(pesos(1234567), "$ 1.234.567");
assert.equal(pesos(0), "$ 0");
assert.equal(pesos(-5000), "-$ 5.000");
assert.equal(pesosCompacto(1234567), "$ 1,2 M");
assert.equal(pesosCompacto(2000000), "$ 2 M");
assert.equal(pesosCompacto(850000), "$ 850 mil");
assert.equal(pesosCompacto(1500000000), "$ 1,5 MM");
assert.equal(pesosCompacto(320), "$ 320");
assert.equal(porcentaje(12.34), "12,3 %");
assert.equal(porcentaje(100), "100 %");
assert.equal(entero(1234567), "1.234.567");
assert.equal(mesCorto("2026-01"), "ene 26");
assert.equal(mesCorto("2025-12"), "dic 25");
assert.equal(mesCorto("xx"), "xx");
console.log("formatos.check OK");
