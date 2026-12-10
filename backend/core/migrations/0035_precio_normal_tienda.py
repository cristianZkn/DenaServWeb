# Precio normal (tachado) de la tienda, para mostrar su oferta aparte del descuento de la empresa.
#
# Hasta el 2-dic la lectura de la ficha guardaba la oferta de la tienda en descuento_pct. Desde entonces ese campo es el
# convenio de la empresa y la lectura no lo toca, así que las ofertas viejas quedaron congeladas y se restaban sobre el
# precio vigente (ej.: membrana a $23.920 sin oferta aparecía a $19.136 con un 20% que ya no existía). No se puede
# distinguir una oferta vieja de un convenio real: el descuento de los materiales con ficha vuelve a 0 y la empresa
# ingresa de nuevo sus convenios. Los materiales sin ficha (precio a mano) conservan su descuento.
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
