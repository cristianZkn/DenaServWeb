"""Cotizaciones (proyectos): listado, creación, cálculo, edición con reajuste del monto, ficha pública y desglose."""
import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import List, Optional

from django.db import transaction
from django.db.models import Q
from ninja import Query, Router

from ..dominio import calculo, reglas
from ..models import (CambioCotizacion, Cotizacion, DetalleCotizacionInsumo, DetalleRegistro, HitoPago, ManoObraLinea, ObraEjecucion,
                      TrasladoCotizacion)
from ..schemas import (CalculoInSchema, CambioCotizacionSchema, CotizacionDetalladaSchema, CotizacionEditSchema, CotizacionesPaginaSchema,
                       CotizacionEstadoUpdateSchema, CotizacionInSchema, CotizacionPublicaSchema, CotizacionSchema, DetalleCotizacionInsumoInSchema,
                       DetalleCotizacionInsumoSchema, ManoObraInSchema, MaterialAdicionalInSchema, MessageSchema, NivelacionInSchema,
                       TrasladoInSchema)
from ..seguridad import permisos
from ..seguridad.limites import AuthRutaThrottle
from ..servicios import resumen, vigencia
from ..servicios.cotizador import calcular_desde_catalogo
from .autenticacion import AuthBearer, AuthPermiso
from .comun import ESTADOS_LISTADO, contar_por_estado, mensaje_error, servicio_pagos

router = Router(tags=["Cotizaciones"])

# Campos que, al editarlos, obligan a recalcular el valor del proyecto
_CAMPOS_PRECIO = {"superficie_m2", "distancia_flete_km", "base_terreno_id", "revestimiento_id",
                  "m2_vigas_vista", "ganancia_m2", "radier_m2", "ajuste_monto",
                  "n_trabajadores", "dias_obra", "lleva_radier", "tarifa_radier_m2", "precio_litro", "tarifas_personalizadas"}
# Campos numéricos que se guardan como Decimal (llegan como float)
_CAMPOS_DECIMAL = {"superficie_m2", "distancia_flete_km", "m2_vigas_vista", "ganancia_m2", "radier_m2", "ajuste_monto",
                   "tarifa_radier_m2", "precio_litro"}


def _con_detalle(qs):
    """La cotización con todo lo que muestra su ficha, en pocas consultas."""
    return qs.select_related(
        "base_terreno__proveedor", "revestimiento__proveedor", "usuario"
    ).prefetch_related(
        "hitos_pago", "detalles_insumo__catalogo_tipo__proveedor", "obras_ejecucion"
    )


def _bloquear_cotizacion(cotizacion_id):
    """La cotización con su fila y la de sus hitos bloqueadas hasta terminar la transacción (mismo orden que los pagos): evita ediciones simultáneas."""
    cot = Cotizacion.objects.select_for_update().filter(id=cotizacion_id).first()
    if cot:
        list(HitoPago.objects.select_for_update().filter(cotizacion_id=cotizacion_id))
    return cot


# ==============================================================================
# LISTADO, CREACIÓN Y CÁLCULO
# ==============================================================================
@router.get("/cotizaciones/", response={200: CotizacionesPaginaSchema, 400: MessageSchema}, auth=AuthBearer())
def listar_cotizaciones(request, buscar: Optional[str] = Query(None, max_length=60), estado: Optional[str] = None,
                        desde: Optional[datetime] = None, hasta: Optional[datetime] = None,
                        pagina: int = Query(1, ge=1, le=100_000), por_pagina: int = Query(10, ge=1, le=100)):
    """Listado de proyectos, del más nuevo al más antiguo, paginado en el servidor.

    - `desde` / `hasta`: instantes con zona horaria (el navegador manda el inicio de su día local); `hasta` no se incluye.
    - `buscar`: cliente, código, dirección, teléfono o RUN.
    - `estado`: BORRADOR, ACEPTADA o FINALIZADA (sin él, todos).
    """
    if estado and estado not in ESTADOS_LISTADO:
        return 400, {"message": "Estado no válido. Use BORRADOR, ACEPTADA o FINALIZADA."}
    vigencia.purgar_si_toca()  # respaldo: normalmente ya lo hizo el mantenimiento programado
    todas = Cotizacion.objects.all()
    periodo = todas
    if desde:
        periodo = periodo.filter(fecha_creacion__gte=desde)
    if hasta:
        periodo = periodo.filter(fecha_creacion__lt=hasta)
    filtradas = periodo
    if buscar and buscar.strip():
        b = buscar.strip()
        filtradas = filtradas.filter(Q(cliente_nombre__icontains=b) | Q(codigo_cotizacion__icontains=b) | Q(direccion_terreno__icontains=b)
                                     | Q(cliente_telefono__icontains=b) | Q(cliente_rut__icontains=b))
    if estado:
        filtradas = filtradas.filter(estado=estado)
    total = filtradas.count()
    pagina = min(pagina, max(1, -(-total // por_pagina)))  # una página fuera de rango muestra la última
    inicio = (pagina - 1) * por_pagina
    items = (filtradas.select_related("base_terreno__proveedor", "revestimiento__proveedor", "usuario")
             .order_by("-fecha_creacion", "-id")[inicio:inicio + por_pagina])
    return 200, {"items": list(items), "total": total, "pagina": pagina, "por_pagina": por_pagina,
                 "conteos": contar_por_estado(periodo), "resumen": contar_por_estado(todas)}


@router.post("/cotizaciones/", response={200: CotizacionSchema, 400: MessageSchema}, auth=AuthBearer())
def crear_cotizacion(request, data: CotizacionInSchema):
    """Crea la cotización con su lista de materiales, mano de obra, traslados, hitos de pago 40/30/30 y ficha de obra.
    El estado nunca se elige: toda cotización nueva queda «Cotizado» y cambia sola con los pagos."""
    try:
        with transaction.atomic():
            codigo = f"COT-{datetime.now().strftime('%Y%m')}-{uuid.uuid4().hex[:10].upper()}"

            # El backend recalcula todo: no se confía en los montos enviados por el cliente.
            r = calcular_desde_catalogo(CalculoInSchema(
                superficie_m2=data.superficie_m2, distancia_km=data.distancia_flete_km,
                base_terreno_id=data.base_terreno_id, revestimiento_id=data.revestimiento_id,
                ganancia_m2=data.ganancia_m2, m2_vigas_vista=data.m2_vigas_vista,
                tipo_proyecto=data.tipo_proyecto, radier_m2=data.radier_m2, materiales=data.materiales,
                maestros=data.maestros, modo_lista=data.modo_lista, modo_tarifas=data.modo_tarifas,
                n_trabajadores=data.n_trabajadores, dias_obra=data.dias_obra, lleva_radier=data.lleva_radier,
                tarifa_radier_m2=data.tarifa_radier_m2, precio_litro=data.precio_litro, traslados=data.traslados))

            vigentes = calculo.vigentes()
            cotizacion = Cotizacion.objects.create(
                codigo_cotizacion=codigo,
                cliente_nombre=data.cliente_nombre,
                cliente_telefono=data.cliente_telefono,
                cliente_rut=data.cliente_rut,
                direccion_terreno=data.direccion_terreno,
                superficie_m2=data.superficie_m2,
                distancia_flete_km=data.distancia_flete_km,
                base_terreno_id=data.base_terreno_id,
                revestimiento_id=data.revestimiento_id,
                costo_materiales=r["costo_materiales_total"],
                costo_mano_obra=r["costo_mano_obra"],
                costo_flete=r["costo_flete"],
                costo_total=r["total"],
                estado="BORRADOR",
                tipo_proyecto=data.tipo_proyecto,
                ganancia_m2=data.ganancia_m2 if data.ganancia_m2 is not None else vigentes["ganancia_m2"],
                iva_pct=vigentes["iva_pct"],
                m2_vigas_vista=data.m2_vigas_vista,
                radier_m2=data.radier_m2 if data.radier_m2 is not None else vigentes["radier_m2"],
                modo_lista=data.modo_lista,
                modo_tarifas=data.modo_tarifas,
                n_trabajadores=data.n_trabajadores,
                dias_obra=data.dias_obra,
                lleva_radier=data.lleva_radier or data.tipo_proyecto == "SOLO_RADIER",
                tarifa_radier_m2=data.tarifa_radier_m2 if data.tarifa_radier_m2 is not None else vigentes["mo_radier_m2"],
                precio_litro=data.precio_litro if data.precio_litro is not None else vigentes["precio_litro"],
                tarifas_personalizadas=data.tarifas_personalizadas,
                usuario=request.auth
            )

            # Detalle del cálculo: traslados, insumos por rendimiento, maestros y materiales de la lista
            TrasladoCotizacion.objects.bulk_create([
                TrasladoCotizacion(cotizacion=cotizacion, tipo=l["tipo"], combustible=l["combustible"], dias=l["dias"], precio_litro=l["precio_litro"])
                for l in r["traslado"].get("lineas", [])] if isinstance(r.get("traslado"), dict) else [])
            DetalleCotizacionInsumo.objects.bulk_create([
                DetalleCotizacionInsumo(cotizacion=cotizacion, catalogo_tipo_id=i["id"], etapa_obra=i["etapa"],
                                        cantidad_calculada=i["cantidad"], subtotal_costo=i["subtotal"])
                for i in r["insumos"]])
            ManoObraLinea.objects.bulk_create([
                ManoObraLinea(cotizacion=cotizacion, cantidad=l["cantidad"], cobro=l["cobro"])
                for l in r.get("mano_obra_lineas", [])])
            DetalleCotizacionInsumo.objects.bulk_create([
                DetalleCotizacionInsumo(cotizacion=cotizacion, catalogo_tipo_id=i["id"], etapa_obra=i["etapa"],
                                        cantidad_calculada=i["cantidad"], subtotal_costo=i["subtotal"], es_adicional=True,
                                        mano_obra_m2=i.get("mano_obra_m2") or 0)
                for i in r.get("adicionales", [])])

            # Hitos 40/30/30 en Decimal; el último absorbe el redondeo.
            for fase, pct, monto in calculo.hitos(r["total"]):
                HitoPago.objects.create(
                    cotizacion=cotizacion, fase=fase, porcentaje=pct, monto_pago=monto, estado="PENDIENTE"
                )

            # Ficha de seguimiento de la obra, en 0 %
            ObraEjecucion.objects.create(
                cotizacion=cotizacion,
                porcentaje_avance_real=0.00,
                fecha_ultima_actualizacion=date.today(),
                observaciones="Obra creada a partir de cotización inicial."
            )

            return 200, cotizacion
    except Exception as e:
        return 400, {"message": mensaje_error(e)}


@router.post("/cotizaciones/calcular", response={200: dict, 400: MessageSchema}, auth=AuthBearer())
def calcular_cotizacion(request, data: CalculoInSchema):
    """Calcula el valor del proyecto sin guardarlo (vista previa del cotizador)."""
    try:
        return 200, calcular_desde_catalogo(data)
    except (ValueError, ArithmeticError) as e:
        return 400, {"message": mensaje_error(e)}


# ==============================================================================
# UNA COTIZACIÓN: ficha, resumen, eliminación, estado, nivelación y edición
# ==============================================================================
@router.get("/cotizaciones/{cotizacion_id}/", response={200: CotizacionDetalladaSchema, 404: MessageSchema}, auth=AuthBearer())
def obtener_cotizacion_detalle(request, cotizacion_id: int):
    """Ficha completa de la cotización para el panel."""
    cotizacion = _con_detalle(Cotizacion.objects).filter(id=cotizacion_id).first()
    return (200, cotizacion) if cotizacion else (404, {"message": "Cotización no encontrada"})


@router.post("/cotizaciones/{cotizacion_id}/resumen/", response={200: dict, 400: MessageSchema, 404: MessageSchema}, auth=AuthBearer(), throttle=[AuthRutaThrottle("10/m")])
def resumir_cotizacion(request, cotizacion_id: int, para: str = "interno"):
    """Resumen del proyecto para la empresa (para=interno) o para enviar al cliente (para=cliente)."""
    if para not in ("interno", "cliente"):
        return 400, {"message": "Use para=interno o para=cliente."}
    cot = Cotizacion.objects.filter(id=cotizacion_id).first()
    return (200, resumen.resumir(cot, para)) if cot else (404, {"message": "Cotización no encontrada"})


@router.delete("/cotizaciones/{cotizacion_id}/", response={200: MessageSchema, 404: MessageSchema, 409: MessageSchema}, auth=AuthPermiso("eliminar_proyectos"))
def eliminar_cotizacion(request, cotizacion_id: int):
    """Cancela la cotización u obra con todo lo asociado (avance, lista, historial).

    El Admin puede eliminar cualquiera. El Operador necesita el permiso «eliminar_proyectos», y si hay pagos registrados
    además «eliminar_proyectos_con_pagos»: un proyecto con abonos es respaldo contable. Los proyectos del portafolio se conservan.
    """
    with transaction.atomic():
        if not Cotizacion.objects.select_for_update().filter(id=cotizacion_id).exists():
            return 404, {"message": "Cotización no encontrada"}
        if not permisos.permitido(request.auth, "eliminar_proyectos_con_pagos"):
            con_pagos = (
                DetalleRegistro.objects.filter(hito__cotizacion_id=cotizacion_id).exists()
                or HitoPago.objects.filter(cotizacion_id=cotizacion_id, monto_abonado__gt=0).exists()
            )
            if con_pagos:
                return 409, {"message": "Un proyecto con pagos registrados solo puede eliminarlo quien tenga ese permiso."}
        Cotizacion.objects.filter(id=cotizacion_id).delete()
    return 200, {"message": "Cotización eliminada"}


@router.patch("/cotizaciones/{cotizacion_id}/estado", response={200: CotizacionSchema, 404: MessageSchema, 400: MessageSchema, 409: MessageSchema}, auth=AuthBearer())
def actualizar_estado_cotizacion(request, cotizacion_id: int, data: CotizacionEstadoUpdateSchema):
    """El estado depende de los pagos: solo se acepta el que ya corresponde. Se mantiene para no romper clientes antiguos."""
    if data.estado not in ESTADOS_LISTADO:
        return 400, {"message": "Estado no válido. Use BORRADOR, ACEPTADA o FINALIZADA."}
    cotizacion = Cotizacion.objects.filter(id=cotizacion_id).first()
    if not cotizacion:
        return 404, {"message": "Cotización no encontrada"}
    esperado = reglas.estado_segun_pagos(list(cotizacion.hitos_pago.all()))
    if data.estado != esperado:
        return 409, {"message": f"El estado no se cambia a mano: se actualiza solo con los pagos. Este proyecto está «{reglas.ETIQUETA_ESTADO[esperado]}»."}
    return 200, cotizacion


@router.post("/cotizaciones/{cotizacion_id}/nivelacion", response={200: dict, 404: MessageSchema, 409: MessageSchema}, auth=AuthBearer())
def definir_nivelacion(request, cotizacion_id: int, data: NivelacionInSchema):
    """Tras la visita al terreno: cubica el estabilizado y, si lo pone la empresa, lo suma al valor ya informado."""
    with transaction.atomic():
        return _definir_nivelacion(cotizacion_id, data)


def _definir_nivelacion(cotizacion_id, data):
    """Calcula la nivelación; con `aplicar` reparte la diferencia en los hitos pendientes y la guarda."""
    cot = _bloquear_cotizacion(cotizacion_id)
    if not cot:
        return 404, {"message": "Cotización no encontrada"}
    n = calculo.nivelacion(data.superficie_m2 or cot.superficie_m2, data.espesor_cm, data.arido_empresa)
    delta = n["costo"] - cot.costo_nivelacion
    resultado = {"m3": n["m3"], "costo": n["costo"], "modalidad": n["modalidad"], "total_nuevo": cot.costo_total + delta}
    if not data.aplicar:
        return 200, resultado
    with transaction.atomic():
        error = servicio_pagos.repartir_en_hitos(cot, delta)
        if error:
            return 409, {"message": error}
        cot.nivelacion_modalidad, cot.nivelacion_m3, cot.costo_nivelacion = n["modalidad"], n["m3"], n["costo"]
        cot.costo_total += delta
        cot.save(update_fields=["nivelacion_modalidad", "nivelacion_m3", "costo_nivelacion", "costo_total"])
        servicio_pagos.reconciliar(cot)
    return 200, resultado


@router.patch("/cotizaciones/{cotizacion_id}/", response={200: dict, 400: MessageSchema, 404: MessageSchema, 409: MessageSchema}, auth=AuthBearer())
def editar_cotizacion(request, cotizacion_id: int, data: CotizacionEditSchema):
    """Edita una cotización ya emitida y reajusta el monto total. La diferencia se reparte entre los hitos pendientes
    y queda registrada (con motivo) en el historial de cambios."""
    with transaction.atomic():
        return _editar_cotizacion(request, cotizacion_id, data)


def _editar_cotizacion(request, cotizacion_id, data):
    """Sin `aplicar` solo devuelve la vista previa (total nuevo y causas de la diferencia); con `aplicar` lo guarda."""
    cot = _bloquear_cotizacion(cotizacion_id)
    if not cot:
        return 404, {"message": "Cotización no encontrada"}
    cambios = data.dict(exclude_unset=True)
    aplicar, motivo = cambios.pop("aplicar", False), (cambios.pop("motivo", None) or "").strip()
    for k, v in cambios.items():
        setattr(cot, k, Decimal(str(v)) if k in _CAMPOS_DECIMAL and v is not None else v)
    if {"m2_vigas_vista", "superficie_m2"} & cambios.keys() and cot.m2_vigas_vista > cot.superficie_m2:
        return 400, {"message": "Los m² con vigas a la vista no pueden superar la superficie del proyecto."}

    total_anterior = Cotizacion.objects.get(id=cotizacion_id).costo_total
    nuevo_total = cot.costo_total
    if _CAMPOS_PRECIO & cambios.keys():
        # Se recalcula con los datos guardados de la cotización y los precios actuales del catálogo
        try:
            r = calcular_desde_catalogo(CalculoInSchema(
                superficie_m2=float(cot.superficie_m2), distancia_km=float(cot.distancia_flete_km),
                base_terreno_id=cot.base_terreno_id, revestimiento_id=cot.revestimiento_id,
                ganancia_m2=float(cot.ganancia_m2), m2_vigas_vista=float(cot.m2_vigas_vista),
                tipo_proyecto=cot.tipo_proyecto, radier_m2=float(cot.radier_m2),
                materiales=[MaterialAdicionalInSchema(catalogo_id=d.catalogo_tipo_id, cantidad=float(d.cantidad_calculada),
                                                      mano_obra_m2=float(d.mano_obra_m2))   # se mantiene la tarifa con la que se cotizó
                            for d in cot.detalles_insumo.filter(es_adicional=True)],
                maestros=[ManoObraInSchema(cantidad=l.cantidad, cobro=float(l.cobro)) for l in cot.mano_obra.all()],
                modo_lista=cot.modo_lista, modo_tarifas=cot.modo_tarifas, n_trabajadores=cot.n_trabajadores,
                dias_obra=cot.dias_obra, lleva_radier=cot.lleva_radier,
                tarifa_radier_m2=float(cot.tarifa_radier_m2), precio_litro=float(cot.precio_litro),
                tarifas_personalizadas=cot.tarifas_personalizadas,
                traslados=[TrasladoInSchema(tipo=x.tipo, combustible=x.combustible, dias=x.dias, precio_litro=float(x.precio_litro))
                           for x in cot.traslados.all()]))
        except (ValueError, ArithmeticError) as e:
            return 400, {"message": mensaje_error(e)}
        d_mat = Decimal(str(r["costo_materiales_total"])) - cot.costo_materiales
        d_mo = Decimal(str(r["costo_mano_obra"])) - cot.costo_mano_obra
        d_flete = Decimal(str(r["costo_flete"])) - cot.costo_flete
        d_ajuste = cot.ajuste_monto - Cotizacion.objects.values_list("ajuste_monto", flat=True).get(id=cotizacion_id)
        cot.costo_materiales, cot.costo_mano_obra, cot.costo_flete = (
            r["costo_materiales_total"], r["costo_mano_obra"], r["costo_flete"])
        nuevo_total = r["total"] + cot.costo_nivelacion + cot.ajuste_monto
        # Explica de dónde sale la diferencia, para que el usuario la entienda antes de aplicarla
        causas = [("Materiales: precios actuales del catálogo o cantidades distintas", d_mat),
                  ("Mano de obra: tarifas o cobros distintos", d_mo),
                  ("Traslado: distancia, combustible o tarifas distintas", d_flete),
                  ("Ajuste manual ingresado", d_ajuste)]
        otros = (nuevo_total - total_anterior) - sum(v for _, v in causas)
        causas.append(("Ganancia, IVA y otros cargos recalculados", otros))
        causas = [{"concepto": c, "diferencia": v} for c, v in causas if abs(v) >= 1]
    else:
        causas = []
    if nuevo_total < 0:
        return 400, {"message": "El descuento es mayor que el valor del proyecto: el total no puede quedar bajo $0."}
    delta = nuevo_total - total_anterior
    resultado = {"total_anterior": total_anterior, "total_nuevo": nuevo_total, "diferencia": delta, "causas": causas}
    if not aplicar:
        return 200, resultado
    if delta and not motivo:
        return 400, {"message": "Indique el motivo del reajuste del monto."}
    with transaction.atomic():
        error = servicio_pagos.repartir_en_hitos(cot, delta)
        if error:
            return 409, {"message": error}
        cot.costo_total = nuevo_total
        cot.save()
        servicio_pagos.reconciliar(cot)
        if delta:
            CambioCotizacion.objects.create(cotizacion=cot, usuario=request.auth, total_anterior=total_anterior,
                                            total_nuevo=nuevo_total, motivo=motivo[:255])
    return 200, resultado


@router.get("/cotizaciones/{cotizacion_id}/cambios/", response=List[CambioCotizacionSchema], auth=AuthBearer())
def historial_cambios(request, cotizacion_id: int):
    """Historial de reajustes del monto, con quién lo hizo y por qué."""
    return [{"id": c.id, "fecha": c.fecha, "usuario": c.usuario.nombre_completo, "total_anterior": c.total_anterior,
             "total_nuevo": c.total_nuevo, "motivo": c.motivo}
            for c in CambioCotizacion.objects.select_related("usuario").filter(cotizacion_id=cotizacion_id)]


@router.get("/cotizaciones/public/{token}", response={200: CotizacionPublicaSchema, 404: MessageSchema})
def obtener_cotizacion_publica(request, token: uuid.UUID):
    """Ficha que ve el cliente con su enlace privado (sin sesión)."""
    cotizacion = _con_detalle(Cotizacion.objects).filter(token_publico=token).first()
    return (200, cotizacion) if cotizacion else (404, {"message": "Cotización no encontrada"})


@router.post("/cotizaciones/{cotizacion_id}/insumos/", response={200: DetalleCotizacionInsumoSchema, 404: MessageSchema, 400: MessageSchema}, auth=AuthBearer())
def agregar_insumo_cotizacion(request, cotizacion_id: int, data: DetalleCotizacionInsumoInSchema):
    """Agrega una línea de material a la cotización."""
    try:
        cotizacion = Cotizacion.objects.get(id=cotizacion_id)
        detalle = DetalleCotizacionInsumo.objects.create(
            cotizacion=cotizacion,
            catalogo_tipo_id=data.catalogo_tipo_id,
            etapa_obra=data.etapa_obra,
            cantidad_calculada=data.cantidad_calculada,
            subtotal_costo=data.subtotal_costo
        )
        return 200, detalle
    except Cotizacion.DoesNotExist:
        return 404, {"message": "Cotización no encontrada"}
    except Exception as e:
        return 400, {"message": mensaje_error(e)}


@router.get("/cotizaciones/{cotizacion_id}/desglose/", response={200: dict, 404: MessageSchema}, auth=AuthBearer())
def desglose_cotizacion(request, cotizacion_id: int):
    """Detalle completo para la ficha de la empresa: todos los materiales con su cantidad, la mano de obra, el traslado y la ganancia."""
    cot = Cotizacion.objects.filter(id=cotizacion_id).first()
    if not cot:
        return 404, {"message": "Cotización no encontrada"}
    detalles = list(cot.detalles_insumo.select_related("catalogo_tipo__proveedor").order_by("etapa_obra", "id"))
    materiales = [{
        "nombre": d.catalogo_tipo.nombre, "categoria": d.catalogo_tipo.categoria, "unidad": d.catalogo_tipo.unidad_medida,
        "proveedor": d.catalogo_tipo.proveedor.razon_social if d.catalogo_tipo.proveedor else None,
        "cantidad": float(d.cantidad_calculada), "subtotal": float(d.subtotal_costo), "de_la_lista": d.es_adicional,
    } for d in detalles]
    mano_obra, traslado = [], None
    tarifas = {**calculo.vigentes(), **{k: Decimal(str(v)) for k, v in cot.tarifas_personalizadas.items()}}  # las de esta cotización mandan
    if cot.modo_tarifas:
        # Mano de obra por tarifas: una línea por concepto (m², trabajadores, subtotal)
        adicionales = [{"nombre": d.catalogo_tipo.nombre, "cantidad": d.cantidad_calculada, "mano_obra_m2": d.mano_obra_m2}
                       for d in detalles if d.es_adicional]
        lineas = calculo.lineas_mano_obra_tarifas(cot.superficie_m2, cot.n_trabajadores, cot.m2_vigas_vista, cot.tipo_proyecto,
                                                  adicionales, cot.lleva_radier, cot.tarifa_radier_m2, tarifas)
        mano_obra = [{"concepto": l["concepto"], "m2": float(l["m2"]), "tarifa": float(l["tarifa"]),
                      "trabajadores": l["trabajadores"], "subtotal": float(l["subtotal"])} for l in lineas]
        dias = cot.dias_obra + (int(tarifas["dias_fabricacion_radier"]) if cot.lleva_radier else 0)
        tr = calculo.traslado_combustible(cot.distancia_flete_km, dias, cot.precio_litro, tarifas["km_por_litro"])
        traslado = {"km": float(tr["km"]), "dias": tr["dias"], "litros": float(tr["litros"]),
                    "precio_litro": float(tr["precio_litro"]), "costo": float(tr["costo"])}
    else:
        # Mano de obra por maestros: una línea por cada grupo de maestros con su cobro
        mano_obra = [{"concepto": "Mano de obra", "trabajadores": l.cantidad, "tarifa": float(l.cobro), "subtotal": float(l.cantidad * l.cobro)}
                     for l in cot.mano_obra.all()]
    if cot.traslados.exists():  # tres traslados, cada uno con su combustible y sus días
        res = calculo.traslados_combustible(cot.distancia_flete_km, [{"tipo": x.tipo, "combustible": x.combustible, "dias": x.dias,
                                            "precio_litro": x.precio_litro} for x in cot.traslados.all()], tarifas["km_por_litro"],
                                            int(tarifas["dias_fabricacion_radier"]) if cot.lleva_radier else 0)
        traslado = {"km": float(res["km"]), "costo": float(res["costo"]),
                    "lineas": [{k: (float(v) if isinstance(v, Decimal) else v) for k, v in l.items()} for l in res["lineas"]]}
    total = float(cot.costo_total)
    pv = calculo.precio_venta(cot.costo_total, cot.iva_pct)  # con el IVA con que se emitió la cotización
    return 200, {
        "materiales": materiales, "mano_obra": mano_obra, "traslado": traslado,
        "costo_materiales": float(cot.costo_materiales), "costo_mano_obra": float(cot.costo_mano_obra),
        "costo_flete": float(cot.costo_flete), "costo_nivelacion": float(cot.costo_nivelacion),
        "ganancia": calculo.ganancia_neta(cot), "neto": float(pv["neto"]), "iva": float(pv["iva"]), "total": total,
        "iva_pct": float(cot.iva_pct),
        "n_trabajadores": cot.n_trabajadores, "dias_obra": cot.dias_obra, "tipo_proyecto": cot.tipo_proyecto,
        "m2_vigas_vista": float(cot.m2_vigas_vista), "estado": cot.estado,
    }
