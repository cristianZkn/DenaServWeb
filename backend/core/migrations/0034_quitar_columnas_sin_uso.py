# Quita dos columnas que ningún código usaba: el gasto real de la obra y el término de la búsqueda antigua de precios.

from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ('core', '0033_iva_por_cotizacion'),
    ]

    operations = [
        migrations.RemoveField(
            model_name='catalogotipo',
            name='fuente_termino',
        ),
        migrations.RemoveField(
            model_name='obraejecucion',
            name='gasto_real_acumulado',
        ),
    ]
