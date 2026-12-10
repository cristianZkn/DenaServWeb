/** Tipos, filtros y formatos que comparten la lista de materiales y su formulario. */
import { CATEGORIAS } from "@/lib/categorias";

export const JSON_HDR = { "Content-Type": "application/json" };

/** Material del catálogo con su precio leído de la ficha (o ingresado a mano). */
export interface Insumo {
  id: number;
  categoria: string;
  nombre: string;
  proveedor_id: number | null;
  proveedor: string | null;
  unidad_medida: string;
  url: string;
  precio_base_unitario: number;
  /** Lo que cobra hoy la tienda (con su oferta, si hay). */
  precio_lista: number | null;
  /** Precio tachado de la tienda y % de su oferta; null si hoy no tiene oferta. */
  precio_normal: number | null;
  oferta_tienda_pct: number | null;
  /** Descuento de la empresa (convenio), se resta sobre el precio de lista. */
  descuento_pct: number;
  costo_neto: number | null;
  m2_por_unidad: number;
  neto_por_m2: number | null;
  mano_obra_m2: number;
  actualizado_en: string | null;
  verificado: boolean;
  activo: boolean;
  /** La tienda lo muestra agotado: la lectura de precios lo desactivó y lo reactiva cuando vuelva a tener stock. */
  sin_stock: boolean;
  ultimo_error: string;
}

export interface Proveedor { id: number; razon_social: string; activo?: boolean }

/** Estado de la lectura de precios que corre en segundo plano. */
export interface Estado {
  estado: "idle" | "running" | "done" | "error";
  resultado: { actualizados?: number; sin_cambio?: number; sin_stock?: number; errores?: { nombre: string; error: string }[]; a_revisar?: { nombre: string; error: string }[]; message?: string } | null;
  ultima_actualizacion: string | null;
  grupos_sin_cobertura: { codigo: string; nombre: string }[];
  /** Avance de la lectura en curso: fichas leídas de un total. */
  total?: number;
  hechos?: number;
}

// Las cuatro primeras son obligatorias: siempre debe haber al menos un producto verificado en cada una.
const OBLIGATORIOS = ["TECHUMBRE", "REVESTIMIENTO", "TABIQUERIA", "BASE_RADIER"]; // deben tener un precio leído de su ficha
// Servicios y traslados no son materiales: el traslado se calcula en su propio paso del cotizador.
export const NO_MATERIAL = "SERVICIOS";
export const GRUPOS = CATEGORIAS.filter((c) => c.key !== NO_MATERIAL).map((c) => ({ ...c, obligatorio: OBLIGATORIOS.includes(c.key) }));
// Etiquetas del filtro: todas las categorías en orden alfabético (la tabla sigue el orden de obra de GRUPOS).
export const GRUPOS_ALFA = [...GRUPOS].sort((a, b) => a.label.localeCompare(b.label, "es"));

// Unidades en que se vende un material (las mismas que acepta el servidor).
export const UNIDADES = [
  { v: "UN", t: "Unidad" }, { v: "M2", t: "m² (metro cuadrado)" }, { v: "ML", t: "Metro lineal" }, { v: "M3", t: "m³ (metro cúbico)" },
  { v: "KG", t: "Kilo" }, { v: "SACO", t: "Saco" }, { v: "CAJA", t: "Caja" }, { v: "ROLLO", t: "Rollo" }, { v: "PLANCHA", t: "Plancha" },
  { v: "BOLSA", t: "Bolsa" }, { v: "LT", t: "Litro" }, { v: "GL", t: "Global" }, { v: "PAR", t: "Par" },
];
export const etiquetaUnidad = (u: string) => UNIDADES.find((x) => x.v === u.toUpperCase())?.t ?? u;

/** Filtro por estado del material: activo, desactivado, sin stock en la tienda, por confirmar (nuevo sin revisar) o sin verificar. */
export type FiltroEstado = "ACTIVOS" | "DESACTIVADOS" | "SIN_STOCK" | "POR_CONFIRMAR" | "SIN_VERIFICAR" | "TODOS";
export const ESTADOS: { k: FiltroEstado; t: string }[] = [
  { k: "ACTIVOS", t: "Activos" }, { k: "DESACTIVADOS", t: "Desactivados" }, { k: "SIN_STOCK", t: "Sin stock" },
  { k: "POR_CONFIRMAR", t: "Por confirmar" }, { k: "SIN_VERIFICAR", t: "Sin verificar" }, { k: "TODOS", t: "Todos" },
];
export const cumple = (i: Insumo, f: FiltroEstado) =>
  f === "TODOS" || (f === "ACTIVOS" && i.activo) || (f === "SIN_STOCK" && i.sin_stock) ||
  (f === "DESACTIVADOS" && !i.activo && i.verificado && !i.sin_stock) ||
  (f === "POR_CONFIRMAR" && !i.activo && !i.verificado && !i.sin_stock) || (f === "SIN_VERIFICAR" && i.activo && !i.verificado);

/** Monto en pesos; sin dato muestra «—». */
export const clp = (n: number | null | undefined) =>
  n == null ? "—" : n.toLocaleString("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 });

/** Cuánto hace que se actualizó un precio, en texto y en días (Infinity si nunca). */
export function antiguedad(iso: string | null) {
  if (!iso) return { texto: "Nunca", dias: Infinity };
  const dias = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  return { texto: dias <= 0 ? "Hoy" : dias === 1 ? "Ayer" : `Hace ${dias} días`, dias };
}
