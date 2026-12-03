from django.db import migrations

# Ganancia neta sin piso en 0 (una pérdida se muestra negativa). ROUND de Postgres redondea half-away-from-zero, igual que ROUND_HALF_UP de Decimal.
# Mismas columnas y orden que 0027 (CREATE OR REPLACE VIEW lo exige); vista_ganancia_trimestral depende de esta y no cambia.
VISTA = """
    CREATE OR REPLACE VIEW vista_cotizacion_resumen AS
    SELECT c.id AS cotizacion_id, c.codigo_cotizacion, c.cliente_nombre, c.estado, c.tipo_proyecto, c.superficie_m2,
           c.fecha_creacion, (c.fecha_creacion AT TIME ZONE 'America/Santiago')::date AS fecha_local,
           u.nombre_completo AS creado_por,
           c.costo_total,
           ROUND(c.costo_total / 1.19) AS neto,
           {ganancia} AS ganancia_neta,
           COALESCE(h.cobrado, 0) AS monto_cobrado,
           COALESCE(o.avance, 0) AS avance
    FROM cotizacion c
    JOIN usuario u ON u.id = c.usuario_id
    LEFT JOIN (SELECT cotizacion_id, SUM(monto_abonado) AS cobrado FROM hito_pago GROUP BY cotizacion_id) h ON h.cotizacion_id = c.id
    LEFT JOIN (SELECT cotizacion_id, MAX(porcentaje_avance_real) AS avance FROM obra_ejecucion GROUP BY cotizacion_id) o ON o.cotizacion_id = c.id
    """
NETA = "ROUND((c.costo_total - c.costo_materiales - c.costo_mano_obra - c.costo_flete - c.costo_nivelacion) / 1.19)"
ADELANTE = VISTA.format(ganancia=NETA)
ATRAS = VISTA.format(ganancia=f"GREATEST(0, {NETA})")


def _ejecutar(sentencia):
    def run(apps, schema_editor):
        if schema_editor.connection.vendor == "postgresql":
            schema_editor.execute(sentencia)
    return run


class Migration(migrations.Migration):
    dependencies = [("core", "0029_vencimiento_cotizacion")]
    operations = [migrations.RunPython(_ejecutar(ADELANTE), _ejecutar(ATRAS))]
