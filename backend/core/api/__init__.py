"""API de DenaServ (django-ninja): un archivo por tema, todos montados en un solo `router` (ver config/urls.py)."""
from ninja import Router

from . import (cotizaciones, mantenimiento, materiales, obras, pagos, paneles, portafolio, proveedores, sesion, tarifas,
               usuarios)
from .autenticacion import AuthBearer, PermisoDenegado, create_jwt_token

router = Router()
for modulo in (sesion, usuarios, tarifas, proveedores, materiales, mantenimiento,
               paneles, cotizaciones, pagos, obras, portafolio):
    router.add_router("", modulo.router)

__all__ = ["router", "AuthBearer", "PermisoDenegado", "create_jwt_token"]
