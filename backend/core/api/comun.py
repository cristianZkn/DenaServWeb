"""Piezas que comparten varias rutas de la API: mensajes de error, servicios de negocio, conteos e imágenes subidas."""
import base64
import logging

from django.db.models import Count
from django.http import HttpResponse

from ..dominio import validadores
from ..servicios import scraper
from ..servicios.pagos_obra import ConfirmacionRequerida, ErrorDeNegocio, ServicioObra, ServicioPagos

logger = logging.getLogger(__name__)

# La lógica de pagos y de avance de obra vive en core/dominio/reglas.py (reglas), core/servicios/pagos_obra.py (casos de uso)
# y core/servicios/repositorios.py (acceso a datos). La API solo traduce HTTP <-> servicios.
servicio_pagos = ServicioPagos.por_defecto()
servicio_obra = ServicioObra.por_defecto()


def mensaje_error(e: Exception) -> str:
    """Mensaje que se le muestra al usuario. Solo se muestran los que escribió la aplicación (ValueError y errores de lectura
    de tiendas); cualquier otro error (base de datos, librerías) queda en el log y no se filtra al navegador."""
    if isinstance(e, (ValueError, scraper.ErrorExtraccion)):
        return str(e)
    logger.exception("Error no controlado en la API")
    return "No se pudo completar la operación. Revise los datos e intente de nuevo."


def responder_error(e: ErrorDeNegocio):
    """Traduce un error de negocio a la respuesta HTTP (409 con `confirmar` cuando hay que preguntar al usuario)."""
    if isinstance(e, ConfirmacionRequerida):
        return 409, {"message": str(e), "confirmar": True}
    return e.estado, {"message": str(e)}


# --- Estados de un proyecto (cotización) ---
ESTADOS_LISTADO = ("BORRADOR", "ACEPTADA", "FINALIZADA")


def contar_por_estado(qs) -> dict:
    """{estado: cantidad} en una sola consulta, con 0 para los estados sin proyectos y TODOS como total."""
    conteo = dict.fromkeys(ESTADOS_LISTADO, 0)
    conteo.update(dict(qs.order_by().values_list("estado").annotate(n=Count("id"))))
    conteo["TODOS"] = sum(conteo[e] for e in ESTADOS_LISTADO)
    return conteo


# --- Imágenes subidas desde el navegador (llegan como data URL en base64) ---
MAX_IMAGENES, MAX_BYTES_IMAGEN = 10, 2_500_000
_MIME_OK = {"image/jpeg", "image/png", "image/webp"}


def decodificar_imagen(data_url: str):
    """'data:image/jpeg;base64,...' -> (mime, bytes). ValueError con mensaje para el usuario si no sirve."""
    try:
        cabecera, b64 = data_url.split(",", 1)
        mime = cabecera.split(";")[0].removeprefix("data:")
        contenido = base64.b64decode(b64, validate=True)
    except Exception:
        raise ValueError("Una de las imágenes no se pudo leer.")
    if mime not in _MIME_OK:
        raise ValueError("Solo se aceptan imágenes JPG, PNG o WebP.")
    if not validadores.contenido_coincide(mime, contenido):
        raise ValueError("Una de las imágenes está dañada o no es del tipo que indica su nombre.")
    if len(contenido) > MAX_BYTES_IMAGEN:
        raise ValueError("Cada imagen puede pesar hasta 2,5 MB.")
    return mime, contenido


def responder_imagen(imagen, cache: str):
    """Entrega una imagen guardada en la base (con `contenido` y `tipo_mime`), o 404 si no existe."""
    if not imagen:
        return HttpResponse(status=404)
    r = HttpResponse(bytes(imagen.contenido), content_type=imagen.tipo_mime)
    r["Cache-Control"] = cache
    return r
