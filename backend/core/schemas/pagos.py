"""Schemas de los hitos de pago y del libro de abonos."""
from datetime import date
from decimal import Decimal
from typing import List, Optional

from ninja import Schema
from pydantic import Field, field_validator

from ..models import METODOS_PAGO


class RegistroPagoSchema(Schema):
    """Una fila del libro de pagos (detalle_registros): lo pagado en ese abono y cómo va el hito después de él."""
    id: int
    monto: float
    metodo: str
    metodo_etiqueta: str
    fecha: date
    nota: str = ""
    tiene_comprobante: bool = False
    comprobante_nombre: str = ""
    usuario: Optional[str] = None
    acumulado: float  # total pagado del hito hasta este abono
    saldo: float      # lo que falta del hito después de este abono


class HitoPagoSchema(Schema):
    """Un hito de pago (40/30/30) con su libro de abonos, para el panel."""
    id: int
    cotizacion_id: int
    fase: str
    porcentaje: float
    monto_pago: float
    monto_abonado: float = 0
    monto_pendiente: float = 0
    estado: str
    fecha_pago: Optional[date] = None
    comprobante_ref: Optional[str] = None
    registros: List[RegistroPagoSchema] = []

    @staticmethod
    def resolve_registros(obj):
        # Recorre los abonos en orden y va sumando, para mostrar el acumulado y el saldo después de cada uno
        etiquetas, acumulado, filas = dict(METODOS_PAGO), Decimal(0), []
        for r in obj.registros.select_related("usuario").defer("comprobante"):
            acumulado += r.monto
            filas.append({"id": r.id, "monto": r.monto, "metodo": r.metodo, "metodo_etiqueta": etiquetas.get(r.metodo, r.metodo),
                          "fecha": r.fecha, "nota": r.nota, "tiene_comprobante": bool(r.comprobante_mime),
                          "comprobante_nombre": r.comprobante_nombre, "usuario": r.usuario.nombre_completo if r.usuario else None,
                          "acumulado": acumulado, "saldo": max(obj.monto_pago - acumulado, 0)})
        return filas


class HitoPagoPublicoSchema(Schema):
    """Un hito de pago tal como lo ve el cliente en su ficha pública: solo montos, estado y fecha. No incluye el libro de pagos
    (notas internas, quién registró cada abono, nombres de comprobantes) ni referencias internas."""
    id: int
    fase: str
    porcentaje: float
    monto_pago: float
    monto_abonado: float = 0
    monto_pendiente: float = 0
    estado: str
    fecha_pago: Optional[date] = None


class HitoPagoUpdateSchema(Schema):
    """Compatibilidad: el panel usa `RegistroPagoInSchema`. Aquí `monto_abonado` es el total recibido (nunca baja)."""
    estado: Optional[str] = None
    pago_completo: Optional[bool] = None
    monto_abonado: Optional[float] = None
    fecha_pago: Optional[date] = None
    comprobante_ref: Optional[str] = None
    metodo: Optional[str] = None


class ComprobanteInSchema(Schema):
    """Comprobante nuevo para un abono ya registrado."""
    comprobante: str  # data URL (imagen o PDF)
    comprobante_nombre: str = Field("", max_length=150)


class RegistroPagoInSchema(Schema):
    """Un abono nuevo: monto pagado ahora, método, fecha, nota y comprobante opcional."""
    monto: float = Field(gt=0, le=10_000_000_000)  # lo pagado en este abono (no el total ni lo que falta)
    metodo: str
    fecha: Optional[date] = None
    nota: str = Field("", max_length=200)
    comprobante: Optional[str] = None  # data URL (imagen o PDF), opcional
    comprobante_nombre: str = Field("", max_length=150)

    @field_validator("metodo")
    @classmethod
    def _metodo(cls, x):
        if x not in dict(METODOS_PAGO):
            raise ValueError("Elija cómo se pagó: efectivo, transferencia, cheque, tarjeta u otro.")
        return x
