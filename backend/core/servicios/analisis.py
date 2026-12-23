"""Indicadores y series del dashboard, calculados desde las vistas SQL con filtros de fecha y estado."""
from datetime import timedelta

from . import busqueda
from .reportes import ESTADOS, consultar, rango_fechas


def _pct(a, b):
    """Porcentaje a/b con un decimal (0 si b es 0)."""
    return round(float(a) * 100 / float(b), 1) if b else 0


# Indicadores que guían decisiones: (clave, nombre, unidad, mejor si sube, pregunta, fórmula, qué hacer si empeora).
INDICADORES = [
    ("cotizaciones", "Cotizaciones hechas", "n", True, "¿Está llegando trabajo nuevo?",
     "Cantidad de cotizaciones creadas en el período.",
     "Si bajan, refuerce la difusión (portafolio, redes, clientes anteriores) antes de que falte obra."),
    ("conversion", "Cotizaciones que se hicieron obra", "%", True, "¿Cuántas de cada 100 cotizaciones terminan en obra?",
     "(Proyectos en ejecución + terminados) ÷ cotizaciones hechas × 100.",
     "Si baja, llame a los clientes con cotizaciones pendientes antes de que venzan y compare sus precios con la competencia."),
    ("ganancia", "Ganancia del período", "$", True, "¿Cuánto ganó la empresa, ya sin IVA?",
     "Σ (valor del proyecto − costos presupuestados) ÷ (1 + IVA), de los proyectos en ejecución y terminados. Puede ser negativa.",
     "Si cae, revise qué costo subió (materiales, traslados, arriendos) y ajuste la ganancia por m² en Tarifas."),
    ("margen", "Margen de ganancia", "%", True, "De cada $100 vendidos (sin IVA), ¿cuántos quedan para la empresa?",
     "Ganancia del período ÷ venta neta de los proyectos en ejecución y terminados × 100.",
     "Si baja, se está cobrando poco para lo que cuesta la obra: suba la ganancia por m² o negocie descuentos con los proveedores."),
    ("por_cobrar", "Dinero por cobrar", "$", False, "¿Cuánto dinero de obras ya vendidas falta recibir?",
     "Total de los proyectos en ejecución y terminados − lo ya cobrado.",
     "Si sube, contacte a los clientes con pagos pendientes: es dinero ganado que aún no entra a caja."),
]


def _cifras(donde, p):
    """Valor de cada indicador para las condiciones SQL dadas."""
    n, concretadas, neto, ganancia, cobrado, venta_conc = consultar(
        "SELECT COUNT(*), COUNT(*) FILTER (WHERE estado <> 'BORRADOR'), "
        "COALESCE(SUM(neto) FILTER (WHERE estado <> 'BORRADOR'), 0), COALESCE(SUM(ganancia_neta) FILTER (WHERE estado <> 'BORRADOR'), 0), "
        "COALESCE(SUM(monto_cobrado) FILTER (WHERE estado <> 'BORRADOR'), 0), COALESCE(SUM(costo_total) FILTER (WHERE estado <> 'BORRADOR'), 0) "
        f"FROM vista_cotizacion_resumen WHERE {' AND '.join(donde)}", p)[0]
    return {"cotizaciones": n, "conversion": _pct(concretadas, n), "ganancia": int(ganancia), "margen": _pct(ganancia, neto),
            "por_cobrar": int(venta_conc - cobrado)}


def analisis(desde=None, hasta=None, estado=None, buscar=None, pct_min=None, pct_max=None):
    """Indicadores (comparados con el período anterior de igual largo) y series del dashboard."""
    desde, hasta = rango_fechas(desde, hasta)
    filtros, pf = [], []
    if estado:
        filtros.append("estado = %s"), pf.append(estado)
    if buscar:
        cond, valores = busqueda.sql_contiene(["cliente_nombre", "codigo_cotizacion"], buscar)
        filtros.append(cond), pf.extend(valores)
    # avance = % de obra de la ficha (0 si la cotización aún no tiene obra); el rango lo compara tal cual, así 0..N incluye las sin obra.
    if pct_min is not None:
        filtros.append("avance >= %s"), pf.append(pct_min)
    if pct_max is not None:
        filtros.append("avance <= %s"), pf.append(pct_max)
    donde, p = ["fecha_local BETWEEN %s AND %s", *filtros], [desde, hasta, *pf]
    where = " AND ".join(donde)
    largo = hasta - desde + timedelta(days=1)
    actual, anterior = _cifras(donde, p), _cifras(donde, [desde - largo, desde - timedelta(days=1), *pf])
    indicadores = [{"clave": k, "nombre": nombre, "valor": actual[k], "anterior": anterior[k], "unidad": u, "sube_es_mejor": mejor,
                    "pregunta": pregunta, "formula": formula, "decision": decision}
                   for k, nombre, u, mejor, pregunta, formula, decision in INDICADORES]
    mensual = [{"mes": f"{m:%Y-%m}", "cotizaciones": c, "neto": int(nt), "cobrado": int(cb)} for m, c, nt, cb in consultar(
        "SELECT date_trunc('month', fecha_local)::date, COUNT(*), SUM(neto), SUM(monto_cobrado) "
        f"FROM vista_cotizacion_resumen WHERE {where} GROUP BY 1 ORDER BY 1", p)]
    por_estado = [{"estado": e, "etiqueta": ESTADOS.get(e, e), "cotizaciones": c, "neto": int(nt)} for e, c, nt in consultar(
        f"SELECT estado, COUNT(*), SUM(neto) FROM vista_cotizacion_resumen WHERE {where} GROUP BY 1 ORDER BY 1", p)]
    return {"desde": desde, "hasta": hasta, "indicadores": indicadores, "mensual": mensual, "por_estado": por_estado}
