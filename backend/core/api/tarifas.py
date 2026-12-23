"""Tarifas del cálculo (valores que la empresa cambia sin tocar el código) y precio del combustible (CNE)."""
from datetime import datetime, timezone as tz
from decimal import Decimal
from typing import List

from ninja import Router

from ..dominio import calculo
from django.db import IntegrityError

from ..models import ArriendoCotizacion, PrecioCombustible, Tarifa, TipoArriendo
from ..schemas import MessageSchema, TarifaInSchema, TarifaSchema, TipoArriendoInSchema, TipoArriendoSchema
from ..seguridad import auditoria
from ..seguridad.limites import AuthRutaThrottle
from ..servicios import combustibles, uf
from .autenticacion import AuthBearer, AuthPermiso
from .comun import mensaje_error

router = Router(tags=["Tarifas y combustible"])


# ==============================================================================
# TARIFAS DEL CÁLCULO
# ==============================================================================
def _tarifas_listadas():
    """Cada tarifa con su valor vigente, el de fábrica y si la empresa la cambió."""
    actuales = calculo.vigentes()
    return [{"clave": k, "grupo": g, "nombre": n, "unidad": u, "descripcion": d, "valor": float(actuales[k]),
             "valor_de_fabrica": float(calculo.DEFAULTS[k]), "modificada": actuales[k] != calculo.DEFAULTS[k]}
            for k, g, n, u, d in calculo.TARIFAS_META]


@router.get("/tarifas/", response=List[TarifaSchema], auth=AuthBearer())
def listar_tarifas(request):
    """Todas las tarifas del cálculo."""
    return _tarifas_listadas()


@router.put("/tarifas/{clave}", response={200: TarifaSchema, 400: MessageSchema, 404: MessageSchema}, auth=AuthPermiso("editar_tarifas"))
def cambiar_tarifa(request, clave: str, data: TarifaInSchema):
    """Nuevo valor de una tarifa: rige para las cotizaciones que se calculen desde ahora (las ya guardadas no cambian)."""
    if clave not in calculo.DEFAULTS:
        return 404, {"message": "Tarifa no encontrada"}
    if clave == "iva_pct" and data.valor > calculo.IVA_MAXIMO:
        return 400, {"message": f"El IVA debe estar entre 0 y {calculo.IVA_MAXIMO} %."}
    if clave in calculo.TARIFAS_POR_COTIZACION:  # mismos límites que una tarifa propia de la cotización (p. ej. km/L no puede ser 0: se divide por él)
        try:
            calculo.validar_tarifas_personalizadas({clave: data.valor})
        except ValueError as e:
            return 400, {"message": str(e)}
    Tarifa.objects.update_or_create(clave=clave, defaults={"valor": data.valor, "usuario": request.auth, "actualizado_en": datetime.now(tz.utc)})
    return 200, next(x for x in _tarifas_listadas() if x["clave"] == clave)


@router.delete("/tarifas/{clave}", response={200: TarifaSchema, 404: MessageSchema}, auth=AuthPermiso("editar_tarifas"))
def restablecer_tarifa(request, clave: str):
    """Vuelve al valor de fábrica."""
    if clave not in calculo.DEFAULTS:
        return 404, {"message": "Tarifa no encontrada"}
    Tarifa.objects.filter(clave=clave).delete()
    return 200, next(x for x in _tarifas_listadas() if x["clave"] == clave)


# ==============================================================================
# TIPOS DE ARRIENDO (compactadora, andamios…): valor por día por defecto de cada equipo
# ==============================================================================
@router.get("/arriendos/", response=List[TipoArriendoSchema], auth=AuthBearer())
def listar_arriendos(request):
    """Todos los tipos de arriendo, activos e inactivos."""
    return TipoArriendo.objects.all()


def _pesos(v):
    return f"${Decimal(str(v)):,.0f}".replace(",", ".")


def _guardar_arriendo(request, tipo, data):
    """Guarda el tipo de arriendo y lo anota en la auditoría; el nombre no se puede repetir (sin distinguir mayúsculas)."""
    if TipoArriendo.objects.filter(nombre__iexact=data.nombre).exclude(id=tipo.id).exists():
        return 400, {"message": f"Ya existe un arriendo llamado «{data.nombre}»."}
    nuevo = tipo.pk is None
    antes = (tipo.nombre, tipo.precio_dia, tipo.activo)
    tipo.nombre, tipo.precio_dia, tipo.activo = data.nombre, Decimal(str(data.precio_dia)), data.activo
    try:
        tipo.save()
    except IntegrityError:
        return 400, {"message": f"Ya existe un arriendo llamado «{data.nombre}»."}
    if nuevo:
        auditoria.registrar("CREAR", "TipoArriendo", f"{tipo.nombre}: {_pesos(tipo.precio_dia)} por día", usuario=request.auth, entidad_id=tipo.id)
    else:
        cambios = []
        if antes[0] != tipo.nombre:
            cambios.append(f"nombre «{antes[0]}» → «{tipo.nombre}»")
        if Decimal(antes[1]) != tipo.precio_dia:
            cambios.append(f"valor por día {_pesos(antes[1])} → {_pesos(tipo.precio_dia)}")
        if antes[2] != tipo.activo:
            cambios.append("activado" if tipo.activo else "desactivado")
        if cambios:
            auditoria.registrar("MODIFICAR", "TipoArriendo", f"{tipo.nombre}: {', '.join(cambios)}", usuario=request.auth, entidad_id=tipo.id)
    return 200, tipo


@router.post("/arriendos/", response={200: TipoArriendoSchema, 400: MessageSchema}, auth=AuthBearer())
def crear_arriendo(request, data: TipoArriendoInSchema):
    """Nuevo tipo de arriendo: queda disponible para todas las cotizaciones (se puede crear desde el cotizador)."""
    return _guardar_arriendo(request, TipoArriendo(), data)


@router.put("/arriendos/{tipo_id}", response={200: TipoArriendoSchema, 400: MessageSchema, 404: MessageSchema}, auth=AuthPermiso("editar_tarifas"))
def editar_arriendo(request, tipo_id: int, data: TipoArriendoInSchema):
    """Cambia el nombre, el valor por día o lo desactiva; las cotizaciones guardadas conservan su valor."""
    tipo = TipoArriendo.objects.filter(id=tipo_id).first()
    return _guardar_arriendo(request, tipo, data) if tipo else (404, {"message": "Arriendo no encontrado"})


@router.delete("/arriendos/{tipo_id}", response={200: MessageSchema, 400: MessageSchema, 404: MessageSchema}, auth=AuthPermiso("eliminar_arriendos"))
def eliminar_arriendo(request, tipo_id: int):
    """Borra un tipo de arriendo que ninguna cotización usa; si alguna lo usa, solo se puede desactivar."""
    tipo = TipoArriendo.objects.filter(id=tipo_id).first()
    if not tipo:
        return 404, {"message": "Arriendo no encontrado"}
    usos = ArriendoCotizacion.objects.filter(tipo=tipo).count()
    if usos:
        return 400, {"message": f"«{tipo.nombre}» se usa en {usos} cotización(es); desactívelo en vez de eliminarlo."}
    auditoria.registrar("ELIMINAR", "TipoArriendo", f"{tipo.nombre}: {_pesos(tipo.precio_dia)} por día", usuario=request.auth, entidad_id=tipo.id)
    tipo.delete()
    return 200, {"message": "Arriendo eliminado"}


# ==============================================================================
# PRECIO DEL COMBUSTIBLE (CNE, Bencina en Línea)
# ==============================================================================
def _precio_combustible(tipo):
    p = PrecioCombustible.objects.filter(tipo=tipo).first()
    return _pesos(p.precio) if p else "sin precio"


@router.get("/combustibles/", response={200: List[dict], 503: MessageSchema}, auth=AuthBearer())
def precios_combustibles(request):
    """Precio por litro de 93, 95, 97 y diésel."""
    try:
        return 200, combustibles.listar()
    except ValueError as e:
        return 503, {"message": mensaje_error(e)}


@router.get("/combustibles/estado/", response=dict, auth=AuthBearer())
def estado_combustibles(request):
    """Los 4 combustibles para editarlos (aunque la CNE no responda) y, si falló, el motivo."""
    return combustibles.estado()


@router.put("/combustibles/{tipo}", response={200: dict, 400: MessageSchema, 404: MessageSchema}, auth=AuthPermiso("editar_tarifas"))
def fijar_precio_combustible(request, tipo: str, data: TarifaInSchema):
    """Fija a mano el precio por litro (por ejemplo, si la CNE no responde)."""
    if tipo not in combustibles.TIPOS:
        return 404, {"message": "Combustible no encontrado"}
    if not combustibles.PRECIO_MIN <= Decimal(str(data.valor)) <= combustibles.PRECIO_MAX:
        return 400, {"message": f"El precio por litro debe estar entre ${combustibles.PRECIO_MIN:,.0f} y ${combustibles.PRECIO_MAX:,.0f}.".replace(",", ".")}
    antes = _precio_combustible(tipo)
    nuevo = Decimal(str(data.valor)).quantize(Decimal("1"))
    combustibles.fijar_manual(tipo, nuevo)
    auditoria.registrar("MODIFICAR", "Combustible", f"{combustibles.TIPOS[tipo][1]}: {antes} → {_pesos(nuevo)} por litro (ingresado a mano)",
                        usuario=request.auth)
    return 200, combustibles.estado()


@router.delete("/combustibles/{tipo}", response={200: dict, 404: MessageSchema, 503: MessageSchema}, auth=AuthPermiso("editar_tarifas"), throttle=[AuthRutaThrottle("12/m")])
def volver_precio_cne(request, tipo: str):
    """Deja de usar el precio manual y vuelve al de la CNE."""
    if tipo not in combustibles.TIPOS:
        return 404, {"message": "Combustible no encontrado"}
    antes = _precio_combustible(tipo)
    try:
        combustibles.volver_a_cne(tipo)
    except ValueError as e:
        return 503, {"message": f"{mensaje_error(e)} Se mantiene el precio ingresado a mano."}
    auditoria.registrar("MODIFICAR", "Combustible", f"{combustibles.TIPOS[tipo][1]}: vuelve al precio de la CNE, {antes} → {_precio_combustible(tipo)} por litro",
                        usuario=request.auth)
    return 200, combustibles.estado()


@router.post("/combustibles/actualizar/", response={200: List[dict], 503: MessageSchema}, auth=AuthBearer(), throttle=[AuthRutaThrottle("6/m")])
def actualizar_combustibles(request):
    """Vuelve a consultar los precios a la CNE ahora mismo."""
    try:
        filas = combustibles.actualizar()
    except ValueError as e:
        auditoria.registrar("ACTUALIZAR", "Combustible", f"Consulta a la CNE fallida: {mensaje_error(e)}", usuario=request.auth)
        return 503, {"message": mensaje_error(e)}
    resumen = ", ".join(f"{f['nombre']} {_pesos(f['precio'])}" for f in filas if f["precio"] is not None)
    auditoria.registrar("ACTUALIZAR", "Combustible", f"Consulta a la CNE: {resumen}", usuario=request.auth)
    return 200, filas


# ==============================================================================
# UF (solo para mostrar el total en UF)
# ==============================================================================
@router.get("/uf/", response={200: dict, 503: MessageSchema})
def valor_uf(request):
    """Valor de la UF del día. Público: la ficha del cliente también muestra el total en UF."""
    try:
        return 200, uf.valor()
    except ValueError as e:
        return 503, {"message": mensaje_error(e)}
