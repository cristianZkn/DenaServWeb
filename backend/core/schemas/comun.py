"""Piezas compartidas por los schemas: respuestas genéricas y validación de los datos de contacto del cliente."""
from ninja import Schema
from pydantic import field_validator

from ..dominio import validadores as v


def opcional(fn):
    """Aplica `fn` solo si el campo trae algo (vacío = no informado)."""
    return lambda valor: fn(valor) if valor and str(valor).strip() else None


class ContactoMixin:
    """Valida teléfono/RUN/nombre/dirección de cliente; se mezcla en los schemas de cotización."""
    @field_validator("cliente_nombre", check_fields=False)
    @classmethod
    def _nombre(cls, x):
        return None if x is None else v.nombre_persona(x)

    @field_validator("cliente_telefono", check_fields=False)
    @classmethod
    def _telefono(cls, x):
        return opcional(v.normalizar_telefono)(x)

    @field_validator("cliente_rut", check_fields=False)
    @classmethod
    def _rut(cls, x):
        return opcional(lambda r: v.normalizar_rut(r, "RUN"))(x)

    @field_validator("direccion_terreno", check_fields=False)
    @classmethod
    def _direccion(cls, x):
        return None if x is None else v.direccion(x)


class MessageSchema(Schema):
    """Respuesta simple con un mensaje para el usuario (errores y confirmaciones)."""
    message: str


class ConfirmarSchema(Schema):
    """409 que pide confirmación: el cliente muestra `message`, pregunta y repite la petición con `forzar`."""
    message: str
    confirmar: bool = True
