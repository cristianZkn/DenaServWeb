"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import EncabezadoPagina from "@/components/ui/EncabezadoPagina";
import FiltroPeriodo from "@/components/ui/FiltroPeriodo";
import { BTN_PRIMARIO, ErrorLista, FiltroSegmentado } from "@/components/ui/ControlesLista";
import Icono from "@/components/ui/Icono";
import { Barras, Dona, Grafico, entero, mesCorto, pesos, useMovil } from "@/components/graficos";
import Avance from "@/components/inicio/Avance";
import Cifras from "@/components/inicio/Cifras";
import Conteos, { type ConteoEstados } from "@/components/inicio/Conteos";
import { anioDe, estadoGrafico, useCarga, type Analisis } from "@/components/inicio/datos";
import { ESTADOS_PROYECTO } from "@/lib/estados";
import { parsePeriodo, toRango } from "@/lib/periodo";

interface Trimestre { clave: string; etiqueta: string; creados: number; terminados: number }
interface Estadisticas { trimestres: Trimestre[] }

const SERIES_MES = [{ clave: "neto", nombre: "Venta neta" }, { clave: "cobrado", nombre: "Cobrado" }];

function Inicio() {
  const p = parsePeriodo(useSearchParams());
  const { desde, hasta } = toRango(p);
  const anio = anioDe(desde);
  const movil = useMovil();
  const base = `/api/dashboard/analisis/?desde=${desde}&hasta=${hasta}`;

  const kpi = useCarga<Analisis>(base);
  // El gráfico mensual se puede acotar a un estado del proyecto; los demás siguen solo el período elegido arriba.
  const [estadoMes, setEstadoMes] = useState("TODOS");
  const mes = useCarga<Analisis>(estadoMes === "TODOS" ? base : `${base}&estado=${estadoMes}`);
  const conteo = useCarga<ConteoEstados>("/api/cotizaciones/estadisticas/");
  const tri = useCarga<Estadisticas>(`/api/cotizaciones/estadisticas/?anio=${anio}`);

  const sel = p.tipo === "trimestre" ? `${p.anio}-T${p.trimestre}` : null;
  const meses = mes.datos?.mensual ?? [];
  const trimestres = (tri.datos?.trimestres ?? []).map((t) => ({ ...t, x: t.clave === sel ? `● ${t.etiqueta}` : t.etiqueta }));
  const estados = kpi.datos?.por_estado ?? [];
  const metodos = kpi.datos?.por_metodo ?? [];

  return (
    <div className="space-y-8">
      <EncabezadoPagina icono="casa" titulo="Inicio" descripcion="Cómo va el negocio en el período elegido."
        acciones={<Link href="/dashboard/cotizador" className={BTN_PRIMARIO}><Icono nombre="mas" className="h-4 w-4" />Nuevo proyecto</Link>} />
      <FiltroPeriodo />

      {kpi.estado === "error" && <ErrorLista texto={kpi.error || "No se pudieron cargar las cifras."} onReintentar={kpi.recargar} />}
      {conteo.datos && <Conteos datos={conteo.datos} animar={conteo.cargas <= 1} />}
      {kpi.datos && <Cifras indicadores={kpi.datos.indicadores} animar={kpi.cargas <= 1} />}

      <Grafico titulo="Venta neta y cobro por mes" descripcion="Según el mes en que se creó cada cotización."
        estado={estadoGrafico(mes.estado, mes.datos !== null && meses.length === 0)} onReintentar={mes.recargar} alto={movil ? Math.max(320, meses.length * 52 + 60) : 320} tipo="barras"
        filtros={<FiltroSegmentado etiqueta="Estado" valor={estadoMes} onChange={setEstadoMes}
          opciones={[{ k: "TODOS", t: "Todos" }, ...ESTADOS_PROYECTO.map((e) => ({ k: e.key as string, t: e.plural }))]} />}
        tabla={{ columnas: ["Mes", "Cotizaciones", "Venta neta", "Cobrado"], filas: meses.map((m) => [mesCorto(m.mes), m.cotizaciones, pesos(m.neto), pesos(m.cobrado)]) }}>
        <Barras datos={meses} claveX="mes" formatoX={mesCorto} series={SERIES_MES} formato={pesos} orientacion={movil ? "horizontal" : "vertical"} />
      </Grafico>

      <div className="grid gap-8 lg:grid-cols-2">
        <Grafico titulo="Proyectos por trimestre" descripcion={`Creados y terminados en T1 a T4 de ${anio}.${sel ? " ● marca el trimestre elegido." : ""}`}
          estado={estadoGrafico(tri.estado, tri.datos !== null && trimestres.length === 0)} onReintentar={tri.recargar} alto={260}
          tabla={{ columnas: ["Trimestre", "Creados", "Terminados"], filas: trimestres.map((t) => [t.x, t.creados, t.terminados]) }}>
          <Barras datos={trimestres} claveX="x" series={[{ clave: "creados", nombre: "Creados" }, { clave: "terminados", nombre: "Terminados" }]} formato={entero} formatoEje={entero} />
        </Grafico>

        <Grafico titulo="Venta neta por estado" descripcion="Cotizaciones del período según su estado actual."
          estado={estadoGrafico(kpi.estado, kpi.datos !== null && estados.length === 0)} onReintentar={kpi.recargar} alto={260}
          tabla={{ columnas: ["Estado", "Cotizaciones", "Venta neta"], filas: estados.map((e) => [e.etiqueta, e.cotizaciones, pesos(e.neto)]) }}>
          <Barras datos={estados} claveX="etiqueta" series={[{ clave: "neto", nombre: "Venta neta" }]} formato={pesos} orientacion="horizontal" />
        </Grafico>
      </div>

      {/* Dona: cada método es una parte del total recibido, y son pocos métodos */}
      <Grafico titulo="Pagos recibidos en el período" descripcion="Cuánto del total llegó por cada método de pago."
        estado={estadoGrafico(kpi.estado, kpi.datos !== null && metodos.length === 0)} onReintentar={kpi.recargar} alto={movil ? 240 + metodos.length * 72 : Math.max(232, metodos.length * 64)}
        tabla={{ columnas: ["Método", "Pagos", "Monto"], filas: metodos.map((m) => [m.etiqueta, m.pagos, pesos(m.monto)]) }}>
        <Dona datos={metodos} claveNombre="etiqueta" claveValor="monto" formato={pesos} etiquetaTotal="Total recibido" />
      </Grafico>

      <Avance />
    </div>
  );
}

export default function DashboardPage() {
  return <Suspense fallback={null}><Inicio /></Suspense>;
}
