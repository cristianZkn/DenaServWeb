"""Pagos del proyecto: hitos (40/30/30) y libro de abonos con sus comprobantes."""
import base64
import re
from decimal import Decimal
from typing import List

from django.http import HttpResponse
from ninja import Router

from ..dominio import reglas, validadores
from ..models import METODOS_PAGO, DetalleRegistro, HitoPago
from ..schemas import ComprobanteInSchema, ConfirmarSchema, HitoPagoSchema, HitoPagoUpdateSchema, MessageSchema, RegistroPagoInSchema
from ..servicios.pagos_obra import ErrorDeNegocio
from .autenticacion import AuthBearer, AuthPermiso
from .comun import MAX_BYTES_IMAGEN, mensaje_error, responder_error, servicio_pagos

router = Router(tags=["Pagos"])

MIME_COMPROBANTE = {"image/jpeg", "image/png", "image/webp", "application/pdf"}


def _leer_comprobante(data_url: str):
    """'data:...;base64,...' -> (mime, bytes). ValueError con mensaje para el usuario si no sirve."""
    try:
        cabecera, b64 = data_url.split(",", 1)
        mime, contenido = cabecera.split(";")[0].removeprefix("data:"), base64.b64decode(b64, validate=True)
    except Exception:
        raise ValueError("El comprobante no se pudo leer.")
    if mime not in MIME_COMPROBANTE:
        raise ValueError("El comprobante debe ser una imagen (JPG, PNG, WebP) o un PDF.")
    if not validadores.contenido_coincide(mime, contenido):
        raise ValueError("El archivo del comprobante está dañado o no es del tipo que indica su nombre.")
    if len(contenido) > MAX_BYTES_IMAGEN:
        raise ValueError("El comprobante puede pesar hasta 2,5 MB.")
    return mime, contenido


@router.get("/cotizaciones/{cotizacion_id}/hitos/", response=List[HitoPagoSchema], auth=AuthBearer())
def listar_hitos_cotizacion(request, cotizacion_id: int):
    """Los hitos de pago del proyecto, en orden."""
    return HitoPago.objects.filter(cotizacion_id=cotizacion_id).order_by("id")


@router.post("/hitos-pago/{hito_id}/registros/", response={200: HitoPagoSchema, 400: MessageSchema, 404: MessageSchema, 409: MessageSchema}, auth=AuthBearer())
def registrar_pago(request, hito_id: int, data: RegistroPagoInSchema):
    """Anota un abono en el libro de pagos. El monto es lo pagado ahora; no puede superar lo que falta del hito."""
    comprobante = None
    if data.comprobante:
        try:
            mime, contenido = _leer_comprobante(data.comprobante)
        except ValueError as e:
            return 400, {"message": mensaje_error(e)}
        comprobante = (mime, contenido, data.comprobante_nombre)
    try:
        return 200, servicio_pagos.registrar_abono(hito_id, Decimal(str(data.monto)).quantize(Decimal("1")), data.metodo, data.fecha,
                                                   data.nota, comprobante, request.auth)
    except ErrorDeNegocio as e:
        return responder_error(e)


@router.delete("/registros-pago/{registro_id}/", response={200: HitoPagoSchema, 404: MessageSchema, 409: ConfirmarSchema}, auth=AuthPermiso("anular_pagos"))
def anular_registro_pago(request, registro_id: int, forzar: bool = False):
    """Corrige un abono mal ingresado: lo elimina del libro y el hito vuelve a calcularse. Si el pago respalda un avance ya
    registrado responde 409 con `confirmar`; repetido con `forzar=true` lo anula y baja el avance al que permiten los pagos."""
    try:
        return 200, servicio_pagos.anular_abono(registro_id, forzar)
    except ErrorDeNegocio as e:
        return responder_error(e)


@router.put("/registros-pago/{registro_id}/comprobante/", response={200: HitoPagoSchema, 400: MessageSchema, 404: MessageSchema}, auth=AuthBearer())
def reemplazar_comprobante(request, registro_id: int, data: ComprobanteInSchema):
    """Cambia el comprobante de un abono ya registrado (por ejemplo, si se adjuntó el equivocado)."""
    try:
        mime, contenido = _leer_comprobante(data.comprobante)
    except ValueError as e:
        return 400, {"message": mensaje_error(e)}
    try:
        return 200, servicio_pagos.reemplazar_comprobante(registro_id, (mime, contenido, data.comprobante_nombre))
    except ErrorDeNegocio as e:
        return responder_error(e)


@router.get("/registros-pago/{registro_id}/comprobante/", auth=AuthBearer())
def ver_comprobante(request, registro_id: int):
    """Descarga el comprobante de un abono."""
    reg = DetalleRegistro.objects.filter(id=registro_id).first()
    if not reg or not reg.comprobante_mime:
        return HttpResponse(status=404)
    r = HttpResponse(bytes(reg.comprobante), content_type=reg.comprobante_mime)
    nombre = re.sub(r"[^\w. -]", "_", reg.comprobante_nombre) or "comprobante"
    # attachment: si alguien abre la URL directo, el archivo se descarga en vez de mostrarse dentro del sitio
    # (el panel lo pide con fetch y lo abre como blob, así que para el usuario no cambia nada)
    r["Content-Disposition"] = f'attachment; filename="{nombre}"'
    r["Cache-Control"] = "private, max-age=86400"
    return r


@router.patch("/hitos-pago/{hito_id}/", response={200: HitoPagoSchema, 404: MessageSchema, 400: MessageSchema, 409: MessageSchema}, auth=AuthBearer())
def actualizar_hito_pago(request, hito_id: int, data: HitoPagoUpdateSchema):
    """Compatibilidad con el registro por total: `pago_completo=True` (o PAGADO) abona lo que falta; `monto_abonado` es el
    total recibido (anota la diferencia como un abono); PENDIENTE borra todos los abonos. No admite bajar un total: para
    corregir se anula el abono desde el libro de pagos."""
    hito = HitoPago.objects.filter(id=hito_id).first()
    if not hito:
        return 404, {"message": "Hito de pago no encontrado"}
    if data.pago_completo is True or data.estado == "PAGADO":
        objetivo = hito.monto_pago
    elif data.estado == "PENDIENTE" and data.monto_abonado is None:
        objetivo = Decimal(0)
    elif data.pago_completo is False or data.monto_abonado is not None:
        if data.monto_abonado is None:
            return 400, {"message": "Indique cuánto se pagó."}
        objetivo = Decimal(str(data.monto_abonado)).quantize(Decimal("1"))
        if objetivo < 0 or objetivo > hito.monto_pago:
            return 400, {"message": f"El monto pagado debe estar entre $0 y {reglas.pesos(hito.monto_pago)}."}
    elif data.estado is not None:
        return 400, {"message": "Estado de pago no válido."}
    else:
        objetivo = hito.monto_abonado
    if data.metodo is not None and data.metodo not in dict(METODOS_PAGO):
        return 400, {"message": "Método de pago no válido."}
    try:
        return 200, servicio_pagos.fijar_total_pagado(hito_id, objetivo, data.metodo, data.fecha_pago, request.auth, data.comprobante_ref)
    except ErrorDeNegocio as e:
        return responder_error(e)
