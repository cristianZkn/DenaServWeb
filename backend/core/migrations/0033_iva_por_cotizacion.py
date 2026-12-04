# IVA editable: cada cotización guarda el IVA (%) con que se emitió y la vista de reportes desglosa con él (antes 1,19 fijo).

from django.db import migrations, models

# Mismas columnas y orden que 0030 (CREATE OR REPLACE VIEW lo exige); solo cambia el divisor del IVA.
VISTA = """
    CREATE OR REPLACE VIEW vista_cotizacion_resumen AS
    SELECT c.id AS cotizacion_id, c.codigo_cotizacion, c.cliente_nombre, c.estado, c.tipo_proyecto, c.superficie_m2,
           c.fecha_creacion, (c.fecha_creacion AT TIME ZONE 'America/Santiago')::date AS fecha_local,
           u.nombre_completo AS creado_por,
           c.costo_total,
           ROUND(c.costo_total / {divisor}) AS neto,
           ROUND((c.costo_total - c.costo_materiales - c.costo_mano_obra - c.costo_flete - c.costo_nivelacion) / {divisor}) AS ganancia_neta,
           COALESCE(h.cobrado, 0) AS monto_cobrado,
           COALESCE(o.avance, 0) AS avance
    FROM cotizacion c
    JOIN usuario u ON u.id = c.usuario_id
    LEFT JOIN (SELECT cotizacion_id, SUM(monto_abonado) AS cobrado FROM hito_pago GROUP BY cotizacion_id) h ON h.cotizacion_id = c.id
    LEFT JOIN (SELECT cotizacion_id, MAX(porcentaje_avance_real) AS avance FROM obra_ejecucion GROUP BY cotizacion_id) o ON o.cotizacion_id = c.id
    """
ADELANTE = VISTA.format(divisor="(1 + c.iva_pct / 100)")
ATRAS = VISTA.format(divisor="1.19")  # deja la vista como en 0030, antes de quitar la columna


def _ejecutar(sentencia):
    def run(apps, schema_editor):
        if schema_editor.connection.vendor == "postgresql":  # en SQLite (desarrollo) no hay vistas
            schema_editor.execute(sentencia)
    return run


class Migration(migrations.Migration):

    dependencies = [
        ('core', '0032_acciones_auditoria'),
    ]

    operations = [
        # Las cotizaciones existentes quedan con 19 %, el IVA con que se calcularon.
        migrations.AddField(
            model_name='cotizacion',
            name='iva_pct',
            field=models.DecimalField(decimal_places=2, default=19, max_digits=5),
        ),
        migrations.RunPython(_ejecutar(ADELANTE), _ejecutar(ATRAS)),
    ]
