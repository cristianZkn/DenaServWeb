"""Datos del panel principal (gráficos e indicadores) y reportes descargables.

Estas rutas van antes que las de cotizaciones: `/cotizaciones/progreso/` y `/cotizaciones/estadisticas/` deben
registrarse antes de `/cotizaciones/{cotizacion_id}/`, que de otro modo las capturaría."""
from datetime import date, datetime
from decimal import Decimal
from typing import List, Optional

from django.db.models import Max, Q
from django.http import HttpResponse
from django.utils import timezone
from ninja import Query, Router

from ..dominio import calculo
from ..models import Cotizacion, ObraEjecucion, RegistroAuditoria
from ..schemas import EstadisticasSchema, MessageSchema, ProgresoObraSchema
from ..seguridad import permisos
from ..seguridad.limites import AuthRutaThrottle
from ..servicios import analisis, reportes, vigencia
from .autenticacion import AuthBearer, PermisoDenegado
from .comun import contar_por_estado

router = Router(tags=["Panel y reportes"])


def _pct_invalido(pct_min, pct_max):
    """Error si el rango de avance (%) está al revés; None si está bien."""
    if pct_min is not None and pct_max is not None and pct_min > pct_max:
        return {"message": "El avance mínimo no puede ser mayor que el máximo."}


def _trimestre(fecha) -> tuple:
    """(año, trimestre 1-4) de una fecha."""
    return fecha.year, (fecha.month - 1) // 3 + 1


# ==============================================================================
# GRÁFICOS DEL PANEL
# ==============================================================================
@router.get("/cotizaciones/progreso/", response={200: List[ProgresoObraSchema], 400: MessageSchema}, auth=AuthBearer())
def progreso_obras(request, buscar: Optional[str] = Query(None, max_length=60), pct_min: Optional[int] = Query(None, ge=0, le=100),
                   pct_max: Optional[int] = Query(None, ge=0, le=100)):
    """Avance físico de cada obra en ejecución (cotizaciones aceptadas), para el gráfico del panel.
    Filtros opcionales: buscar (cliente o código) y rango de avance pct_min..pct_max (ambos incluidos)."""
    if error := _pct_invalido(pct_min, pct_max):
        return 400, error
    vigencia.purgar_si_toca()
    obras = ObraEjecucion.objects.select_related("cotizacion").filter(cotizacion__estado="ACEPTADA").order_by("id")
    if buscar and buscar.strip():
        obras = obras.filter(Q(cotizacion__cliente_nombre__icontains=buscar.strip()) | Q(cotizacion__codigo_cotizacion__icontains=buscar.strip()))
    if pct_min is not None:
        obras = obras.filter(porcentaje_avance_real__gte=pct_min)
    if pct_max is not None:
        obras = obras.filter(porcentaje_avance_real__lte=pct_max)
    return [{"id": o.cotizacion_id, "codigo_cotizacion": o.cotizacion.codigo_cotizacion,
             "cliente_nombre": o.cotizacion.cliente_nombre, "avance": o.porcentaje_avance_real} for o in obras]


@router.get("/cotizaciones/estadisticas/", response={200: EstadisticasSchema, 400: MessageSchema}, auth=AuthBearer())
def estadisticas_panel(request, anio: Optional[int] = None, buscar: Optional[str] = Query(None, max_length=60)):
    """Cifras del panel principal: proyectos por estado y, en los últimos 4 trimestres (o T1..T4 de `anio`), cuántos se cotizaron,
    cuántos se terminaron y cuánta ganancia suman las cotizaciones creadas en cada uno. Un proyecto se da por terminado en la fecha de su
    último pago. `buscar` limita todo a las cotizaciones cuyo cliente o código lo contengan."""
    vigencia.purgar_si_toca()
    hoy = timezone.localdate()
    if anio is not None and not 2000 <= anio <= hoy.year + 1:
        return 400, {"message": f"El año debe estar entre 2000 y {hoy.year + 1}."}
    if anio is not None:
        ventana = [(anio, t) for t in (1, 2, 3, 4)]
    else:
        año, trim = _trimestre(hoy)
        ventana = []  # los 4 trimestres que terminan en el actual, del más antiguo al más reciente
        for _ in range(4):
            ventana.append((año, trim))
            año, trim = (año, trim - 1) if trim > 1 else (año - 1, 4)
        ventana.reverse()
    filas = {t: {"clave": f"{t[0]}-T{t[1]}", "etiqueta": f"T{t[1]} {t[0]}", "creados": 0, "terminados": 0,
                 "ganancia_cotizadas": 0, "ganancia_ejecucion": 0, "ganancia_terminadas": 0} for t in ventana}
    clave_ganancia = {"BORRADOR": "ganancia_cotizadas", "ACEPTADA": "ganancia_ejecucion", "FINALIZADA": "ganancia_terminadas"}
    cotizaciones = Cotizacion.objects.all()
    if buscar and buscar.strip():
        cotizaciones = cotizaciones.filter(Q(cliente_nombre__icontains=buscar.strip()) | Q(codigo_cotizacion__icontains=buscar.strip()))
    conteo = contar_por_estado(cotizaciones)  # una consulta, sin traer filas

    # Solo se leen las cotizaciones de la ventana: [primer día del trimestre más antiguo, primer día del siguiente al último).
    (a0, t0), (a1, t1) = ventana[0], ventana[-1]
    inicio = timezone.make_aware(datetime(a0, 3 * t0 - 2, 1))
    fin = timezone.make_aware(datetime(a1 + 1, 1, 1) if t1 == 4 else datetime(a1, 3 * t1 + 1, 1))

    # Ganancia por trimestre de creación. Se calcula en Python con calculo.ganancia_neta (la misma cuenta que la ficha y los
    # reportes: sin IVA, una pérdida resta) para no duplicar la fórmula en SQL; son solo las filas de 4 trimestres.
    # Todo campo que lea ganancia_neta debe estar aquí: uno diferido se pide con una consulta por fila (N+1).
    campos = ("estado", "fecha_creacion", "costo_total", "costo_materiales", "costo_mano_obra", "costo_flete", "costo_nivelacion", "iva_pct")
    for c in cotizaciones.filter(fecha_creacion__gte=inicio, fecha_creacion__lt=fin).only(*campos):
        creada = _trimestre(timezone.localtime(c.fecha_creacion).date())
        if creada in filas:
            filas[creada]["creados"] += 1
            filas[creada][clave_ganancia[c.estado]] += calculo.ganancia_neta(c)

    # Terminadas por trimestre de cierre (fecha del último pago; sin pagos con fecha, la de creación). La fecha sale de SQL.
    terminadas = (cotizaciones.filter(estado="FINALIZADA").annotate(cierre=Max("hitos_pago__fecha_pago"))
                  .filter(Q(cierre__gte=inicio.date(), cierre__lt=fin.date())
                          | Q(cierre__isnull=True, fecha_creacion__gte=inicio, fecha_creacion__lt=fin))
                  .values_list("cierre", "fecha_creacion"))
    for cierre, creada in terminadas:
        t = _trimestre(cierre or timezone.localtime(creada).date())
        if t in filas:
            filas[t]["terminados"] += 1
    return {"cotizados": conteo["BORRADOR"], "en_ejecucion": conteo["ACEPTADA"], "terminados": conteo["FINALIZADA"],
            "trimestres": [filas[t] for t in ventana]}


@router.get("/dashboard/analisis/", response={200: dict, 400: MessageSchema}, auth=AuthBearer())
def dashboard_analisis(request, desde: Optional[date] = None, hasta: Optional[date] = None, estado: Optional[str] = None,
                       buscar: Optional[str] = Query(None, max_length=60), pct_min: Optional[int] = Query(None, ge=0, le=100),
                       pct_max: Optional[int] = Query(None, ge=0, le=100)):
    """Indicadores (con su fórmula y la pregunta de negocio que responden) y series para los gráficos, con filtros de fecha, estado,
    texto (cliente o código) y avance de obra (%)."""
    if estado and estado not in reportes.ESTADOS:
        return 400, {"message": "Estado no válido."}
    if desde and hasta and desde > hasta:
        return 400, {"message": "La fecha «desde» no puede ser posterior a «hasta»."}
    if error := _pct_invalido(pct_min, pct_max):
        return 400, error
    vigencia.purgar_si_toca()
    return 200, analisis.analisis(desde, hasta, estado or None, (buscar or "").strip() or None, pct_min, pct_max)


# ==============================================================================
# REPORTES (en pantalla o para descargar)
# ==============================================================================
def _json_reporte(r, pagina, por_pagina):
    """El reporte como JSON para la pantalla (fechas en ISO y montos como número)."""
    def valor(v):
        return v.isoformat() if isinstance(v, date) else (float(v) if isinstance(v, Decimal) else v)
    return {"titulo": r.titulo, "columnas": [{"clave": c, "titulo": t, "tipo": tipo} for c, t, tipo in r.columnas],
            "filas": [[valor(v) for v in f] for f in r.filas], "totales": {k: valor(v) for k, v in r.totales.items()},
            "filtros": r.filtros, "total_filas": r.total_filas, "pagina": pagina, "por_pagina": por_pagina}


@router.get("/reportes/{tipo}/", response={200: dict, 400: MessageSchema, 404: MessageSchema}, auth=AuthBearer(), throttle=[AuthRutaThrottle("30/m")])
def reporte(request, tipo: str, formato: str = "json", desde: Optional[date] = None, hasta: Optional[date] = None, estado: Optional[str] = None,
            buscar: Optional[str] = Query(None, max_length=60), pagina: int = 1, por_pagina: int = Query(25, ge=1, le=100)):
    """Reporte operativo, gerencial o por período, en pantalla (json, paginado) o para descargar (csv, xlsx, pdf) con los mismos
    filtros. El gerencial muestra ganancias y es solo Admin. Cada descarga queda registrada en la auditoría con quién la pidió."""
    if tipo not in reportes.TIPOS:
        return 404, {"message": "Reporte no encontrado."}
    if tipo in reportes.SOLO_ADMIN and not permisos.permitido(request.auth, "reporte_gerencial"):
        raise PermisoDenegado("Su rol (Operador) no puede ver este reporte.")
    if formato not in reportes.FORMATOS:
        return 400, {"message": "Formato no válido. Use json, csv, xlsx o pdf."}
    if estado and estado not in reportes.ESTADOS:
        return 400, {"message": "Estado no válido."}
    if desde and hasta and desde > hasta:
        return 400, {"message": "La fecha «desde» no puede ser posterior a «hasta»."}
    vigencia.purgar_si_toca()
    exportar = formato != "json"
    r = reportes.CONSTRUCTORES[tipo](desde=desde, hasta=hasta, estado=estado, buscar=(buscar or "").strip() or None,
                                     pagina=None if exportar else max(1, pagina), por_pagina=por_pagina)
    if not exportar:
        return 200, _json_reporte(r, max(1, pagina), por_pagina)
    generar, mime, extension = reportes.EXPORTADORES[formato]
    RegistroAuditoria.objects.create(usuario=request.auth, usuario_nombre=request.auth.nombre_completo, accion="EXPORTAR", entidad=f"Reporte {tipo}",
                                     entidad_id=0, detalle=f"{formato.upper()}; {'; '.join(r.filtros)}"[:255])
    respuesta = HttpResponse(generar(r), content_type=mime)
    respuesta["Content-Disposition"] = f'attachment; filename="reporte-{tipo}-{timezone.localdate():%Y%m%d}.{extension}"'
    respuesta["Cache-Control"] = "no-store"
    return respuesta
