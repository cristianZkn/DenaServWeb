/** Tipos, constantes y formatos que comparten las piezas del cotizador. */
import { CATEGORIAS } from "@/lib/categorias";

// ---------------------------------------------------------------- tipos

export interface CatalogoItem {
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

/** Material de la lista, tal como lo edita el usuario (la cantidad se guarda como texto mientras se escribe).
 *  `instala`/`tarifa`: solo para materiales con tarifa de instalación en el catálogo; se deciden en cada cotización sin tocar el catálogo. */
export interface MaterialLista { catalogo_id: number; cantidad: string; instala: boolean; tarifa: string }

/** Respuesta del servidor ya convertida a números. */
export interface Presupuesto {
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

/** Precio de un combustible (CNE o manual). */
export type Combustible = { tipo: string; nombre: string; precio: number; manual?: boolean; zona: string; fuente: string; actualizado_en: string };

/** Un tipo de traslado. `camion`: cuesta una tarifa por día; `cemento`: se cobra por camión. Los demás usan combustible. */
export interface TipoTraslado { tipo: string; titulo: string; descripcion: string; camion?: boolean; cemento?: boolean }

/** Datos de un traslado mientras se escriben. */
export type DatosTraslado = { combustible: string; dias: string };

// ---------------------------------------------------------------- constantes

// Nombres de las categorías para el selector: los generales más los matices propios del cotizador.
export const ETIQUETA_CATEGORIA: Record<string, string> = {
  ...Object.fromEntries(CATEGORIAS.map((c) => [c.key, c.label])),
  BASE_TERRENO: "Bases (cantidad en m²)",
  REVESTIMIENTO: "Revestimientos (cantidad en m²)",
  BASE_RADIER: "Base y radier",
  INSUMO: "Otros materiales",
};

export const TRASLADOS: TipoTraslado[] = [
  { tipo: "MAESTROS", titulo: "Traslado de maestros", descripcion: "Movilización diaria del equipo de trabajadores." },
  { tipo: "MATERIALES", titulo: "Traslado de materiales", descripcion: "Transporte de los materiales de la obra." },
  // El flete no usa combustible: cuesta una tarifa fija por día (Tarifas → «Flete camión»). Es opcional.
  { tipo: "CAMION", titulo: "Traslado flete", descripcion: "Flete contratado por día. Si no se usa, deje los días en blanco.", camion: true },
  // Camión de cemento (se usa sobre todo para fabricar radieres). Parte en 0: solo se cobra si se indica al menos un camión.
  { tipo: "CEMENTO", titulo: "Camión de cemento", descripcion: "Normalmente se usa para fabricar radieres. Si la obra no lo necesita, deje 0 camiones.", cemento: true },
];

// Valores de fábrica (se usan si Tarifas no responde)
export const PRECIO_CEMENTO = { hasta: 120000, mas: 135000 };
export const KM_CEMENTO = 60;
export const PRECIO_CAMION_DIA = 120000;

export const COMBUSTIBLES = [
  { v: "93", t: "Bencina 93" }, { v: "95", t: "Bencina 95" }, { v: "97", t: "Bencina 97" }, { v: "DIESEL", t: "Diésel" },
];
export const FASES: Record<string, string> = { ANTICIPO_40: "Anticipo", AVANCE_30: "Avance de obra", ENTREGA_30: "Entrega" };

// ---------------------------------------------------------------- formatos y estilos

/** Monto en pesos: $1.234.567 */
export const clp = (n: number) => `$${Math.round(n).toLocaleString("es-CL")}`;
/** Texto escrito -> número (vacío o inválido = 0). */
export const num = (v: string) => Number(v) || 0;

export const inputCls = "w-full min-h-11 px-3 text-base border border-borde-fuerte rounded-md bg-white";
export const labelCls = "block text-sm font-semibold text-slate-800 mb-1.5";
export const helpCls = "text-sm text-slate-600 mt-1.5";
/** Nota breve junto a un dato: filete a la izquierda en vez de recuadro. */
export const notaCls = "border-l-2 border-slate-300 pl-3 text-sm text-slate-700";

// ---------------------------------------------------------------- respuesta del cálculo

type Num = number | string;
/** Lo que devuelve `/api/cotizaciones/calcular` (los montos pueden venir como texto). */
export interface RespuestaCalculo {
  costo_materiales_total: Num; costo_vigas_vista?: Num; costo_mano_obra: Num; costo_flete: Num; ganancia?: Num;
  neto: Num; iva: Num; iva_pct?: Num; total: Num;
  hitos?: { fase: string; porcentaje: Num; monto: Num }[];
  adicionales?: { id: number; nombre: string; unidad: string; cantidad: Num; precio_neto: Num; subtotal: Num }[];
  mano_obra_detalle?: { concepto: string; m2: Num; tarifa: Num; trabajadores: Num; subtotal: Num }[];
  traslado?: { km?: Num; costo?: Num; lineas?: { tipo: string; combustible: string; dias: Num; precio_litro: Num; litros_por_dia: Num; costo_por_dia: Num; costo: Num }[] };
}

/** Convierte la respuesta del servidor al presupuesto que muestra la pantalla. */
export function leerPresupuesto(r: RespuestaCalculo): Presupuesto {
  return {
    materiales: Number(r.costo_materiales_total),
    vigas: Number(r.costo_vigas_vista || 0),
    manoObra: Number(r.costo_mano_obra),
    flete: Number(r.costo_flete),
    ganancia: Number(r.ganancia || 0),
    neto: Number(r.neto),
    iva: Number(r.iva),
    ivaPct: Number(r.iva_pct ?? 19),
    total: Number(r.total),
    hitos: (r.hitos || []).map((h) => ({ fase: h.fase, porcentaje: Number(h.porcentaje), monto: Number(h.monto) })),
    materialesLinea: (r.adicionales || []).map((a) => ({
      id: a.id, nombre: a.nombre, unidad: a.unidad, cantidad: Number(a.cantidad),
      precioNeto: Number(a.precio_neto), subtotal: Number(a.subtotal),
    })),
    manoObraDetalle: (r.mano_obra_detalle || []).map((m) => ({
      concepto: m.concepto, m2: Number(m.m2), tarifa: Number(m.tarifa), trabajadores: Number(m.trabajadores), subtotal: Number(m.subtotal),
    })),
    traslado: {
      km: Number(r.traslado?.km || 0), costo: Number(r.traslado?.costo || 0),
      lineas: (r.traslado?.lineas || []).map((l) => ({
        tipo: l.tipo, combustible: l.combustible, dias: Number(l.dias), precioLitro: Number(l.precio_litro),
        litrosPorDia: Number(l.litros_por_dia), costoPorDia: Number(l.costo_por_dia), costo: Number(l.costo),
      })),
    },
  };
}
