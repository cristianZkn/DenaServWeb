"""Quién puede llamar a cada ruta de la API.

- AuthBearer: cualquier usuario con sesión (token JWT válido y usuario activo).
- AuthAdmin: solo el rol Admin.
- AuthPermiso("clave"): el Admin, o el Operador si el Admin le dio ese permiso (ver core/seguridad/permisos.py).
- CronToken: el planificador de GitHub Actions, con la cabecera X-Cron-Token.
"""
import hmac
import logging
from datetime import datetime, timedelta, timezone as tz

import jwt
from django.conf import settings
from ninja.security import APIKeyHeader, HttpBearer

from ..models import Usuario
from ..seguridad import auditoria, permisos

logger = logging.getLogger(__name__)


class AuthBearer(HttpBearer):
    """Deja pasar a cualquier usuario activo con un token vigente."""

    def authenticate(self, request, token):
        try:
            payload = jwt.decode(token, settings.SECRET_KEY, algorithms=["HS256"], options={"require": ["exp", "user_id"]})
            user = Usuario.objects.filter(id=payload.get("user_id"), activo=True).first()
        except Exception as e:  # token vencido/inválido o fallo de BD: se rechaza, pero queda el motivo en el log
            logger.warning("Auth rechazada (%s): %s", type(e).__name__, e)
            return None
        auditoria.fijar_usuario(user)  # los cambios de esta petición quedan a nombre de este usuario
        return user


class PermisoDenegado(Exception):
    """El usuario está autenticado pero su rol no permite la acción (se responde 403)."""


class AuthAdmin(AuthBearer):
    """Igual que AuthBearer, pero solo deja pasar al rol Admin."""

    def authenticate(self, request, token):
        user = super().authenticate(request, token)
        if user and user.rol != "ADMIN":
            raise PermisoDenegado("Su rol (Operador) no permite esta acción.")
        return user


class AuthPermiso(AuthBearer):
    """Igual que AuthBearer, pero el Operador solo pasa si el Admin le dio el permiso `clave`."""

    def __init__(self, clave):
        super().__init__()
        if clave not in permisos.PERMISOS:  # falla al arrancar, no en la primera petición
            raise KeyError(f"Permiso desconocido: {clave}")
        self.clave = clave

    def authenticate(self, request, token):
        user = super().authenticate(request, token)
        if user and not permisos.permitido(user, self.clave):
            raise PermisoDenegado("Su rol (Operador) no permite esta acción.")
        return user


class CronToken(APIKeyHeader):
    """Llave del planificador (GitHub Actions): cabecera X-Cron-Token = variable de entorno CRON_TOKEN."""
    param_name = "X-Cron-Token"

    def authenticate(self, request, key):
        esperado = settings.CRON_TOKEN
        return key if esperado and hmac.compare_digest(key.encode(), esperado.encode()) else None


def create_jwt_token(usuario: Usuario) -> str:
    """Token de sesión del usuario, válido por 12 horas."""
    payload = {
        "user_id": usuario.id,
        "email": usuario.email,
        "nombre": usuario.nombre_completo,
        "exp": datetime.now(tz.utc) + timedelta(hours=12),
        "iat": datetime.now(tz.utc)
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm="HS256")
