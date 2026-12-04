"""Obra en ejecución: avance, ganancia, bitácora con fotos y contrato notarial."""
import base64
import re
import uuid
from datetime import datetime, timezone as tz
from decimal import Decimal
from typing import List

from django.db import transaction
from django.db.models import Prefetch
from django.http import HttpResponse
from ninja import Router

from ..dominio import calculo, reglas
from ..models import BitacoraAvance, BitacoraFoto, ContratoNotarial, Cotizacion, ObraEjecucion
from ..schemas import (BitacoraFotosInSchema, BitacoraInSchema, BitacoraSchema, ContratoInSchema, GananciasSchema, MessageSchema,
                       ObraEjecucionInSchema, ObraEjecucionSchema)
from ..servicios.pagos_obra import ErrorDeNegocio
from .autenticacion import AuthBearer, AuthPermiso
from .comun import decodificar_imagen, mensaje_error, responder_error, responder_imagen, servicio_obra

router = Router(tags=["Obra"])

MAX_FOTOS_BITACORA = 6
MAX_BYTES_CONTRATO = 3_000_000  # el cuerpo en base64 debe caber en el límite de 4,5 MB de Vercel


# ==============================================================================
# AVANCE Y GANANCIA
# ==============================================================================
@router.get("/cotizaciones/{cotizacion_id}/obra/", response={200: ObraEjecucionSchema, 404: MessageSchema}, auth=AuthBearer())
def obtener_obra_cotizacion(request, cotizacion_id: int):
    """Ficha de seguimiento de la obra (avance real y observaciones)."""
    obra = ObraEjecucion.objects.filter(cotizacion_id=cotizacion_id).first()
    if not obra:
        return 404, {"message": "No hay registro de ejecución para esta cotización"}
    return 200, obra


@router.get("/cotizaciones/{cotizacion_id}/ganancias/", response={200: GananciasSchema, 404: MessageSchema}, auth=AuthBearer())
def resumen_ganancias(request, cotizacion_id: int):
    """Neto cobrado vs costo presupuestado, y el rango de avance que permiten los pagos."""
    c = Cotizacion.objects.filter(id=cotizacion_id).first()
    obra = ObraEjecucion.objects.filter(cotizacion_id=cotizacion_id).first()
    if not c or not obra:
        return 404, {"message": "Cotización u obra no encontrada"}
    divisor = calculo.factor_iva(c.iva_pct)  # IVA con que se emitió la cotización
    neto = (c.costo_total / divisor).quantize(Decimal("1"))
    presupuestado = ((c.costo_materiales + c.costo_mano_obra + c.costo_flete + c.costo_nivelacion) / divisor).quantize(Decimal("1"))
    minimo, maximo = reglas.limites_avance(list(c.hitos_pago.all()))
    return 200, {
        "neto_cobrado": neto, "costo_presupuestado": presupuestado,
        "ganancia_estimada": calculo.ganancia_neta(c),
        "avance_real": obra.porcentaje_avance_real, "avance_minimo": minimo, "avance_maximo": maximo,
    }


@router.patch("/obras/{obra_id}/", response={200: ObraEjecucionSchema, 404: MessageSchema, 400: MessageSchema, 409: MessageSchema}, auth=AuthBearer())
def actualizar_obra(request, obra_id: int, data: ObraEjecucionInSchema):
    """Corrige el avance u observaciones de la obra (debe ser coherente con los pagos)."""
    try:
        return 200, servicio_obra.corregir_avance(obra_id, data.dict(exclude_unset=True))
    except ErrorDeNegocio as e:
        return responder_error(e)
    except Exception as e:
        return 400, {"message": mensaje_error(e)}


# ==============================================================================
# BITÁCORA DE AVANCE (porcentaje + comentario + fotos)
# ==============================================================================
def _guardar_fotos_bitacora(bitacora, data_urls):
    """Guarda las fotos nuevas de un registro, respetando el máximo por registro."""
    if bitacora.fotos.count() + len(data_urls) > MAX_FOTOS_BITACORA:
        raise ValueError(f"Cada registro admite hasta {MAX_FOTOS_BITACORA} fotos.")
    for du in data_urls:
        mime, contenido = decodificar_imagen(du)
        BitacoraFoto.objects.create(bitacora=bitacora, contenido=contenido, tipo_mime=mime)


@router.get("/cotizaciones/{cotizacion_id}/bitacora/", response=List[BitacoraSchema], auth=AuthBearer())
def listar_bitacora(request, cotizacion_id: int):
    """Registros de avance del proyecto, con sus fotos (sin leer los bytes de cada foto)."""
    fotos = Prefetch("fotos", queryset=BitacoraFoto.objects.defer("contenido"))
    return BitacoraAvance.objects.select_related("usuario").prefetch_related(fotos).filter(cotizacion_id=cotizacion_id)


@router.post("/cotizaciones/{cotizacion_id}/bitacora/", response={200: BitacoraSchema, 400: MessageSchema, 404: MessageSchema, 409: MessageSchema}, auth=AuthBearer())
def registrar_avance(request, cotizacion_id: int, data: BitacoraInSchema):
    """Registra un avance (porcentaje + comentario + fotos) y actualiza el avance de la obra, que debe ser coherente con los pagos."""
    cot = Cotizacion.objects.filter(id=cotizacion_id).first()
    if not cot:
        return 404, {"message": "Cotización no encontrada"}
    try:
        return 200, servicio_obra.registrar_avance(cot, Decimal(str(data.porcentaje)), data.comentario, request.auth,
                                                   lambda b: _guardar_fotos_bitacora(b, data.imagenes))
    except ErrorDeNegocio as e:
        return responder_error(e)
    except ValueError as e:
        return 400, {"message": mensaje_error(e)}


@router.patch("/bitacora/{bitacora_id}/", response={200: BitacoraSchema, 400: MessageSchema, 404: MessageSchema}, auth=AuthBearer())
def agregar_fotos_bitacora(request, bitacora_id: int, data: BitacoraFotosInSchema):
    """Agrega fotos a un registro ya hecho."""
    b = BitacoraAvance.objects.filter(id=bitacora_id).first()
    if not b:
        return 404, {"message": "Registro no encontrado"}
    try:
        with transaction.atomic():
            _guardar_fotos_bitacora(b, data.agregar_imagenes)
    except ValueError as e:
        return 400, {"message": mensaje_error(e)}
    return 200, b


@router.delete("/bitacora/{bitacora_id}/", response={200: MessageSchema, 404: MessageSchema}, auth=AuthPermiso("eliminar_bitacora"))
def eliminar_bitacora(request, bitacora_id: int):
    """Elimina un registro mal ingresado; el avance de la obra vuelve al del último registro que queda."""
    b = BitacoraAvance.objects.select_related("cotizacion").filter(id=bitacora_id).first()
    if not b:
        return 404, {"message": "Registro no encontrado"}
    servicio_obra.quitar_registro(b)
    return 200, {"message": "Registro eliminado"}


@router.get("/bitacora/fotos/{foto_id}/", auth=AuthBearer())
def servir_foto_bitacora(request, foto_id: int):
    """Una foto de la bitácora."""
    return responder_imagen(BitacoraFoto.objects.filter(id=foto_id).first(), "private, max-age=86400")


# ==============================================================================
# CONTRATO NOTARIAL (PDF)
# ==============================================================================
def _pdf_respuesta(c):
    """El PDF del contrato como descarga."""
    r = HttpResponse(bytes(c.contenido), content_type="application/pdf")
    r["Content-Disposition"] = f'attachment; filename="{c.nombre_archivo}"'  # igual que el comprobante
    r["Cache-Control"] = "private, max-age=0"
    return r


@router.post("/cotizaciones/{cotizacion_id}/contrato/", response={200: MessageSchema, 400: MessageSchema, 404: MessageSchema}, auth=AuthPermiso("gestionar_contrato"))
def subir_contrato(request, cotizacion_id: int, data: ContratoInSchema):
    """Adjunta (o reemplaza) el PDF del contrato notarial del proyecto."""
    if not Cotizacion.objects.filter(id=cotizacion_id).exists():
        return 404, {"message": "Cotización no encontrada"}
    try:
        contenido = base64.b64decode(data.pdf.split(",", 1)[-1], validate=True)
    except Exception:
        return 400, {"message": "El archivo no se pudo leer."}
    if not contenido.startswith(b"%PDF-"):
        return 400, {"message": "El contrato debe ser un archivo PDF."}
    if len(contenido) > MAX_BYTES_CONTRATO:
        return 400, {"message": "El PDF puede pesar hasta 3 MB."}
    nombre = re.sub(r'[^\w.\- ]', "_", data.nombre_archivo)[:150] or "contrato.pdf"
    ContratoNotarial.objects.update_or_create(cotizacion_id=cotizacion_id, defaults={"nombre_archivo": nombre, "contenido": contenido, "fecha_subida": datetime.now(tz.utc)})
    return 200, {"message": "Contrato adjuntado"}


@router.get("/cotizaciones/{cotizacion_id}/contrato/", auth=AuthBearer())
def ver_contrato(request, cotizacion_id: int):
    """Descarga el contrato desde el panel."""
    c = ContratoNotarial.objects.filter(cotizacion_id=cotizacion_id).first()
    return _pdf_respuesta(c) if c else HttpResponse(status=404)


@router.delete("/cotizaciones/{cotizacion_id}/contrato/", response={200: MessageSchema, 404: MessageSchema}, auth=AuthPermiso("gestionar_contrato"))
def quitar_contrato(request, cotizacion_id: int):
    """Quita el contrato del proyecto."""
    borrados, _ = ContratoNotarial.objects.filter(cotizacion_id=cotizacion_id).delete()
    return (200, {"message": "Contrato eliminado"}) if borrados else (404, {"message": "El proyecto no tiene contrato"})


@router.get("/cotizaciones/public/{token}/contrato")
def ver_contrato_publico(request, token: uuid.UUID):
    """El cliente lo descarga con el enlace privado de su ficha."""
    c = ContratoNotarial.objects.filter(cotizacion__token_publico=token).first()
    return _pdf_respuesta(c) if c else HttpResponse(status=404)
