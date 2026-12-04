/** Vigencia de una cotización «Cotizado»: sin el primer pago se elimina sola al llegar `vence_el` (el servidor la fija a 20 días). */
const dia = (f: Date) => new Date(f.getFullYear(), f.getMonth(), f.getDate()).getTime(); // día LOCAL, sin hora

/** Días que faltan (0 = vence hoy) o null si no aplica: no es «Cotizado» o no tiene vencimiento. */
export function diasParaVencer(estado: string, venceEl?: string | null, hoy = new Date()): number | null {
  if (estado !== "BORRADOR" || !venceEl) return null;
  return Math.max(0, Math.round((dia(new Date(venceEl)) - dia(hoy)) / 86400000));
}

/** Texto de la insignia: «Vence hoy» o «Vence en N días». */
export const textoVence = (dias: number) => (dias === 0 ? "Vence hoy" : `Vence en ${dias} ${dias === 1 ? "día" : "días"}`);
/** Desde cuántos días restantes la insignia se pinta de alerta. */
export const POCOS_DIAS = 5;
