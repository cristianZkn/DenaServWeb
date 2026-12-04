"""Indicadores y series del dashboard, calculados desde las vistas SQL con filtros de fecha y estado."""
from .reportes import ESTADOS, METODOS, consultar, rango_fechas


def _pct(a, b):
    """Porcentaje a/b con un decimal (0 si b es 0)."""
    return round(float(a) * 100 / float(b), 1) if b else 0


def analisis(desde=None, hasta=None, estado=None, buscar=None, pct_min=None, pct_max=None):
    """Indicadores y series del dashboard para el período y los filtros indicados."""
    desde, hasta = rango_fechas(desde, hasta)
    donde, p = ["fecha_local BETWEEN %s AND %s"], [desde, hasta]
    if estado:
        donde.append("estado = %s"), p.append(estado)
    if buscar:
        # % y _ del usuario son literales, no comodines (mismo criterio que icontains del ORM).
        literal = buscar.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        donde.append("(cliente_nombre ILIKE %s OR codigo_cotizacion ILIKE %s)"), p.extend([f"%{literal}%"] * 2)
    # avance = % de obra de la ficha (0 si la cotización aún no tiene obra); el rango lo compara tal cual, así 0..N incluye las sin obra.
    if pct_min is not None:
        donde.append("avance >= %s"), p.append(pct_min)
    if pct_max is not None:
        donde.append("avance <= %s"), p.append(pct_max)
    where = " AND ".join(donde)
    n, concretadas, venta, neto, ganancia, cobrado, venta_conc = consultar(
        "SELECT COUNT(*), COUNT(*) FILTER (WHERE estado <> 'BORRADOR'), COALESCE(SUM(costo_total), 0), "
        "COALESCE(SUM(neto) FILTER (WHERE estado <> 'BORRADOR'), 0), COALESCE(SUM(ganancia_neta) FILTER (WHERE estado <> 'BORRADOR'), 0), "
        "COALESCE(SUM(monto_cobrado) FILTER (WHERE estado <> 'BORRADOR'), 0), COALESCE(SUM(costo_total) FILTER (WHERE estado <> 'BORRADOR'), 0) "
        f"FROM vista_cotizacion_resumen WHERE {where}", p)[0]
    indicadores = [
        {"clave": "cotizaciones", "nombre": "Cotizaciones emitidas", "valor": n, "unidad": "n",
         "formula": "Cantidad de cotizaciones creadas en el período.", "pregunta": "¿Cuánta demanda recibimos?"},
        {"clave": "conversion", "nombre": "Tasa de conversión", "valor": _pct(concretadas, n), "unidad": "%",
         "formula": "(Cotizaciones en ejecución + terminadas) ÷ cotizaciones emitidas × 100.", "pregunta": "¿Qué parte de las cotizaciones se concreta en obra?"},
        {"clave": "ticket", "nombre": "Valor promedio por proyecto", "valor": round(float(venta) / n) if n else 0, "unidad": "$",
         "formula": "Suma del total (IVA incl.) de las cotizaciones ÷ cotizaciones emitidas.", "pregunta": "¿De qué tamaño es un proyecto típico?"},
        {"clave": "margen", "nombre": "Margen neto", "valor": _pct(ganancia, neto), "unidad": "%",
         "formula": "Ganancia neta ÷ venta neta de los proyectos concretados × 100 (sin IVA).", "pregunta": "¿Cuánto del precio de venta queda como ganancia?"},
        {"clave": "ganancia", "nombre": "Ganancia neta", "valor": int(ganancia), "unidad": "$",
         "formula": "Σ (valor del proyecto − costos presupuestados) ÷ (1 + IVA de la cotización), sin IVA; puede ser negativa (pérdida). Solo proyectos en ejecución y terminados.",
         "pregunta": "¿Cuánto gana la empresa en el período?"},
        {"clave": "cobranza", "nombre": "Cobranza", "valor": _pct(cobrado, venta_conc), "unidad": "%",
         "formula": "Monto cobrado ÷ total de los proyectos concretados × 100.", "pregunta": "¿Cuánto de lo vendido ya se cobró?"},
        {"clave": "por_cobrar", "nombre": "Saldo por cobrar", "valor": int(venta_conc - cobrado), "unidad": "$",
         "formula": "Total de los proyectos concretados − monto cobrado.", "pregunta": "¿Cuánto dinero falta recibir?"},
    ]
    mensual = [{"mes": f"{m:%Y-%m}", "cotizaciones": c, "neto": int(nt), "cobrado": int(cb)} for m, c, nt, cb in consultar(
        "SELECT date_trunc('month', fecha_local)::date, COUNT(*), SUM(neto), SUM(monto_cobrado) "
        f"FROM vista_cotizacion_resumen WHERE {where} GROUP BY 1 ORDER BY 1", p)]
    por_estado = [{"estado": e, "etiqueta": ESTADOS.get(e, e), "cotizaciones": c, "neto": int(nt)} for e, c, nt in consultar(
        f"SELECT estado, COUNT(*), SUM(neto) FROM vista_cotizacion_resumen WHERE {where} GROUP BY 1 ORDER BY 1", p)]
    por_metodo = [{"metodo": m, "etiqueta": METODOS.get(m, m), "pagos": int(c), "monto": int(mt)} for m, c, mt in consultar(
        "SELECT metodo, SUM(pagos), SUM(monto) FROM vista_pagos_mensuales WHERE mes BETWEEN date_trunc('month', %s::date) AND %s::date GROUP BY 1 ORDER BY 3 DESC",
        (desde, hasta))]
    return {"desde": desde, "hasta": hasta, "indicadores": indicadores, "mensual": mensual, "por_estado": por_estado, "por_metodo": por_metodo}
