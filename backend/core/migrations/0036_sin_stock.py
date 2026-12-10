# Stock de la tienda: la lectura de precios desactiva los materiales agotados y los reactiva cuando vuelven.
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("core", "0035_precio_normal_tienda"),
    ]

    operations = [
        migrations.AddField(
            model_name="catalogotipo",
            name="sin_stock",
            field=models.BooleanField(default=False),
        ),
    ]
