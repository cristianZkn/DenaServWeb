"""Tareas de fondo que llama el planificador (GitHub Actions, mantener-activo.yml) con la llave X-Cron-Token."""
from datetime import timedelta

from ninja import Router

from ..seguridad.limites import IpRateThrottle
from ..servicios import combustibles, vigencia
from .autenticacion import CronToken

router = Router(tags=["Mantenimiento"])


@router.post("/mantenimiento/", response=dict, auth=CronToken(), throttle=[IpRateThrottle("10/m")])
def ejecutar_mantenimiento(request):
    """Mantiene el backend despierto, borra cotizaciones vencidas y refresca el precio del combustible."""
    vigencia.purgar_si_toca()
    try:
        combustibles.listar(vigencia=timedelta(hours=5))
        cne = "ok"
    except ValueError as e:
        cne = str(e)
    return {"purga": "ok", "combustibles": cne}
