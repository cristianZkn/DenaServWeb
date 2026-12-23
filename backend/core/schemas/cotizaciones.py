"""Schemas de cotizaciones: entrada del cotizador, edición, ficha del panel y ficha pública del cliente."""
import uuid
from datetime import datetime
from typing import Dict, List, Optional

from ninja import Schema
from pydantic import Field, field_validator, model_validator

from ..dominio import calculo
from .comun import ContactoMixin
from .materiales import CatalogoTipoSchema
from .obras import ObraEjecucionSchema
from .pagos import HitoPagoPublicoSchema, HitoPagoSchema
from .usuarios import UsuarioSchema


# ==============================================================================
# PIEZAS DEL CÁLCULO (materiales, maestros y traslados)
# ==============================================================================
class MaterialAdicionalInSchema(Schema):
    """Un material que el usuario agregó a la lista, con su cantidad."""
    catalogo_id: int
    cantidad: float = Field(gt=0, le=100000)
    # Mano de obra por m² instalado SOLO para esta cotización: sin dato se usa la tarifa del catálogo; 0 = no se instala.
    mano_obra_m2: Optional[float] = Field(None, ge=0, le=1_000_000)


class ManoObraInSchema(Schema):
    """Trabajadores que cobran el mismo monto."""
    cantidad: int = Field(gt=0, le=100)
    cobro: float = Field(ge=0, le=100_000_000)  # lo que cobra cada uno por toda la obra


class TrasladoInSchema(Schema):
    """Un traslado de la cotización."""
    tipo: str
    combustible: str = ""
    dias: int = Field(ge=0, le=365)
    precio_litro: Optional[float] = Field(None, gt=0, le=100_000_000)  # el camión cuesta por día (p. ej. $120.000); el tope del litro se valida abajo

    @field_validator("tipo")
    @classmethod
    def _tipo(cls, x):
        if x not in calculo.TIPOS_TRASLADO:
            raise ValueError("El tipo de traslado debe ser maestros, materiales, flete, traslado de flete o camión de cemento.")
        return x

    @model_validator(mode="after")
    def _combustible(self):
        if self.tipo in (calculo.TRASLADO_CAMION, calculo.TRASLADO_CEMENTO):
            self.combustible = ""
        elif self.combustible not in ("93", "95", "97", "DIESEL"):
            raise ValueError("El combustible debe ser 93, 95, 97 o diésel.")
        elif self.precio_litro is not None and self.precio_litro > 100_000:
            raise ValueError("El precio del litro no puede superar $100.000.")
        return self


class ArriendoInSchema(Schema):
    """Un equipo arrendado para la obra."""
    tipo_id: int
    cantidad: int = Field(1, ge=1, le=1000)
    dias: int = Field(1, ge=1, le=365)
    precio_dia: Optional[float] = Field(None, ge=0, le=100_000_000)  # sin dato se usa el valor del tipo de arriendo


def _arriendos_unicos(x):
    if x and len({a.tipo_id for a in x}) != len(x):
        raise ValueError("Cada arriendo se puede indicar una sola vez: cambie su cantidad o sus días.")
    return x


class _ValidaCalculoMixin:
    """Validaciones comunes del cálculo: cada tipo de traslado una sola vez y tarifas propias dentro de sus límites."""
    @field_validator("traslados", check_fields=False)
    @classmethod
    def _traslados_unicos(cls, x):
        if len({t.tipo for t in x}) != len(x):
            raise ValueError("Cada tipo de traslado se puede indicar una sola vez.")
        return x

    @field_validator("tarifas_personalizadas", check_fields=False)
    @classmethod
    def _tarifas(cls, x):
        return calculo.validar_tarifas_personalizadas(x)

    @field_validator("arriendos", check_fields=False)
    @classmethod
    def _arriendos(cls, x):
        return _arriendos_unicos(x)


# ==============================================================================
# ENTRADA: crear, calcular, nivelar y editar
# ==============================================================================
class CotizacionInSchema(ContactoMixin, _ValidaCalculoMixin, Schema):
    """Datos del cotizador para crear una cotización."""
    cliente_nombre: str
    cliente_telefono: Optional[str] = None
    cliente_rut: Optional[str] = None
    direccion_terreno: str  # Campo crítico exigido
    superficie_m2: float = Field(gt=0, le=10000)
    distancia_flete_km: float = Field(0.00, ge=0, le=3000)
    base_terreno_id: Optional[int] = None
    revestimiento_id: Optional[int] = None
    ganancia_m2: Optional[float] = Field(None, ge=0, le=10_000_000)
    m2_vigas_vista: float = Field(0, ge=0, le=10000)
    tipo_proyecto: str = "CASA"
    radier_m2: Optional[float] = Field(None, ge=0, le=1_000_000)  # $/m² del radier
    materiales: List[MaterialAdicionalInSchema] = Field([], max_length=60)  # lista de materiales agregados a mano
    maestros: List[ManoObraInSchema] = Field([], max_length=30)
    modo_lista: bool = False  # True: el valor sale de la lista (materiales + maestros)
    # Cotización por tarifas (la que usa el formulario actual): mano de obra por m² y traslado por combustible.
    modo_tarifas: bool = False
    n_trabajadores: int = Field(0, ge=0, le=100)
    dias_obra: int = Field(0, ge=0, le=365)
    lleva_radier: bool = False
    tarifa_radier_m2: Optional[float] = Field(None, ge=0, le=1_000_000)
    precio_litro: Optional[float] = Field(None, gt=0, le=100_000)
    traslados: List[TrasladoInSchema] = Field([], max_length=5)  # modo vigente: maestros, materiales, flete, camión y camión de cemento
    tarifas_personalizadas: Dict[str, float] = {}  # tarifas cambiadas solo para esta cotización
    arriendos: List[ArriendoInSchema] = Field([], max_length=30)


class CalculoInSchema(_ValidaCalculoMixin, Schema):
    """Datos para calcular el valor de un proyecto sin guardarlo (vista previa del cotizador)."""
    superficie_m2: float
    distancia_km: float = 0
    base_terreno_id: Optional[int] = None
    revestimiento_id: Optional[int] = None
    separacion_cm: int = 40
    ganancia_m2: Optional[float] = Field(None, ge=0, le=10_000_000)
    m2_vigas_vista: float = Field(0, ge=0, le=10000)
    tipo_proyecto: str = "CASA"
    radier_m2: Optional[float] = Field(None, ge=0, le=1_000_000)  # $/m² del radier
    materiales: List[MaterialAdicionalInSchema] = Field([], max_length=60)
    maestros: List[ManoObraInSchema] = Field([], max_length=30)
    modo_lista: bool = False
    modo_tarifas: bool = False
    n_trabajadores: int = Field(0, ge=0, le=100)
    dias_obra: int = Field(0, ge=0, le=365)
    lleva_radier: bool = False
    tarifa_radier_m2: Optional[float] = Field(None, ge=0, le=1_000_000)
    precio_litro: Optional[float] = Field(None, gt=0, le=100_000)
    traslados: List[TrasladoInSchema] = Field([], max_length=5)
    tarifas_personalizadas: Dict[str, float] = {}
    arriendos: List[ArriendoInSchema] = Field([], max_length=30)


class NivelacionInSchema(Schema):
    """Nivelación del terreno tras la visita: espesor del estabilizado y quién pone el árido."""
    espesor_cm: float
    superficie_m2: Optional[float] = None  # por defecto, la superficie de la cotización
    arido_empresa: bool = True
    aplicar: bool = False  # False = solo calcular (vista previa)


class CotizacionEditSchema(ContactoMixin, Schema):
    """Edición de una cotización ya emitida."""
    cliente_nombre: Optional[str] = None
    cliente_telefono: Optional[str] = None
    cliente_rut: Optional[str] = None
    direccion_terreno: Optional[str] = None
    superficie_m2: Optional[float] = Field(None, gt=0, le=10000)
    distancia_flete_km: Optional[float] = Field(None, ge=0, le=3000)
    base_terreno_id: Optional[int] = None
    revestimiento_id: Optional[int] = None
    m2_vigas_vista: Optional[float] = Field(None, ge=0, le=10000)
    ganancia_m2: Optional[float] = Field(None, ge=0, le=10_000_000)
    radier_m2: Optional[float] = Field(None, ge=0, le=1_000_000)  # $/m² del radier
    ajuste_monto: Optional[float] = Field(None, ge=-1_000_000_000, le=1_000_000_000)  # ajuste manual al total (+/-), se suma al cálculo
    n_trabajadores: Optional[int] = Field(None, ge=0, le=100)
    dias_obra: Optional[int] = Field(None, ge=0, le=365)
    lleva_radier: Optional[bool] = None
    tarifa_radier_m2: Optional[float] = Field(None, ge=0, le=1_000_000)
    precio_litro: Optional[float] = Field(None, gt=0, le=100_000)
    tarifas_personalizadas: Optional[Dict[str, float]] = None  # reemplaza las tarifas propias de la cotización ({} = todas las vigentes)
    arriendos: Optional[List[ArriendoInSchema]] = Field(None, max_length=30)  # reemplaza los arriendos de la cotización
    motivo: Optional[str] = None
    aplicar: bool = False  # False = solo vista previa

    @field_validator("tarifas_personalizadas")
    @classmethod
    def _tarifas(cls, x):
        return None if x is None else calculo.validar_tarifas_personalizadas(x)

    @field_validator("arriendos")
    @classmethod
    def _arriendos(cls, x):
        return _arriendos_unicos(x)


class CotizacionEstadoUpdateSchema(Schema):
    estado: str  # 'BORRADOR', 'ACEPTADA', 'FINALIZADA'


class DetalleCotizacionInsumoSchema(Schema):
    id: int
    cotizacion_id: int
    catalogo_tipo_id: int
    catalogo_tipo: Optional[CatalogoTipoSchema] = None
    etapa_obra: str
    cantidad_calculada: float
    subtotal_costo: float
    es_adicional: bool = False
    mano_obra_m2: float = 0


class ArriendoCotizacionSchema(Schema):
    tipo_id: int
    nombre: str
    cantidad: int
    dias: int
    precio_dia: float

    @staticmethod
    def resolve_nombre(obj):
        return obj.tipo.nombre


class CotizacionSchema(Schema):
    """Una cotización con sus montos y datos del cálculo (listado y respuesta al crear)."""
    id: int
    codigo_cotizacion: str
    token_publico: uuid.UUID
    cliente_nombre: str
    cliente_telefono: Optional[str] = None
    cliente_rut: Optional[str] = None
    direccion_terreno: str
    superficie_m2: float
    distancia_flete_km: float
    base_terreno_id: Optional[int] = None
    base_terreno: Optional[CatalogoTipoSchema] = None
    revestimiento_id: Optional[int] = None
    revestimiento: Optional[CatalogoTipoSchema] = None
    costo_materiales: float
    costo_mano_obra: float
    costo_flete: float
    costo_total: float
    estado: str
    tipo_proyecto: str = "CASA"
    nivelacion_modalidad: str = ""
    nivelacion_m3: float = 0
    costo_nivelacion: float = 0
    costo_arriendos: float = 0
    ganancia_m2: float = 0
    m2_vigas_vista: float = 0
    tarifas_personalizadas: Dict[str, float] = {}
    radier_m2: float = 0
    ajuste_monto: float = 0
    iva_pct: float = 19  # IVA (%) con que se emitió: desglose neto / IVA del total
    modo_lista: bool = False
    modo_tarifas: bool = False
    n_trabajadores: int = 0
    dias_obra: int = 0
    lleva_radier: bool = False
    tarifa_radier_m2: float = 35000
    precio_litro: float = 1650
    fecha_creacion: datetime
    vence_el: Optional[datetime] = None
    usuario_id: int
    usuario: Optional[UsuarioSchema] = None


class CotizacionDetalladaSchema(CotizacionSchema):
    """Ficha completa del panel: la cotización con sus hitos, materiales y obra."""
    tiene_contrato: bool = False
    hitos_pago: List[HitoPagoSchema] = []
    detalles_insumo: List[DetalleCotizacionInsumoSchema] = []
    arriendos: List[ArriendoCotizacionSchema] = []
    obras_ejecucion: List[ObraEjecucionSchema] = []

    @staticmethod
    def resolve_tiene_contrato(obj):
        return obj.contrato_notarial_existe()


class CotizacionPublicaSchema(Schema):
    """Lo que ve el cliente: resumen general del proyecto."""
    id: int
    codigo_cotizacion: str
    cliente_nombre: str
    cliente_telefono: Optional[str] = None
    direccion_terreno: str
    superficie_m2: float
    costo_total: float
    iva_pct: float = 19  # IVA (%) con que se emitió, para desglosar neto e IVA en la ficha
    estado: str
    tipo_proyecto: str = "CASA"
    nivelacion_modalidad: str = ""
    nivelacion_m3: float = 0
    fecha_creacion: datetime
    hitos_pago: List[HitoPagoPublicoSchema] = []
    avance: float = 0  # % de avance de la obra
    tiene_contrato: bool = False

    @staticmethod
    def resolve_tiene_contrato(obj):
        return obj.contrato_notarial_existe()

    @staticmethod
    def resolve_avance(obj):
        obra = obj.obras_ejecucion.all()[0] if obj.obras_ejecucion.all() else None
        return float(obra.porcentaje_avance_real) if obra else 0


class CotizacionesPaginaSchema(Schema):
    """Una página del listado de proyectos."""
    items: List[CotizacionSchema]
    total: int
    pagina: int
    por_pagina: int
    conteos: Dict[str, int]
    resumen: Dict[str, int]


class CambioCotizacionSchema(Schema):
    """Un reajuste del monto en el historial de la cotización."""
    id: int
    fecha: datetime
    usuario: str
    total_anterior: float
    total_nuevo: float
    motivo: str
