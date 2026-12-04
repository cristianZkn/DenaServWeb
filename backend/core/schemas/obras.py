"""Schemas de la obra en ejecución: avance, ganancia, bitácora y contrato."""
from datetime import date, datetime
from typing import List, Optional

from ninja import Schema
from pydantic import Field


class ObraEjecucionSchema(Schema):
    id: int
    cotizacion_id: int
    porcentaje_avance_real: float
    fecha_ultima_actualizacion: Optional[date] = None
    observaciones: Optional[str] = None


class ObraEjecucionInSchema(Schema):
    """Corrección del avance u observaciones de la obra."""
    porcentaje_avance_real: float = Field(0.00, ge=0, le=100)
    fecha_ultima_actualizacion: Optional[date] = None
    observaciones: Optional[str] = None


class GananciasSchema(Schema):
    """Neto cobrado vs costo presupuestado de un proyecto, y el avance que permiten sus pagos."""
    neto_cobrado: float
    costo_presupuestado: float
    ganancia_estimada: float
    avance_real: float
    avance_minimo: int  # límites de avance que permiten los pagos registrados
    avance_maximo: int


# --- Bitácora de avance ---
class BitacoraInSchema(Schema):
    """Registro de avance nuevo: porcentaje, comentario y hasta 2 fotos (el resto se agrega después)."""
    porcentaje: float = Field(ge=0, le=100)
    comentario: str = Field(min_length=3, max_length=1000)
    imagenes: List[str] = Field([], max_length=2)  # data URL; si hay más fotos se agregan después con PATCH


class BitacoraFotosInSchema(Schema):
    """Fotos que se agregan a un registro ya hecho (de a 2 por petición)."""
    agregar_imagenes: List[str] = Field(max_length=2)


class BitacoraSchema(Schema):
    id: int
    porcentaje: float
    comentario: str
    fecha: datetime
    usuario: Optional[str] = None
    fotos: List[str] = []

    @staticmethod
    def resolve_usuario(obj):
        return obj.usuario.nombre_completo if obj.usuario else None

    @staticmethod
    def resolve_fotos(obj):
        return [f"/api/bitacora/fotos/{f.id}/" for f in obj.fotos.all()]


class ContratoInSchema(Schema):
    """PDF del contrato notarial."""
    nombre_archivo: str = "contrato.pdf"
    pdf: str  # data URL base64 (application/pdf)
