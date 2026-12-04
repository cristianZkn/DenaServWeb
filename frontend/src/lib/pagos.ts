/** Pagos de un proyecto (hitos del cronograma y su libro de abonos): tipos y textos que se muestran en el panel. */

/** Un pago del cronograma: anticipo, avance o entrega. */
export interface HitoPago {
  id: number;
  fase: string;
  porcentaje: number;
  monto_pago: number;
  monto_abonado: number;
  monto_pendiente: number;
  estado: string; // PENDIENTE | ABONADO | PAGADO
  fecha_pago?: string | null;
  registros?: RegistroPago[];
}

/** Una fila del libro de pagos (detalle_registros). */
export interface RegistroPago {
  id: number;
  monto: number;
  metodo: string;
  metodo_etiqueta: string;
  fecha: string;
  nota: string;
  tiene_comprobante: boolean;
  comprobante_nombre: string;
  usuario: string | null;
  acumulado: number;
  saldo: number;
}

/** Monto en pesos chilenos: $1.234.567 */
export const clp = (n: number | string) => "$" + Math.round(Number(n)).toLocaleString("es-CL");

/** Nombre visible de cada pago del cronograma. */
export const NOMBRE_HITO: Record<string, string> = {
  ANTICIPO_40: "1.º pago: anticipo (40 %)",
  AVANCE_30: "2.º pago: al llegar al 50 % de avance (30 %)",
  ENTREGA_30: "3.º pago: al entregar las llaves (30 %)",
};

/** Nombre visible del estado de un pago. */
export const ETIQUETA_ESTADO: Record<string, string> = {
  PENDIENTE: "Pendiente",
  ABONADO: "Pago parcial",
  PAGADO: "Pagado",
};

/** Colores de la insignia del estado de un pago. */
export const COLOR_ESTADO: Record<string, string> = {
  PENDIENTE: "bg-amber-100 text-amber-900 border-amber-500",
  ABONADO: "bg-orange-100 text-orange-900 border-orange-500",
  PAGADO: "bg-green-100 text-green-900 border-green-600",
};

/** Texto del botón que abre el modal, según cómo va el pago. */
export const textoBotonPago = (h: HitoPago) =>
  h.estado === "PAGADO" ? "Ver pagos" : h.estado === "ABONADO" ? "Registrar otro abono" : "Registrar pago";
