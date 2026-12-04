"""Schemas de sesión, usuarios, permisos del Operador y auditoría."""
from datetime import datetime
from typing import Dict, Optional

from ninja import Schema
from pydantic import field_validator

from ..dominio import validadores as v


# --- Sesión (Google SSO) ---
class GoogleAuthInSchema(Schema):
    """Lo que manda el login: el ID token de Google (o, solo en desarrollo, el correo)."""
    credential: Optional[str] = None  # Google ID Token
    email: Optional[str] = None       # Fallback para pruebas/mock
    nombre_completo: Optional[str] = None
    google_id: Optional[str] = None


class UsuarioSchema(Schema):
    id: int
    rut: str
    nombre_completo: str
    email: str
    google_id: Optional[str] = None
    activo: bool
    rol: str = "ADMIN"


class TokenSchema(Schema):
    """Respuesta del login: el token de sesión y el usuario."""
    token: str
    usuario: UsuarioSchema


class SesionSchema(UsuarioSchema):
    """El usuario con sesión abierta y lo que puede hacer, para que el panel oculte lo que daría 403."""
    permisos: Dict[str, bool]

    @staticmethod
    def resolve_permisos(obj):
        from ..seguridad.permisos import de_usuario
        return de_usuario(obj)


# --- Permisos y auditoría ---
class PermisoSchema(Schema):
    clave: str
    grupo: str
    texto: str
    ayuda: str
    permitido: bool


class AuditoriaSchema(Schema):
    id: int
    usuario_nombre: str
    accion: str
    entidad: str
    entidad_id: int
    detalle: str
    fecha: datetime
    cotizacion_id: Optional[int] = None  # proyecto al que pertenece el cambio (para abrirlo desde la auditoría)


# --- Usuarios autorizados (administración) ---
class UsuarioInSchema(Schema):
    """Alta o edición de un usuario: valida RUN, nombre, correo y rol."""
    rut: str
    nombre_completo: str
    email: str
    activo: bool = True
    rol: str = "OPERADOR"

    @field_validator("rol")
    @classmethod
    def _rol(cls, x):
        if x not in ("ADMIN", "OPERADOR"):
            raise ValueError("El rol debe ser Admin u Operador.")
        return x

    @field_validator("rut")
    @classmethod
    def _rut(cls, x):
        return v.normalizar_rut(x, "RUN")

    @field_validator("nombre_completo")
    @classmethod
    def _nombre(cls, x):
        return v.texto(x, "El nombre", 3, 150)

    @field_validator("email")
    @classmethod
    def _email(cls, x):
        return v.validar_email(x).lower()
