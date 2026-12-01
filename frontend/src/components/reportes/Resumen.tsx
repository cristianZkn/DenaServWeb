"use client";

import { Barras, Grafico, Lineas, mesCorto, pesos } from "@/components/graficos";
import { estadoGrafico, useCarga, type Analisis } from "@/components/inicio/datos";

const SERIES = [{ clave: "neto", nombre: "Venta neta" }, { clave: "cobrado", nombre: "Cobrado" }];

/** Resumen visual del período sobre la tabla (mismo endpoint de análisis que Inicio). */
export default function Resumen({ url }: { url: string }) {
  const { datos, estado, recargar } = useCarga<Analisis>(url);
  const meses = datos?.mensual ?? [];
  const estados = datos?.por_estado ?? [];
  return (
    <section aria-label="Resumen visual del período" className="no-imprimir grid gap-8 lg:grid-cols-2">
      <Grafico titulo="Venta neta y cobro por mes" estado={estadoGrafico(estado, datos !== null && meses.length === 0)} onReintentar={recargar} alto={240} tipo="linea"
        tabla={{ columnas: ["Mes", "Venta neta", "Cobrado"], filas: meses.map((m) => [mesCorto(m.mes), pesos(m.neto), pesos(m.cobrado)]) }}>
        <Lineas datos={meses} claveX="mes" formatoX={mesCorto} series={SERIES} formato={pesos} area promedio />
      </Grafico>
      <Grafico titulo="Venta neta por estado" estado={estadoGrafico(estado, datos !== null && estados.length === 0)} onReintentar={recargar} alto={240}
        tabla={{ columnas: ["Estado", "Cotizaciones", "Venta neta"], filas: estados.map((e) => [e.etiqueta, e.cotizaciones, pesos(e.neto)]) }}>
        <Barras datos={estados} claveX="etiqueta" series={[{ clave: "neto", nombre: "Venta neta" }]} formato={pesos} orientacion="horizontal" />
      </Grafico>
    </section>
  );
}
