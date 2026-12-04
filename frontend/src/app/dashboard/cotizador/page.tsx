"use client";

/**
 * Nueva cotización.
 *
 * El valor de la obra se arma exclusivamente con la lista:
 *   materiales + mano de obra (tarifa por m² x trabajadores) + traslado (combustible según km y días) + ganancia.
 * Cada vez que cambia un dato, el servidor recalcula el presupuesto (`/api/cotizaciones/calcular`) y esta
 * pantalla solo lo muestra; el mismo cálculo se repite al guardar, por lo que nunca se confía en montos del navegador.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { erroresDatosCliente, formatearRut, formatearTelefono } from "@/lib/validar";
import ErrorCampo, { useErrores } from "@/components/ui/ErrorCampo";
import TarifasCotizacion from "@/components/proyecto/TarifasCotizacion";
import { AJUSTE_DIAS_RADIER, AJUSTE_GANANCIA, AJUSTE_MANO_OBRA, AJUSTE_RENDIMIENTO, AJUSTE_VIGAS, errorAjuste, tarifasPersonalizadas } from "@/lib/tarifas";
import SelectorMaterial, { unidadDe } from "@/components/proyecto/SelectorMaterial";
import { CATEGORIAS } from "@/lib/categorias";
import EncabezadoPagina from "@/components/ui/EncabezadoPagina";
import Icono from "@/components/ui/Icono";
import { FilasCargando, ReglaNivel } from "@/components/ui/Cargando";
import { useCierreConEsc } from "@/hooks/useCierreConEsc";

// ---------------------------------------------------------------- tipos

interface CatalogoItem {
  id: number;
  categoria: string;
  nombre: string;
  unidad_medida: string;
  proveedor?: { razon_social: string } | null;
  precio_neto: number;
  m2_por_unidad: number;
  mano_obra_m2: number;
  descuento_pct?: number;
}

/** Material de la lista, tal como lo edita el usuario (la cantidad se guarda como texto mientras se escribe). */
/** `instala`/`tarifa`: solo para materiales con tarifa de instalación en el catálogo; se deciden en cada cotización sin tocar el catálogo. */
interface MaterialLista { catalogo_id: number; cantidad: string; instala: boolean; tarifa: string }

/** Respuesta del servidor ya convertida a números. */
interface Presupuesto {
  materiales: number;
  vigas: number;
  manoObra: number;
  flete: number;
  ganancia: number;
  neto: number;
  iva: number;
  ivaPct: number; // IVA (%) vigente en Tarifas
  total: number;
  hitos: { fase: string; porcentaje: number; monto: number }[];
  materialesLinea: { id: number; nombre: string; unidad: string; cantidad: number; precioNeto: number; subtotal: number }[];
  manoObraDetalle: { concepto: string; m2: number; tarifa: number; trabajadores: number; subtotal: number }[];
  traslado: { km: number; costo: number; lineas: { tipo: string; combustible: string; dias: number; precioLitro: number; litrosPorDia: number; costoPorDia: number; costo: number }[] };
}

// ---------------------------------------------------------------- constantes y utilidades

// Nombres de las categorías para el selector: los generales más los matices propios del cotizador.
const ETIQUETA_CATEGORIA: Record<string, string> = {
  ...Object.fromEntries(CATEGORIAS.map((c) => [c.key, c.label])),
  BASE_TERRENO: "Bases (cantidad en m²)",
  REVESTIMIENTO: "Revestimientos (cantidad en m²)",
  BASE_RADIER: "Base y radier",
  INSUMO: "Otros materiales",
};
const TRASLADOS = [
  { tipo: "MAESTROS", titulo: "Traslado de maestros", descripcion: "Movilización diaria del equipo de trabajadores." },
  { tipo: "MATERIALES", titulo: "Traslado de materiales", descripcion: "Transporte de los materiales de la obra." },
  // El flete no usa combustible: cuesta una tarifa fija por día (Tarifas → «Flete camión»). Es opcional.
  { tipo: "CAMION", titulo: "Traslado flete", descripcion: "Flete contratado por día. Si no se usa, deje los días en blanco.", camion: true },
  // Camión de cemento (se usa sobre todo para fabricar radieres). Parte en 0: solo se cobra si se indica al menos un camión.
  { tipo: "CEMENTO", titulo: "Camión de cemento", descripcion: "Normalmente se usa para fabricar radieres. Si la obra no lo necesita, deje 0 camiones.", cemento: true },
];
const PRECIO_CEMENTO = { hasta: 120000, mas: 135000 };
const KM_CEMENTO = 60;
const PRECIO_CAMION_DIA = 120000;
const COMBUSTIBLES = [
  { v: "93", t: "Bencina 93" }, { v: "95", t: "Bencina 95" }, { v: "97", t: "Bencina 97" }, { v: "DIESEL", t: "Diésel" },
];
type Combustible = { tipo: string; nombre: string; precio: number; manual?: boolean; zona: string; fuente: string; actualizado_en: string };
const FASES: Record<string, string> = { ANTICIPO_40: "Anticipo", AVANCE_30: "Avance de obra", ENTREGA_30: "Entrega" };

const clp = (n: number) => `$${Math.round(n).toLocaleString("es-CL")}`;
const num = (v: string) => Number(v) || 0;

const inputCls = "w-full min-h-11 px-3 text-base border border-borde-fuerte rounded-md bg-white";
const labelCls = "block text-sm font-semibold text-slate-800 mb-1.5";
const helpCls = "text-sm text-slate-600 mt-1.5";
const botonPrimario = "btn btn-primario";
const botonSecundario = "btn btn-secundario";
/** Nota breve junto a un dato: filete a la izquierda en vez de recuadro. */
const notaCls = "border-l-2 border-slate-300 pl-3 text-sm text-slate-700";

// ---------------------------------------------------------------- componentes de presentación

/** Campo numérico: conserva el texto tal como se escribe (así «10» no queda «010») y selecciona su contenido al entrar. */
function NumberField({
  label, help, name, value, onChange, step, suffix, required, max, error, onBlur,
}: {
  label: string; help?: string; name: string; value: string; onChange: (name: string, v: string) => void;
  step?: string; suffix?: string; required?: boolean; max?: number; error?: string; onBlur?: () => void;
}) {
  return (
    <div>
      <label htmlFor={name} className={labelCls}>{label}</label>
      <div className="relative">
        <input
          id={name} name={name} type="number" inputMode="decimal" min="0" max={max} step={step} placeholder="0"
          value={value} required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${name}-error` : help ? `${name}-ayuda` : undefined}
          onFocus={(e) => e.target.select()}
          onBlur={onBlur}
          onWheel={(e) => (e.target as HTMLInputElement).blur()}
          onChange={(e) => onChange(name, e.target.value)}
          className={`${inputCls} ${suffix ? "pr-20" : ""}`}
        />
        {suffix && <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-slate-600 pointer-events-none">{suffix}</span>}
      </div>
      <ErrorCampo id={name} texto={error} />
      {help && <p id={`${name}-ayuda`} className={helpCls}>{help}</p>}
    </div>
  );
}

/** Paso del formulario: número (o marca de completo) en un riel con línea fina, y título con filete. */
function Paso({ n, titulo, completo, opcional, ultimo, children }: {
  n: number; titulo: string; completo: boolean; opcional?: boolean; ultimo?: boolean; children: React.ReactNode;
}) {
  return (
    <li className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3 sm:gap-x-5">
      <div className="flex flex-col items-center" aria-hidden>
        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold tabular-nums ${
          completo ? "bg-blue-800 text-white" : "border border-slate-400 bg-papel text-slate-700"}`}>
          {completo ? <Icono nombre="check" className="h-4 w-4" /> : n}
        </span>
        {!ultimo && <span className="mt-1 w-px flex-1 bg-borde-fuerte" />}
      </div>
      <section aria-labelledby={`paso-${n}`} className={`min-w-0 ${ultimo ? "" : "pb-10"}`}>
        <h2 id={`paso-${n}`} className="flex flex-wrap items-baseline gap-x-3 border-b border-borde pb-2 text-lg text-slate-900">
          <span className="sr-only">Paso {n}: </span>{titulo}
          {opcional && <span className="text-sm font-normal text-slate-600">Opcional</span>}
          {completo && <span className="inline-flex items-center gap-1 text-sm font-normal text-blue-800"><Icono nombre="check" className="h-3.5 w-3.5" />Completo</span>}
        </h2>
        <div className="mt-4 space-y-5">{children}</div>
      </section>
    </li>
  );
}

/** Línea del presupuesto con guía punteada entre el concepto y el monto, como en un presupuesto impreso. */
function Linea({ concepto, monto }: { concepto: string; monto: number }) {
  return (
    <li className="flex items-baseline gap-2 text-slate-700">
      <span>{concepto}</span>
      <span className="flex-1 border-b-2 border-dotted border-slate-300 translate-y-[-3px]" aria-hidden />
      <span className="tabular-nums">{clp(monto)}</span>
    </li>
  );
}

/** Tarjeta verde con el total, el desglose y el detalle de la lista (columna fija en escritorio y hoja en móvil). */
function Resumen({ presupuesto, calculando, errorCalculo, pendientes }: {
  presupuesto: Presupuesto | null; calculando: boolean; errorCalculo: string; pendientes: string[];
}) {
  const totalLineas = presupuesto ? presupuesto.materialesLinea.length + presupuesto.manoObraDetalle.length : 0;
  return (
    <div className="overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-sm">
      <div className="bg-blue-900 px-4 py-5 text-white sm:px-6">
        <p className="text-sm text-blue-200">Valor de la obra, IVA incluido</p>
        <p className={`mt-1 text-3xl font-extrabold tabular-nums transition-opacity sm:text-4xl ${calculando ? "opacity-60" : ""}`}>
          {presupuesto ? clp(presupuesto.total) : "—"}
        </p>
        <p role="status" className="mt-1 h-5 text-sm text-blue-200">{calculando ? "Calculando…" : ""}</p>
        {pendientes.length > 0 && (
          <p className="mt-2 rounded-lg bg-white/10 p-2.5 text-sm text-blue-50">
            Aún falta indicar: <strong>{pendientes.join(" y ")}</strong>. Mientras tanto el valor es parcial.
          </p>
        )}
      </div>

      <div className={`space-y-5 px-4 py-5 transition-opacity sm:px-6 ${calculando ? "opacity-60" : ""}`}>
        {errorCalculo && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{errorCalculo}</p>}

        {presupuesto && (
          <>
            <ul className="space-y-2.5 text-base">
              <Linea concepto="Materiales" monto={presupuesto.materiales} />
              <Linea concepto="Mano de obra" monto={presupuesto.manoObra} />
              <Linea concepto="Traslado" monto={presupuesto.flete} />
              {presupuesto.vigas > 0 && <Linea concepto="Vigas a la vista" monto={presupuesto.vigas} />}
              <Linea concepto="Margen de la empresa" monto={presupuesto.ganancia} />
              <li className="border-t border-slate-200 pt-2.5">
                <ul className="space-y-2.5">
                  <Linea concepto="Valor neto" monto={presupuesto.neto} />
                  <Linea concepto={`IVA (${presupuesto.ivaPct.toLocaleString("es-CL")} %)`} monto={presupuesto.iva} />
                </ul>
              </li>
            </ul>

            <section aria-labelledby="detalle-titulo" className="border-t border-slate-200 pt-4">
              <h3 id="detalle-titulo" className="text-base font-bold text-slate-900">Detalle de la lista</h3>
              {totalLineas === 0 ? (
                <p className="py-3 text-sm text-slate-600">Indique los trabajadores y agregue materiales para conformar el valor de la obra.</p>
              ) : (
                <ul className="mt-2 max-h-72 divide-y divide-slate-100 overflow-y-auto pr-1 text-sm">
                  {presupuesto.manoObraDetalle.map((m, i) => (
                    <li key={`mo-${i}`} className="flex items-start justify-between gap-3 py-2">
                      <div>
                        <div className="font-semibold text-slate-800">{m.concepto}</div>
                        <div className="text-slate-600">{m.m2.toLocaleString("es-CL")} m² × {clp(m.tarifa)} × {m.trabajadores} trab.</div>
                      </div>
                      <span className="whitespace-nowrap font-bold tabular-nums">{clp(m.subtotal)}</span>
                    </li>
                  ))}
                  {presupuesto.materialesLinea.map((a) => (
                    <li key={`mat-${a.id}`} className="flex items-start justify-between gap-3 py-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-800">{a.nombre}</div>
                        <div className="text-slate-600">{a.cantidad.toLocaleString("es-CL")} {a.unidad.toLowerCase()}</div>
                      </div>
                      <span className="whitespace-nowrap font-bold tabular-nums">{clp(a.subtotal)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {presupuesto.hitos.length > 0 && (
              <div className="border-t border-slate-200 pt-4">
                <h3 className="mb-2 text-base font-bold text-slate-900">Forma de pago</h3>
                <div className="mb-3 flex h-2.5 overflow-hidden rounded-full" aria-hidden>
                  {presupuesto.hitos.map((h, i) => (
                    <div key={h.fase} style={{ width: `${h.porcentaje}%` }} className={i === 0 ? "bg-blue-900" : i === 1 ? "bg-blue-600" : "bg-blue-300"} />
                  ))}
                </div>
                <ul className="space-y-2 text-sm">
                  {presupuesto.hitos.map((h) => <Linea key={h.fase} concepto={`${FASES[h.fase] || h.fase} ${h.porcentaje}%`} monto={h.monto} />)}
                </ul>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- página

export default function CotizadorPage() {
  const router = useRouter();
  const [guardando, setGuardando] = useState(false);
  const [cargandoCatalogo, setCargandoCatalogo] = useState(true);
  const [error, setError] = useState("");
  const [errorCalculo, setErrorCalculo] = useState("");
  const [calculando, setCalculando] = useState(false);
  const [presupuesto, setPresupuesto] = useState<Presupuesto | null>(null);

  // Datos generales. Los numéricos se guardan como texto y se convierten al calcular o guardar.
  const [formData, setFormData] = useState({
    cliente_nombre: "",
    cliente_telefono: "",
    cliente_rut: "",
    direccion_terreno: "",
    tipo_proyecto: "CASA",
    superficie_m2: "",
    distancia_flete_km: "",
    m2_vigas_vista: "",
  });
  const [llevaRadier, setLlevaRadier] = useState(false);
  const [tarifaRadier, setTarifaRadier] = useState("");
  // Traslados: misma distancia, pero cada uno con su combustible y sus días. Nada viene preseleccionado.
  const [traslados, setTraslados] = useState<Record<string, { combustible: string; dias: string }>>(
    Object.fromEntries(TRASLADOS.map((x) => [x.tipo, { combustible: "", dias: (x as { cemento?: boolean }).cemento ? "0" : "" }]))
  );
  // Valor del camión de cemento escrito a mano para esta cotización (null = usar el de Tarifas según la distancia).
  const [precioCementoPropio, setPrecioCementoPropio] = useState<string | null>(null);
  const setTraslado = (tipo: string, campo: "combustible" | "dias", valor: string) => {
    setTraslados((prev) => ({ ...prev, [tipo]: { ...prev[tipo], [campo]: valor } }));
    limpiar(campo === "dias" ? `dias-${tipo}` : `comb-${tipo}`);
  };
  const [combustibles, setCombustibles] = useState<Combustible[]>([]);
  const [errorCombustible, setErrorCombustible] = useState("");
  const [actualizandoCombustible, setActualizandoCombustible] = useState(false);
  const precioDe = (c: string) => combustibles.find((x) => x.tipo === c)?.precio ?? 0;
  // Costo del camión por día: viene de Tarifas (si no responde, el valor de fábrica).
  const [precioCamion, setPrecioCamion] = useState(PRECIO_CAMION_DIA);
  // Tarifas vigentes (para mostrarlas y para saber cuándo una cotización se aparta de ellas) y los ajustes escritos solo para esta cotización.
  const [vigentes, setVigentes] = useState<Record<string, number>>({});
  const kmCotizacion = num(formData.distancia_flete_km);
  const precioCementoTarifa = kmCotizacion <= KM_CEMENTO
    ? (vigentes.cemento_camion_hasta_60km ?? PRECIO_CEMENTO.hasta)
    : (vigentes.cemento_camion_mas_60km ?? PRECIO_CEMENTO.mas);
  const precioCemento = precioCementoPropio === null ? precioCementoTarifa : num(precioCementoPropio);
  const [ajustes, setAjustes] = useState<Record<string, string>>({});
  useEffect(() => {
    fetch("/api/tarifas/")
      .then((r) => (r.ok ? r.json() : []))
      .then((ts: { clave: string; valor: number }[]) => {
        setVigentes(Object.fromEntries(ts.map((x) => [x.clave, Number(x.valor)])));
        const t = ts.find((x) => x.clave === "flete_camion_dia");
        if (t && Number(t.valor) >= 0) setPrecioCamion(Number(t.valor));
      })
      .catch(() => {});
  }, []);
  const cargarCombustibles = async (forzar = false) => {
    setActualizandoCombustible(true);
    try {
      const res = await fetch(forzar ? "/api/combustibles/actualizar/" : "/api/combustibles/", {
        method: forzar ? "POST" : "GET",
      });
      const d = await res.json().catch(() => null);
      if (!res.ok) return setErrorCombustible(d?.message || "No se pudo obtener el precio del combustible.");
      setCombustibles(d);
      setErrorCombustible("");
    } catch {
      setErrorCombustible("Sin conexión para consultar el precio del combustible.");
    } finally {
      setActualizandoCombustible(false);
    }
  };
  useEffect(() => { cargarCombustibles(); }, []);
  const [nTrabajadores, setNTrabajadores] = useState("");
  const { errores, limpiar, marcar, fallar } = useErrores();
  /** Al salir de un campo obligatorio vacío lo marca en rojo; con valor, quita el error. */
  const exigir = (id: string, valor: string) => marcar(id, valor.trim() ? "" : "Complete este campo.");
  /** Valida un solo dato del cliente al salir del campo (RUN y teléfono solo si se escribieron). */
  const validarCliente = (clave: "nombre" | "rut" | "telefono" | "direccion", id: string) =>
    marcar(id, erroresDatosCliente({
      nombre: formData.cliente_nombre, telefono: formData.cliente_telefono, rut: formData.cliente_rut, direccion: formData.direccion_terreno,
    })[clave] ?? "");
  const setCampo = (name: string, value: string) => {
    setFormData((prev) => ({ ...prev, [name]: value }));
    limpiar(name);
  };
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setCampo(e.target.name, e.target.value);
  const esCasa = formData.tipo_proyecto === "CASA";

  // ---- Materiales: catálogo disponible y lista elegida
  const [catalogo, setCatalogo] = useState<CatalogoItem[]>([]);
  const [materiales, setMateriales] = useState<MaterialLista[]>([]);
  const [materialElegido, setMaterialElegido] = useState("");
  const [cantidadElegida, setCantidadElegida] = useState("");

  const tarifaCatalogo = (id: number) => Number(catalogo.find((c) => c.id === id)?.mano_obra_m2 ?? 0);

  const agregarMaterial = () => {
    const id = Number(materialElegido);
    if (!id || num(cantidadElegida) <= 0) return;
    // Si el material ya está en la lista, se suma la cantidad en lugar de duplicar la fila.
    setMateriales((prev) =>
      prev.some((m) => m.catalogo_id === id)
        ? prev.map((m) => (m.catalogo_id === id ? { ...m, cantidad: String(num(m.cantidad) + num(cantidadElegida)) } : m))
        : [...prev, { catalogo_id: id, cantidad: cantidadElegida, instala: tarifaCatalogo(id) > 0, tarifa: String(tarifaCatalogo(id)) }]
    );
    setMaterialElegido("");
    setCantidadElegida("");
  };

  // ---- Lo que se envía al servidor (solo datos completos y válidos)
  const materialesValidos = useMemo(
    () => materiales.filter((m) => num(m.cantidad) > 0).map((m) => ({
      catalogo_id: m.catalogo_id, cantidad: num(m.cantidad),
      // Con tarifa de instalación en el catálogo se envía la de esta cotización (0 = no se instala); sin ella, no se envía nada.
      ...(Number(catalogo.find((c) => c.id === m.catalogo_id)?.mano_obra_m2 ?? 0) > 0 ? { mano_obra_m2: m.instala ? num(m.tarifa) : 0 } : {}),
    })),
    [materiales, catalogo]
  );

  // Carga del catálogo de materiales activos.
  useEffect(() => {
    const cargar = async () => {
      try {
        const res = await fetch("/api/catalogo-tipos/?activo=true");
        if (res.ok) setCatalogo(await res.json());
      } catch {
        setError("No fue posible cargar los materiales. Recargue la página.");
      } finally {
        setCargandoCatalogo(false);
      }
    };
    cargar();
  }, [router]);

  // Tarifas que se pueden ajustar según el tipo de obra (solo las que afectan el cálculo de esta cotización).
  const ajustesAplicables = [
    ...(esCasa ? [AJUSTE_MANO_OBRA] : []),
    ...(esCasa && num(formData.m2_vigas_vista) > 0 ? [AJUSTE_VIGAS] : []),
    ...(llevaRadier || !esCasa ? [AJUSTE_DIAS_RADIER] : []),
    AJUSTE_RENDIMIENTO,
    AJUSTE_GANANCIA,
  ];
  const { ganancia_m2: gananciaPropia, ...tarifasPropias } = tarifasPersonalizadas(ajustes, vigentes, ajustesAplicables);
  const errorTarifas = ajustesAplicables.map((a) => errorAjuste(a, ajustes[a.clave] ?? "")).find(Boolean) ?? "";
  // Días de fabricación del radier: el de esta cotización si se cambió, si no el vigente (4 de fábrica).
  const diasRadier = tarifasPropias.dias_fabricacion_radier ?? vigentes.dias_fabricacion_radier ?? 4;

  // Parámetros de tarifas que se envían tanto al calcular como al guardar. El radier suma sus días de fabricación.
  const parametrosTarifas = {
    tarifas_personalizadas: tarifasPropias,
    ...(gananciaPropia !== undefined ? { ganancia_m2: gananciaPropia } : {}),
    modo_tarifas: true,
    n_trabajadores: Math.floor(num(nTrabajadores)),
    lleva_radier: !esCasa || llevaRadier,
    tarifa_radier_m2: num(tarifaRadier),
    // Solo se envían los traslados completos; el precio del litro es el que se muestra en pantalla (así lo calculado = lo guardado).
    traslados: TRASLADOS.filter((x) => (x.cemento
        ? Math.floor(num(traslados[x.tipo].dias)) > 0 && precioCemento > 0
        : x.camion
        ? traslados[x.tipo].dias !== "" && precioCamion > 0
        : traslados[x.tipo].combustible && traslados[x.tipo].dias !== "" && precioDe(traslados[x.tipo].combustible) > 0))
      .map((x) => (x.cemento
        ? { tipo: x.tipo, dias: Math.floor(num(traslados[x.tipo].dias)), precio_litro: precioCemento }
        : x.camion
        ? { tipo: x.tipo, dias: Math.floor(num(traslados[x.tipo].dias)), precio_litro: precioCamion }
        : { tipo: x.tipo, combustible: traslados[x.tipo].combustible, dias: Math.floor(num(traslados[x.tipo].dias)), precio_litro: precioDe(traslados[x.tipo].combustible) })),
  };

  // Los traslados de maestros y materiales son obligatorios (0 días si no se usan); el flete es opcional.
  const faltanTraslados = TRASLADOS.some((x) => !x.camion && !x.cemento && !parametrosTarifas.traslados.some((t) => t.tipo === x.tipo));

  // Recalcula el presupuesto en el servidor 300 ms después del último cambio.
  const claveLista = JSON.stringify([materialesValidos]);
  useEffect(() => {
    if (cargandoCatalogo) return;
    const temporizador = setTimeout(async () => {
      setCalculando(true);
      try {
        const res = await fetch("/api/cotizaciones/calcular", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            superficie_m2: num(formData.superficie_m2),
            distancia_km: num(formData.distancia_flete_km),
            m2_vigas_vista: num(formData.m2_vigas_vista),
            tipo_proyecto: formData.tipo_proyecto,
            modo_lista: true,
            materiales: materialesValidos,
            ...parametrosTarifas,
          }),
        });
        const r = await res.json().catch(() => ({}));
        if (!res.ok) {
          setErrorCalculo(r.message || "No fue posible calcular el valor con los datos ingresados. Revise los metros y la distancia.");
          return;
        }
        setErrorCalculo("");
        setPresupuesto({
          materiales: Number(r.costo_materiales_total),
          vigas: Number(r.costo_vigas_vista || 0),
          manoObra: Number(r.costo_mano_obra),
          flete: Number(r.costo_flete),
          ganancia: Number(r.ganancia || 0),
          neto: Number(r.neto),
          iva: Number(r.iva),
          ivaPct: Number(r.iva_pct ?? 19),
          total: Number(r.total),
          hitos: (r.hitos || []).map((h: any) => ({ fase: h.fase, porcentaje: Number(h.porcentaje), monto: Number(h.monto) })),
          materialesLinea: (r.adicionales || []).map((a: any) => ({
            id: a.id, nombre: a.nombre, unidad: a.unidad, cantidad: Number(a.cantidad),
            precioNeto: Number(a.precio_neto), subtotal: Number(a.subtotal),
          })),
          manoObraDetalle: (r.mano_obra_detalle || []).map((m: any) => ({
            concepto: m.concepto, m2: Number(m.m2), tarifa: Number(m.tarifa), trabajadores: Number(m.trabajadores), subtotal: Number(m.subtotal),
          })),
          traslado: {
            km: Number(r.traslado?.km || 0), costo: Number(r.traslado?.costo || 0),
            lineas: (r.traslado?.lineas || []).map((l: any) => ({
              tipo: l.tipo, combustible: l.combustible, dias: Number(l.dias), precioLitro: Number(l.precio_litro),
              litrosPorDia: Number(l.litros_por_dia), costoPorDia: Number(l.costo_por_dia), costo: Number(l.costo),
            })),
          },
        });
      } catch {
        setErrorCalculo("Sin conexión con el servidor. El valor se actualizará al restablecerse.");
      } finally {
        setCalculando(false);
      }
    }, 300);
    return () => clearTimeout(temporizador);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cargandoCatalogo, formData.superficie_m2, formData.distancia_flete_km, formData.m2_vigas_vista, formData.tipo_proyecto,
      llevaRadier, tarifaRadier, nTrabajadores, claveLista, JSON.stringify(parametrosTarifas.traslados), JSON.stringify(tarifasPropias), gananciaPropia]);

  // Guarda la cotización: el servidor vuelve a calcular todo con estos mismos datos.
  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    const ed = erroresDatosCliente({
      nombre: formData.cliente_nombre, telefono: formData.cliente_telefono,
      rut: formData.cliente_rut, direccion: formData.direccion_terreno,
    });
    const porCampo: Record<string, string> = {};
    if (ed.nombre) porCampo.cliente_nombre = ed.nombre;
    if (ed.rut) porCampo.cliente_rut = ed.rut;
    if (ed.telefono) porCampo.cliente_telefono = ed.telefono;
    if (ed.direccion) porCampo.direccion_terreno = ed.direccion;
    if (fallar(porCampo)) return;
    if (num(formData.superficie_m2) <= 0) return setError("Los metros cuadrados deben ser mayores a 0.");
    if ((llevaRadier || !esCasa) && num(tarifaRadier) <= 0) return setError("Elija el valor de la mano de obra del radier.");
    if (num(nTrabajadores) < 1) return setError("Indique la cantidad de trabajadores: la mano de obra se calcula por trabajador.");
    if (errorTarifas) return setError(errorTarifas);
    if (num(formData.distancia_flete_km) <= 0) return setError("Indique la distancia hasta el terreno para calcular el traslado.");
    if (faltanTraslados) return setError("Indique el combustible y los días de los traslados de maestros y materiales. Si alguno no se usa, escriba 0 días.");
    if (!presupuesto) return setError("Espere a que se calcule el valor de la obra antes de guardar.");

    setGuardando(true);
    try {
      const res = await fetch("/api/cotizaciones", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...formData,
          superficie_m2: num(formData.superficie_m2),
          distancia_flete_km: num(formData.distancia_flete_km),
          m2_vigas_vista: num(formData.m2_vigas_vista),
          modo_lista: true,
          materiales: materialesValidos,
          ...parametrosTarifas,
        }),
      });
      if (res.ok) return router.push("/dashboard/proyectos");
      const detalle = await res.json().catch(() => ({}));
      setError(`No fue posible guardar el proyecto: ${detalle.message || JSON.stringify(detalle)}`);
    } catch {
      setError("Sin conexión con el servidor. Intente nuevamente.");
    } finally {
      setGuardando(false);
    }
  };


  // ---- Hoja de desglose en pantallas pequeñas (Esc la cierra)
  const [desgloseAbierto, setDesgloseAbierto] = useState(false);
  const cerrarDesglose = () => setDesgloseAbierto(false);
  useCierreConEsc(cerrarDesglose);
  const botonCerrarRef = useRef<HTMLButtonElement>(null);
  const botonDesgloseRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (desgloseAbierto) botonCerrarRef.current?.focus();
    else if (document.activeElement === document.body) botonDesgloseRef.current?.focus();
  }, [desgloseAbierto]);
  // Al aparecer un error de guardado se lleva a la vista (en el móvil la barra de guardar está lejos del paso de revisión).
  useEffect(() => {
    if (error) document.getElementById("error-guardar")?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [error]);

  if (cargandoCatalogo) {
    return (
      <div className="max-w-6xl mx-auto">
        <EncabezadoPagina icono="documento" titulo="Nuevo proyecto" descripcion="Cargando los materiales y tarifas…" />
        <div className="mt-8"><FilasCargando filas={6} columnas={3} /></div>
      </div>
    );
  }

  const elegido = catalogo.find((c) => String(c.id) === materialElegido);
  // Datos de los que depende el valor y que todavía no se han ingresado
  const pendientes = [
    ...(num(formData.superficie_m2) <= 0 ? ["la superficie"] : []),
    ...(num(nTrabajadores) < 1 ? ["la cantidad de trabajadores"] : []),
    ...(num(formData.distancia_flete_km) <= 0 ? ["la distancia al terreno"] : []),
    ...(faltanTraslados ? ["el combustible y los días de cada traslado"] : []),
  ];

  // Avance de cada paso (solo presentación: la validación real sigue en `guardar`).
  const necesitaRadier = llevaRadier || !esCasa;
  const clienteOk = Object.keys(erroresDatosCliente({
    nombre: formData.cliente_nombre, telefono: formData.cliente_telefono, rut: formData.cliente_rut, direccion: formData.direccion_terreno,
  })).length === 0;
  const obraOk = num(formData.superficie_m2) > 0 && (!necesitaRadier || num(tarifaRadier) > 0);
  const manoObraOk = num(nTrabajadores) >= 1;
  const trasladosOk = num(formData.distancia_flete_km) > 0 && !faltanTraslados;
  const materialesOk = materialesValidos.length > 0;
  const tarifasOk = !errorTarifas;
  const faltan = [
    ...(clienteOk ? [] : ["los datos del cliente (nombre y dirección)"]),
    ...(obraOk ? [] : [necesitaRadier && num(formData.superficie_m2) > 0 ? "el valor de la mano de obra del radier" : "la superficie"]),
    ...(manoObraOk ? [] : ["la cantidad de trabajadores"]),
    ...(trasladosOk ? [] : ["la distancia y los traslados"]),
    ...(tarifasOk ? [] : ["corregir las tarifas de esta cotización"]),
  ];
  const listo = faltan.length === 0 && !!presupuesto;

  return (
    <form onSubmit={guardar} noValidate className="max-w-6xl mx-auto pb-24 lg:pb-0">
      <EncabezadoPagina icono="documento" titulo="Nuevo proyecto"
        descripcion="Complete los pasos en orden: cada uno alimenta al siguiente y el valor de la obra se actualiza al costado." />

      <div className="mt-8 grid items-start gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <ol className="superficie min-w-0">
          {/* Paso 1: cliente y terreno */}
          <Paso n={1} titulo="Cliente y terreno" completo={clienteOk}>
            <div className="grid gap-5 sm:grid-cols-2">
              <div>
                <label htmlFor="cliente_nombre" className={labelCls}>Nombre del cliente</label>
                <input id="cliente_nombre" name="cliente_nombre" value={formData.cliente_nombre} onChange={handleChange}
                  placeholder="Ej.: Carolina Rojas" className={inputCls} required minLength={3} maxLength={80}
                  onBlur={() => validarCliente("nombre", "cliente_nombre")}
                  aria-invalid={errores.cliente_nombre ? true : undefined} aria-describedby={errores.cliente_nombre ? "cliente_nombre-error" : undefined} />
                <ErrorCampo id="cliente_nombre" texto={errores.cliente_nombre} />
              </div>
              <div>
                <label htmlFor="cliente_rut" className={labelCls}>RUN del cliente</label>
                <input id="cliente_rut" name="cliente_rut" value={formData.cliente_rut}
                  onChange={(e) => setCampo("cliente_rut", formatearRut(e.target.value))}
                  placeholder="12.345.678-5" maxLength={12} className={inputCls} autoComplete="off"
                  onBlur={() => validarCliente("rut", "cliente_rut")}
                  aria-invalid={errores.cliente_rut ? true : undefined} aria-describedby={errores.cliente_rut ? "cliente_rut-error" : undefined} />
                <ErrorCampo id="cliente_rut" texto={errores.cliente_rut} />
              </div>
              <div>
                <label htmlFor="cliente_telefono" className={labelCls}>Teléfono o WhatsApp</label>
                <input id="cliente_telefono" name="cliente_telefono" type="tel" value={formData.cliente_telefono}
                  onChange={(e) => setCampo("cliente_telefono", formatearTelefono(e.target.value))}
                  placeholder="+56 9 8765 4321" maxLength={16} className={inputCls}
                  onBlur={() => validarCliente("telefono", "cliente_telefono")}
                  aria-invalid={errores.cliente_telefono ? true : undefined} aria-describedby={errores.cliente_telefono ? "cliente_telefono-error" : undefined} />
                <ErrorCampo id="cliente_telefono" texto={errores.cliente_telefono} />
              </div>
            </div>
            <div>
              <label htmlFor="direccion_terreno" className={labelCls}>Dirección del terreno</label>
              <input id="direccion_terreno" name="direccion_terreno" value={formData.direccion_terreno} onChange={handleChange}
                placeholder="Ej.: Parcela 14, Camino Los Boldos, Limache" className={inputCls} required minLength={5} maxLength={150}
                onBlur={() => validarCliente("direccion", "direccion_terreno")}
                aria-invalid={errores.direccion_terreno ? true : undefined} aria-describedby={errores.direccion_terreno ? "direccion_terreno-error" : undefined} />
              <ErrorCampo id="direccion_terreno" texto={errores.direccion_terreno} />
            </div>
          </Paso>

          {/* Paso 2: tipo de obra y superficie (definen todas las tarifas por m²) */}
          <Paso n={2} titulo="Tipo de obra y superficie" completo={obraOk}>
            <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Tipo de proyecto">
              {[
                { v: "CASA", t: "Casa", d: "Vivienda prefabricada completa" },
                { v: "SOLO_RADIER", t: "Solo radier", d: "Losa de hormigón únicamente" },
              ].map((o) => {
                const activo = formData.tipo_proyecto === o.v;
                return (
                  <button key={o.v} type="button" role="radio" aria-checked={activo} onClick={() => setCampo("tipo_proyecto", o.v)}
                    className={`flex min-h-11 items-start gap-3 rounded-md border p-3 text-left cursor-pointer ${
                      activo ? "border-blue-800 bg-blue-50 ring-1 ring-blue-800" : "border-slate-300 bg-white hover:border-slate-400"}`}>
                    <span aria-hidden className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${activo ? "border-blue-800 bg-blue-800 text-white" : "border-slate-400"}`}>
                      {activo && <Icono nombre="check" className="h-3 w-3" />}
                    </span>
                    <span>
                      <span className="block font-semibold text-slate-900">{o.t}{activo && <span className="sr-only"> (elegido)</span>}</span>
                      <span className="block text-sm text-slate-600">{o.d}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="grid gap-5 sm:grid-cols-2">
              <NumberField label="Superficie" name="superficie_m2" value={formData.superficie_m2} onChange={setCampo}
                step="0.5" suffix="m²" required max={10000} error={errores.superficie_m2} onBlur={() => exigir("superficie_m2", formData.superficie_m2)} help="Con la superficie se calculan la mano de obra y el margen de la empresa." />
              {esCasa && (
                <NumberField label="Superficie con vigas a la vista" name="m2_vigas_vista" value={formData.m2_vigas_vista}
                  onChange={setCampo} suffix="m²" max={10000} help="Se paga un adicional por cada m² con vigas a la vista, a cada trabajador (valor en la sección Tarifas)." />
              )}
            </div>

            {/* Radier o base: suma 4 días y su mano de obra */}
            <div className="space-y-3 border-t border-slate-200 pt-4">
              {esCasa ? (
                <label className="flex min-h-11 cursor-pointer items-start gap-3">
                  <input type="checkbox" className="!w-5 !min-h-0 mt-0.5 h-5" checked={llevaRadier} onChange={(e) => setLlevaRadier(e.target.checked)} />
                  <span>
                    <strong className="text-slate-900">El terreno no tiene radier ni base: lo construye la empresa</strong>
                    <span className="block text-sm text-slate-600">Se paga su mano de obra por m² y se suman 4 días de fabricación al traslado de maestros.</span>
                  </span>
                </label>
              ) : (
                <p className="text-sm text-slate-700"><strong>Radier:</strong> se paga su mano de obra por m² y se suman 4 días de fabricación al traslado de maestros.</p>
              )}
              {necesitaRadier && (
                <div className="max-w-xs">
                  <label htmlFor="tarifa_radier" className={labelCls}>Mano de obra del radier (por trabajador)</label>
                  <select id="tarifa_radier" value={tarifaRadier} onChange={(e) => { setTarifaRadier(e.target.value); limpiar("tarifa_radier"); }}
                    onBlur={() => exigir("tarifa_radier", tarifaRadier)} className={inputCls}
                    aria-invalid={errores.tarifa_radier ? true : undefined} aria-describedby={errores.tarifa_radier ? "tarifa_radier-error" : undefined}>
                    <option value="" disabled>Elija el valor por m²</option>
                    <option value="35000">$35.000 por m²</option>
                    <option value="38000">$38.000 por m²</option>
                  </select>
                  <ErrorCampo id="tarifa_radier" texto={errores.tarifa_radier} />
                </div>
              )}
            </div>
            {esCasa && (
              <p className={notaCls}>
                El relleno de estabilizado no se incluye en esta etapa: se mide durante la visita al terreno y se agrega
                posteriormente desde el listado de proyectos.
              </p>
            )}
          </Paso>

          {/* Paso 3: trabajadores (la mano de obra depende de la superficie y del radier ya indicados) */}
          <Paso n={3} titulo="Mano de obra" completo={manoObraOk}>
            <p className="text-slate-700">
              A cada trabajador se le paga por m² según las tarifas vigentes (casa, vigas a la vista, radier o base y OSB Smartside Lap).
              Sin la cantidad de trabajadores no se puede calcular la mano de obra.
            </p>
            <div className="grid gap-5 sm:grid-cols-2">
              <NumberField label="Cantidad de trabajadores" name="n_trabajadores" value={nTrabajadores}
                onChange={(_, v) => { setNTrabajadores(v); limpiar("n_trabajadores"); }} step="1" max={100} required
                error={errores.n_trabajadores} onBlur={() => exigir("n_trabajadores", nTrabajadores)} />
            </div>
            {presupuesto && presupuesto.manoObraDetalle.length > 0 && (
              <ul className="divide-y divide-slate-200 border-y border-slate-200">
                {presupuesto.manoObraDetalle.map((m, i) => (
                  <li key={i} className="flex items-start justify-between gap-3 py-3">
                    <div>
                      <div className="font-semibold text-slate-900">{m.concepto}</div>
                      <div className="text-sm text-slate-600">
                        {m.m2.toLocaleString("es-CL")} m² × {clp(m.tarifa)} × {m.trabajadores} {m.trabajadores === 1 ? "trabajador" : "trabajadores"}
                      </div>
                    </div>
                    <span className="whitespace-nowrap font-semibold tabular-nums">{clp(m.subtotal)}</span>
                  </li>
                ))}
              </ul>
            )}
            <p className="flex justify-between font-semibold">
              <span>Total de mano de obra</span>
              <span className="tabular-nums">{presupuesto ? clp(presupuesto.manoObra) : "—"}</span>
            </p>
          </Paso>

          {/* Paso 4: tipo de traslado. Misma distancia para todos; combustible y días propios de cada uno */}
          <Paso n={4} titulo="Traslados" completo={trasladosOk}>
            <p className="text-slate-700">
              La distancia es la misma para todos los traslados, pero cada uno puede usar un combustible distinto y trabajar una cantidad
              de días distinta. El traslado de flete no usa combustible: cuesta {clp(precioCamion)} por día × la cantidad de días. El costo diario es la distancia ÷ 10 (1 litro rinde 10 km) por el precio del litro.
            </p>

            <div className="grid gap-5 sm:grid-cols-2">
              <NumberField label="Distancia total (ida y vuelta)" name="distancia_flete_km" value={formData.distancia_flete_km}
                onChange={setCampo} suffix="km" required max={3000} error={errores.distancia_flete_km}
                onBlur={() => exigir("distancia_flete_km", formData.distancia_flete_km)} help="Kilómetros que se recorren en total cada día." />
            </div>

            <div className="space-y-2 border-t border-slate-200 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base text-slate-900">Precio del combustible hoy</h3>
                <button type="button" onClick={() => cargarCombustibles(true)} disabled={actualizandoCombustible} className={botonSecundario}>
                  {actualizandoCombustible ? "Consultando…" : "Actualizar precios"}
                </button>
              </div>
              {errorCombustible ? (
                <p role="alert" className="border-l-2 border-red-600 pl-3 text-sm font-semibold text-red-800">{errorCombustible}</p>
              ) : combustibles.length === 0 ? (
                <p className="text-sm text-slate-600">Consultando el precio a la CNE…</p>
              ) : (
                <>
                  <ul className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
                    {combustibles.map((c) => (
                      <li key={c.tipo}>
                        <div className="text-sm text-slate-600">{c.nombre}</div>
                        <div className="text-lg font-semibold tabular-nums">{clp(c.precio)}<span className="text-sm font-normal text-slate-600"> /L</span></div>
                        {c.manual && <div className="text-xs font-semibold text-amber-800">Precio manual</div>}
                      </li>
                    ))}
                  </ul>
                  <p className="text-sm text-slate-600">
                    Promedio de {combustibles.find((c) => !c.manual)?.zona || "la zona"} según Bencina en Línea (CNE), consultado el {new Date(combustibles[0].actualizado_en).toLocaleString("es-CL", { dateStyle: "short", timeStyle: "short" })}.
                    Los precios manuales se cambian en la sección Tarifas.
                  </p>
                </>
              )}
            </div>

            <div className="space-y-6">
              {TRASLADOS.map((x) => {
                const e = traslados[x.tipo];
                const km = num(formData.distancia_flete_km);
                const precio = precioDe(e.combustible);
                const extra = x.tipo === "MAESTROS" && (llevaRadier || !esCasa) ? diasRadier : 0; // el terreno no tiene radier: los maestros lo fabrican
                const diasTotal = num(e.dias) + extra;
                const litrosDia = km / 10;
                const costoDia = litrosDia * precio;
                const marco = "space-y-3 border-t border-slate-200 pt-4";
                if (x.cemento) {
                  const nCamiones = Math.floor(num(e.dias));
                  return (
                    <fieldset key={x.tipo} className={marco}>
                      <legend className="float-left mb-3 w-full text-base font-semibold text-slate-900">{x.titulo}</legend>
                      <p className="clear-both text-sm text-slate-600">{x.descripcion}</p>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <NumberField label="Cantidad de camiones" name={`dias-${x.tipo}`} value={e.dias} onChange={(_, v) => setTraslado(x.tipo, "dias", v)}
                          step="1" suffix="camiones" max={100} />
                        <NumberField label="Valor por camión" name="precio-cemento" value={precioCementoPropio ?? String(precioCementoTarifa)}
                          onChange={(_, v) => setPrecioCementoPropio(v)} step="1000" suffix="$/camión"
                          help={`Según la distancia (${kmCotizacion.toLocaleString("es-CL")} km): ${clp(precioCementoTarifa)} (${kmCotizacion <= KM_CEMENTO ? "hasta" : "más de"} ${KM_CEMENTO} km). Cámbielo solo si en esta obra se cobra distinto.`} />
                      </div>
                      {nCamiones > 0 && (
                        <p className={notaCls}>
                          {clp(precioCemento)} por camión × {nCamiones} {nCamiones === 1 ? "camión" : "camiones"} = <strong>{clp(precioCemento * nCamiones)}</strong>
                        </p>
                      )}
                    </fieldset>
                  );
                }
                if (x.camion) {
                  const diasCamion = Math.floor(num(e.dias));
                  return (
                    <fieldset key={x.tipo} className={marco}>
                      <legend className="float-left mb-3 w-full text-base font-semibold text-slate-900">{x.titulo}</legend>
                      <p className="clear-both text-sm text-slate-600">{x.descripcion}</p>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <NumberField label="Días de traslado" name={`dias-${x.tipo}`} value={e.dias} onChange={(_, v) => setTraslado(x.tipo, "dias", v)}
                          step="1" suffix="días" max={365} />
                        <NumberField label="Valor del flete por día" name="precio-camion" value={String(precioCamion)} onChange={(_, v) => setPrecioCamion(num(v))}
                          step="1000" suffix="$/día" help={`Valor vigente: ${clp(vigentes.flete_camion_dia ?? PRECIO_CAMION_DIA)}. Cámbielo solo si en esta obra se cobra distinto.`} />
                      </div>
                      {e.dias !== "" && (
                        <p className={notaCls}>
                          {clp(precioCamion)} por día × {diasCamion} {diasCamion === 1 ? "día" : "días"} = <strong>{clp(precioCamion * diasCamion)}</strong>
                        </p>
                      )}
                    </fieldset>
                  );
                }
                return (
                  <fieldset key={x.tipo} className={marco}>
                    <legend className="float-left mb-3 w-full text-base font-semibold text-slate-900">{x.titulo}</legend>
                    <p className="clear-both text-sm text-slate-600">{x.descripcion}</p>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <label htmlFor={`comb-${x.tipo}`} className={labelCls}>Combustible *</label>
                        <select id={`comb-${x.tipo}`} required value={e.combustible} onChange={(ev) => setTraslado(x.tipo, "combustible", ev.target.value)}
                          onBlur={() => exigir(`comb-${x.tipo}`, e.combustible)} className={inputCls}
                          aria-invalid={errores[`comb-${x.tipo}`] ? true : undefined} aria-describedby={errores[`comb-${x.tipo}`] ? `comb-${x.tipo}-error` : undefined}>
                          <option value="" disabled>Elija una opción…</option>
                          {COMBUSTIBLES.map((c) => <option key={c.v} value={c.v}>{c.t}{precioDe(c.v) ? ` · ${clp(precioDe(c.v))}/L` : ""}</option>)}
                        </select>
                        <ErrorCampo id={`comb-${x.tipo}`} texto={errores[`comb-${x.tipo}`]} />
                      </div>
                      <NumberField label="Días de traslado *" name={`dias-${x.tipo}`} value={e.dias} onChange={(_, v) => setTraslado(x.tipo, "dias", v)}
                        step="1" suffix="días" required max={365} error={errores[`dias-${x.tipo}`]} onBlur={() => exigir(`dias-${x.tipo}`, e.dias)} />
                    </div>
                    {extra > 0 && (
                      <p className="border-l-2 border-ambar pl-3 text-sm text-slate-700">
                        Como el terreno no tiene radier ni base, se suman <strong>{diasRadier} días</strong> de fabricación al traslado de maestros.
                      </p>
                    )}
                    {km > 0 && precio > 0 && e.dias !== "" && (
                      <p className={notaCls}>
                        {km.toLocaleString("es-CL")} km ÷ 10 = {litrosDia.toLocaleString("es-CL")} L por día × {clp(precio)} = {clp(costoDia)} por día
                        {" "}× {diasTotal} {diasTotal === 1 ? "día" : "días"}{extra > 0 ? ` (${num(e.dias)} + ${extra} de fabricación del radier)` : ""} = <strong>{clp(costoDia * diasTotal)}</strong>
                      </p>
                    )}
                  </fieldset>
                );
              })}
            </div>

            <p className="flex justify-between border-t border-slate-200 pt-3 font-semibold">
              <span>Total de traslados</span>
              <span className="tabular-nums">{presupuesto && presupuesto.traslado.lineas.length ? clp(presupuesto.traslado.costo) : "—"}</span>
            </p>
          </Paso>

          {/* Paso 5: materiales */}
          <Paso n={5} titulo="Materiales" completo={materialesOk}>
            <p className="text-slate-700">
              Agregue todos los materiales de la obra: base, revestimiento, madera, cemento, arena, entre otros. Cada uno se
              valoriza al precio con descuento del proveedor.
            </p>
            <SelectorMaterial
              catalogo={catalogo}
              etiquetasCategoria={ETIQUETA_CATEGORIA}
              seleccionado={materialElegido}
              enLista={materiales.map((m) => m.catalogo_id)}
              onSeleccionar={setMaterialElegido}
            />
            <div className="grid items-end gap-3 sm:grid-cols-[1fr_8rem_auto]">
              <p className="text-slate-700 sm:flex sm:min-h-11 sm:items-center">
                {elegido ? (
                  <span>
                    <strong>{elegido.nombre}</strong> · {elegido.proveedor?.razon_social ?? "Sin proveedor"} · {clp(elegido.precio_neto)} por {unidadDe(elegido)}
                  </span>
                ) : (
                  <span className="text-slate-600">Elija un material de la lista para agregarlo.</span>
                )}
              </p>
              <div>
                <label htmlFor="cantidad_material" className={labelCls}>Cantidad{elegido ? ` (${unidadDe(elegido)})` : ""}</label>
                <input id="cantidad_material" type="number" inputMode="decimal" min="0" step="any" value={cantidadElegida} placeholder="Ej.: 10"
                  onFocus={(e) => e.target.select()} onChange={(e) => setCantidadElegida(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); agregarMaterial(); } }} className={inputCls} />
              </div>
              <button type="button" onClick={agregarMaterial} disabled={!materialElegido || num(cantidadElegida) <= 0} className={botonPrimario}>
                Agregar a la lista
              </button>
            </div>
            {catalogo.length === 0 && (
              <p className="text-sm text-slate-600">No existen materiales registrados. Agréguelos en «Materiales y precios».</p>
            )}

            {materiales.length > 0 && (
              <ul className="divide-y divide-slate-200 border-y border-slate-200">
                {materiales.map((m) => {
                  const nombre = catalogo.find((c) => c.id === m.catalogo_id)?.nombre ?? `Material ${m.catalogo_id}`;
                  const proveedor = catalogo.find((c) => c.id === m.catalogo_id)?.proveedor?.razon_social;
                  const linea = presupuesto?.materialesLinea.find((a) => a.id === m.catalogo_id);
                  const item = catalogo.find((c) => c.id === m.catalogo_id);
                  const conTarifa = Number(item?.mano_obra_m2 ?? 0) > 0;
                  const cambiar = (cambios: Partial<MaterialLista>) => setMateriales((prev) => prev.map((x) => (x.catalogo_id === m.catalogo_id ? { ...x, ...cambios } : x)));
                  return (
                    <li key={m.catalogo_id} className="flex flex-wrap items-center gap-3 py-3">
                      <div className="basis-full sm:flex-1 sm:basis-0 sm:min-w-[10rem]">
                        <div className="font-semibold text-slate-900">{nombre}</div>
                        <div className="text-sm text-slate-600">{linea ? `${proveedor ? `${proveedor} · ` : ""}${clp(linea.precioNeto)} por unidad${item?.descuento_pct ? ` (con ${item.descuento_pct} % de descuento)` : ""}` : "Calculando…"}</div>
                      </div>
                      <input type="number" inputMode="decimal" min="0" step="any" value={m.cantidad} aria-label={`Cantidad de ${nombre}`}
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => cambiar({ cantidad: e.target.value })}
                        className="!w-24 min-h-11 px-2 text-base border border-slate-300 rounded-md" />
                      <span className="ml-auto text-right font-semibold tabular-nums sm:ml-0 sm:w-28">{linea ? clp(linea.subtotal) : "—"}</span>
                      <button type="button" onClick={() => setMateriales((prev) => prev.filter((x) => x.catalogo_id !== m.catalogo_id))}
                        aria-label={`Quitar ${nombre} de la lista`}
                        className="btn btn-peligro">Quitar</button>
                      {conTarifa && (
                        <div className="flex basis-full flex-wrap items-center gap-x-4 gap-y-2 border-l-2 border-slate-300 pl-3 text-sm">
                          <label className="flex min-h-11 cursor-pointer items-center gap-2 font-semibold text-slate-700">
                            <input type="checkbox" className="!w-5 !min-h-0 h-5" checked={m.instala} onChange={(e) => cambiar({ instala: e.target.checked })} />
                            Lo instalan nuestros trabajadores
                          </label>
                          {m.instala ? (
                            <label className="flex items-center gap-2 text-slate-700">
                              Tarifa $ por m² y por trabajador
                              <input type="number" inputMode="numeric" min="0" step="100" value={m.tarifa}
                                onFocus={(e) => e.target.select()} onChange={(e) => cambiar({ tarifa: e.target.value })} className="!w-28 min-h-11 px-2 border border-slate-300 rounded-md" />
                              <span className="text-xs text-slate-600">(catálogo: {clp(Number(item?.mano_obra_m2 ?? 0))})</span>
                            </label>
                          ) : (
                            <span className="text-slate-600">Esta vez no se cobra mano de obra por instalarlo.</span>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
                <li className="flex justify-between py-3 font-semibold">
                  <span>Total de materiales</span>
                  <span className="tabular-nums">{presupuesto ? clp(presupuesto.materiales) : "—"}</span>
                </li>
              </ul>
            )}
          </Paso>

          {/* Paso 6: tarifas propias de esta cotización (opcional) */}
          <Paso n={6} titulo="Tarifas de esta cotización" completo={tarifasOk} opcional>
            <TarifasCotizacion ajustes={ajustesAplicables} vigentes={vigentes} valores={ajustes}
              onCambiar={(clave, texto) => setAjustes((prev) => ({ ...prev, [clave]: texto }))} />
          </Paso>

          {/* Paso 7: revisión y guardado */}
          <Paso n={7} titulo="Revisión" completo={listo} ultimo>
            {error && <div id="error-guardar" role="alert" className="border-l-2 border-red-600 pl-3 font-semibold text-red-800">{error}</div>}
            {faltan.length > 0 ? (
              <div className={notaCls}>
                <p className="font-semibold">Antes de guardar falta:</p>
                <ul className="mt-1 list-disc pl-5">{faltan.map((f) => <li key={f}>{f}</li>)}</ul>
              </div>
            ) : (
              <p className="text-slate-700">Los datos están completos. Revise el valor de la obra y guarde el proyecto: el servidor vuelve a calcularlo al guardar.</p>
            )}
            <div className="flex flex-wrap gap-3">
              <button type="submit" disabled={guardando || !presupuesto} className={botonPrimario}>
                {guardando ? "Guardando…" : "Guardar proyecto"}
              </button>
              <button type="button" onClick={() => router.push("/dashboard/proyectos")} className={botonSecundario}>Cancelar</button>
            </div>
          </Paso>
        </ol>

        {/* Columna de totales (escritorio): fija al desplazarse */}
        <aside aria-label="Valor de la obra" className="hidden lg:sticky lg:top-6 lg:block lg:max-h-[calc(100dvh-3rem)] lg:overflow-y-auto">
          <Resumen presupuesto={presupuesto} calculando={calculando} errorCalculo={errorCalculo} pendientes={pendientes} />
        </aside>
      </div>

      {/* Barra inferior en pantallas pequeñas, sobre la navegación: el total siempre visible y el desglose en una hoja */}
      <div className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom)+1px)] z-30 flex items-center gap-3 border-t border-slate-300 bg-papel px-4 py-2 lg:hidden">
        {calculando && <ReglaNivel etiqueta="Recalculando el valor de la obra" />}
        <button ref={botonDesgloseRef} type="button" onClick={() => setDesgloseAbierto(true)} aria-haspopup="dialog" aria-expanded={desgloseAbierto}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left">
          <span className="min-w-0">
            <span className="block text-xs text-slate-600">Valor de la obra · ver desglose</span>
            <span className={`block truncate text-lg font-bold tabular-nums text-slate-900 transition-opacity ${calculando ? "opacity-50" : ""}`}>{presupuesto ? clp(presupuesto.total) : "—"}</span>
          </span>
          <Icono nombre="chevron-izq" className="h-4 w-4 shrink-0 rotate-90 text-slate-600" />
        </button>
        <button type="submit" disabled={guardando || !presupuesto} className={`${botonPrimario} shrink-0`}>
          {guardando ? "Guardando…" : "Guardar"}
        </button>
      </div>

      {desgloseAbierto && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={cerrarDesglose} aria-hidden />
          <div role="dialog" aria-modal="true" aria-labelledby="desglose-titulo"
            className="absolute inset-x-0 bottom-0 max-h-[85dvh] overflow-y-auto rounded-t-[10px] bg-papel px-4 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
            <div className="flex items-center justify-between gap-3 border-b border-slate-300 pb-2">
              <h2 id="desglose-titulo" className="text-lg text-slate-900">Desglose del valor</h2>
              <button ref={botonCerrarRef} type="button" onClick={cerrarDesglose} className={botonSecundario}>
                <Icono nombre="cerrar" className="h-4 w-4" />Cerrar
              </button>
            </div>
            <div className="mt-3"><Resumen presupuesto={presupuesto} calculando={calculando} errorCalculo={errorCalculo} pendientes={pendientes} /></div>
          </div>
        </div>
      )}
    </form>
  );
}
