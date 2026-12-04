from django.core.management.base import BaseCommand, CommandError

from core.seguridad import auditoria
from core.servicios.precios import actualizar_precios_mercado, resumen_actualizacion


class Command(BaseCommand):
    help = ("Lee el precio de la ficha de cada producto del catálogo (Easy, Sodimac, MCT) y actualiza lista, descuento "
            "y costo neto. Se programa 1 vez por semana (ver .github/workflows/precios-semanales.yml).")

    def handle(self, *args, **opts):
        r = actualizar_precios_mercado()
        auditoria.registrar("ACTUALIZAR", "Precios", resumen_actualizacion(r), nombre="Comando de consola")
        self.stdout.write(resumen_actualizacion(r))
        for e in r["errores"] + r["a_revisar"]:
            self.stderr.write(f"  - {e['nombre']}: {e['error']}")
        for g in r["grupos_sin_cobertura"]:
            self.stderr.write(f"  ! Sin producto verificado en la categoría obligatoria: {g['nombre']}")
        if r["errores"] or r["a_revisar"] or r["grupos_sin_cobertura"]:
            raise CommandError("La actualización terminó con pendientes.")  # código de salida != 0 para que el cron avise
