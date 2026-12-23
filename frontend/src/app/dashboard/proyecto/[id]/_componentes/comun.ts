/** Tipos, formatos y reglas que comparten las secciones de la ficha interna del proyecto. */
import { AJUSTE_DIAS_RADIER, AJUSTE_MANO_OBRA, AJUSTE_RENDIMIENTO, AJUSTE_VIGAS, type AjusteTarifa } from "@/lib/tarifas";
import type { HitoPago } from "@/lib/pagos";
import type { FichaData } from "@/app/cotizacion/[uuid]/FichaPdf";

export const JSON_HDR = { "Content-Type": "application/json" };

/** Opción de los selectores de base y material exterior. */
export interface Item {
  id: number;
  nombre: string;
  precio_base_unitario: number;
}

/** Proyecto completo, tal como lo entrega `/api/cotizaciones/{id}`. */
export interface Detalle extends FichaData {
  modo_lista?: boolean;
  modo_tarifas?: boolean;
  lleva_radier?: boolean;
  tarifas_personalizadas?: Record<string, number>;
  arriendos?: { tipo_id: number; nombre: string; cantidad: number; dias: number; precio_dia: number }[];
  cliente_rut?: string | null;
  distancia_flete_km: number;
  token_publico?: string;
  tiene_contrato?: boolean;
  base_terreno?: { nombre: string } | null;
  revestimiento?: { nombre: string } | null;
  detalles_insumo?: { id: number; etapa_obra: string; es_adicional?: boolean; subtotal_costo: number; cantidad_calculada: number }[];
  id: number;
  estado: string;
  vence_el?: string | null;
  tipo_proyecto: string;
  base_terreno_id: number | null;
  revestimiento_id: number | null;
  ganancia_m2: number;
  m2_vigas_vista: number;
  radier_m2: number;
  ajuste_monto: number;
  hitos_pago: HitoPago[];
  obras_ejecucion: { id: number; porcentaje_avance_real: number }[];
}

export interface Ganancias {
  neto_cobrado: number;
  costo_presupuestado: number;
  ganancia_estimada: number;
  avance_real: number;
  avance_minimo: number;
  avance_maximo: number;
}

/** Un cambio de valor guardado en el historial. */
export interface Cambio {
  id: number;
  fecha: string;
  usuario: string;
  total_anterior: number;
  total_nuevo: number;
  motivo: string;
}

/** Valor que quedaría con los cambios escritos (el servidor lo calcula sin guardar). */
export interface Previa {
  total_anterior: string;
  total_nuevo: string;
  diferencia: string;
  causas?: { concepto: string; diferencia: string }[];
}

/** Campos editables del proyecto. */
export interface FormProyecto {
  cliente_nombre: string;
  cliente_telefono: string;
  cliente_rut: string;
  direccion_terreno: string;
  superficie_m2: number | string;
  distancia_flete_km: number | string;
  base_terreno_id: number | string;
  revestimiento_id: number | string;
  m2_vigas_vista: number | string;
  ganancia_m2: number | string;
  radier_m2: number | string;
  ajuste_monto: number | string;
}

/** Monto en pesos; los negativos se muestran como −$1.234. */
export const clp = (n: number | string) => (Math.round(Number(n)) < 0 ? "−$" : "$") + Math.abs(Math.round(Number(n))).toLocaleString("es-CL");

// Estilos de etiqueta y texto de ayuda de los formularios
export const campo = "block text-sm font-semibold text-slate-800 mb-1";
export const ayuda = "text-sm text-slate-600 mt-1";

/** Tarifas que esta cotización puede ajustar según su tipo (la ganancia ya tiene su propio campo en «Opciones avanzadas»). */
export const ajustesDe = (c: Detalle, vigas: number): AjusteTarifa[] => [
  ...(c.tipo_proyecto !== "SOLO_RADIER" ? [AJUSTE_MANO_OBRA] : []),
  ...(c.tipo_proyecto !== "SOLO_RADIER" && vigas > 0 ? [AJUSTE_VIGAS] : []),
  ...(c.lleva_radier ? [AJUSTE_DIAS_RADIER] : []),
  AJUSTE_RENDIMIENTO,
];
