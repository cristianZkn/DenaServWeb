"""API de DenaServ (django-ninja): un archivo por tema, todos montados en un solo `router` (ver config/urls.py).

El orden importa: Django revisa las rutas en el orden en que se registran, y `{parametro}` acepta cualquier texto. Por eso
`paneles` (con /cotizaciones/progreso/ y /cotizaciones/estadisticas/) va antes que `cotizaciones` (con /cotizaciones/{id}/).
Una misma ruta con varios métodos (GET, PATCH, DELETE...) debe quedar en un solo archivo: si se reparte, el primero responde 405."""
from ninja import Router

from . import (cotizaciones, mantenimiento, materiales, obras, pagos, paneles, portafolio, proveedores, sesion, tarifas,
               usuarios)
from .autenticacion import AuthBearer, PermisoDenegado, create_jwt_token

router = Router()
for modulo in (sesion, usuarios, tarifas, proveedores, materiales, mantenimiento,
               paneles, cotizaciones, pagos, obras, portafolio):
    router.add_router("", modulo.router)

__all__ = ["router", "AuthBearer", "PermisoDenegado", "create_jwt_token"]
