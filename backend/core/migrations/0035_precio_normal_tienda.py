# Precio normal (tachado) de la tienda, para mostrar su oferta aparte del descuento de la empresa.
from decimal import Decimal

from django.db import migrations, models


def descuento_viejo_a_cero(apps, schema_editor):
    Catalogo = apps.get_model("core", "CatalogoTipo")
    filas = list(Catalogo.objects.exclude(fuente_url="").filter(descuento_pct__gt=0))
    for it in filas:
        it.descuento_pct = Decimal(0)
        if it.precio_lista is not None:
            it.costo_neto = it.precio_lista
    Catalogo.objects.bulk_update(filas, ["descuento_pct", "costo_neto"])


class Migration(migrations.Migration):

    dependencies = [
        ('core', '0034_quitar_columnas_sin_uso'),
    ]

    operations = [
        migrations.AddField(
            model_name='catalogotipo',
            name='precio_normal',
            field=models.DecimalField(blank=True, decimal_places=2, max_digits=18, null=True),
        ),
        migrations.RunPython(descuento_viejo_a_cero, migrations.RunPython.noop),
    ]
