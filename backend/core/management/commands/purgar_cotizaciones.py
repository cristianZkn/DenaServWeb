from django.core.management.base import BaseCommand

from core.servicios.vigencia import purgar_cotizaciones_vencidas


class Command(BaseCommand):
    help = "Elimina las cotizaciones vencidas (sin primer pago a los 20 días de creadas), dejando huella en la auditoría."

    def handle(self, *args, **opts):
        self.stdout.write(f"Cotizaciones vencidas eliminadas: {purgar_cotizaciones_vencidas()}")
