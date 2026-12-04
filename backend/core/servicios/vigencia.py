"""Vencimiento de cotizaciones sin primer pago: pasados DIAS_VIGENCIA_COTIZACION días desde su creación se eliminan, con la
misma baja en cascada de la eliminación manual (no hay archivos aparte: pagos, bitácora y contrato viven en la base) y una
huella en la auditoría. Se dispara al consultar listados y reportes (no hay planificador fiable), a lo sumo una vez por hora."""
import logging
import time

from django.db import transaction
from django.utils import timezone

from ..dominio.reglas import DIAS_VIGENCIA_COTIZACION, pesos
from ..models import Cotizacion, RegistroAuditoria

logger = logging.getLogger(__name__)
_INTERVALO = 3600
_ultima = 0.0  # instante (monotónico) de la última pasada de este proceso


def purgar_cotizaciones_vencidas() -> int:
    """Elimina las cotizaciones «Cotizado» vencidas y sin pagos (ni abonos anulados en el libro), contrato ni bitácora; devuelve cuántas."""
    def vencidas():
        return Cotizacion.objects.filter(estado="BORRADOR", vence_el__lt=timezone.now()).exclude(
            hitos_pago__estado__in=["ABONADO", "PAGADO"]).exclude(hitos_pago__monto_abonado__gt=0).exclude(
            hitos_pago__registros__isnull=False).exclude(contrato_notarial__isnull=False).exclude(bitacoras__isnull=False)
    n = 0
    for pk in list(vencidas().values_list("pk", flat=True)):
        with transaction.atomic():
            # Se vuelve a comprobar con la fila bloqueada: si entró un pago desde la consulta anterior, no se borra.
            c = vencidas().filter(pk=pk).select_for_update(of=("self",)).first()
            if c is None:
                continue
            # Sin usuario: lo hace el sistema (el middleware de auditoría no registra bajas que no son de una persona).
            RegistroAuditoria.objects.create(
                usuario=None, usuario_nombre="Sistema", accion="ELIMINAR", entidad="Cotizacion", entidad_id=c.pk,
                detalle=(f"{c.codigo_cotizacion} · {c.cliente_nombre[:40]} · {pesos(c.costo_total)} · creada {timezone.localtime(c.fecha_creacion):%d-%m-%Y}"
                         f" · vencía {timezone.localtime(c.vence_el):%d-%m-%Y} · Vencida: sin primer pago en {DIAS_VIGENCIA_COTIZACION} días")[:255])
            c.delete()
        n += 1
    return n


def purgar_si_toca() -> None:
    """Una pasada por hora y proceso; si falla, se registra y la consulta sigue."""
    global _ultima
    if time.monotonic() - _ultima < _INTERVALO and _ultima:
        return
    _ultima = time.monotonic()
    try:
        purgar_cotizaciones_vencidas()
    except Exception:
        logger.exception("No se pudieron purgar las cotizaciones vencidas")
