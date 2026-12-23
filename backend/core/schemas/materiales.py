"""Schemas de proveedores, catálogo de materiales y tarifas del cálculo."""
from datetime import datetime
from typing import Optional

from ninja import Schema
from pydantic import Field, field_validator

from ..dominio import calculo
from ..dominio import validadores as v
from .comun import opcional

# Unidades de medida aceptadas para un material
UNIDADES = ("UN", "M2", "ML", "M3", "KG", "SACO", "CAJA", "ROLLO", "PLANCHA", "BOLSA", "LT", "GL", "PAR")


# --- Proveedores ---
class ProveedorSchema(Schema):
    id: int
    rut_empresa: str
    razon_social: str
    contacto_nombre: Optional[str] = None
    telefono: Optional[str] = None
    email: Optional[str] = None
    activo: bool


class ProveedorInSchema(Schema):
    """Alta o edición de un proveedor: valida RUT, razón social y contacto."""
    rut_empresa: str
    razon_social: str
    contacto_nombre: Optional[str] = None
    telefono: Optional[str] = None
    email: Optional[str] = None
    activo: bool = True

    @field_validator("rut_empresa")
    @classmethod
    def _rut(cls, x):
        return v.normalizar_rut(x)

    @field_validator("razon_social")
    @classmethod
    def _razon(cls, x):
        return v.texto(x, "La razón social", 2, 150)

    @field_validator("contacto_nombre")
    @classmethod
    def _contacto(cls, x):
        return v.texto(x, "El nombre de contacto", 2, 100) if x and x.strip() else None

    @field_validator("telefono")
    @classmethod
    def _tel(cls, x):
        return opcional(v.normalizar_telefono)(x)

    @field_validator("email")
    @classmethod
    def _mail(cls, x):
        return opcional(v.validar_email)(x)


# --- Catálogo de materiales (tabla catalogo_tipo) ---
class CatalogoTipoSchema(Schema):
    id: int
    categoria: str
    nombre: str
    descripcion: Optional[str] = None
    unidad_medida: str
    precio_base_unitario: float
    proveedor_id: Optional[int] = None
    proveedor: Optional[ProveedorSchema] = None
    etapa_obra: str = ''
    rendimiento_m2: float = 0
    fuente_url: str = ''
    precio_actualizado_en: Optional[datetime] = None
    m2_por_unidad: float = 0
    mano_obra_m2: float = 0
    precio_lista: Optional[float] = None
    precio_normal: Optional[float] = None
    descuento_pct: float = 0
    costo_neto: Optional[float] = None
    verificado: bool = False
    ultimo_error: str = ''
    activo: bool
    precio_neto: float = 0  # lo que cuesta al cotizar: precio unitario menos el descuento del propio material

    @staticmethod
    def resolve_precio_neto(obj):
        return float(calculo.costo_neto(obj.precio_base_unitario, obj.descuento_pct))


class CatalogoTipoInSchema(Schema):
    """Alta o edición de un material."""
    categoria: str = Field(min_length=2, max_length=50)
    nombre: str = Field('', max_length=150)
    descripcion: Optional[str] = Field(None, max_length=2000)
    unidad_medida: str = Field('UN', max_length=20)
    precio_base_unitario: float = Field(0.00, ge=0, le=1_000_000_000)
    descuento_pct: float = Field(0, ge=0, le=100)  # descuento propio de este material (convenio u oferta); 0 = sin descuento
    proveedor_id: Optional[int] = None
    etapa_obra: str = Field('', max_length=50)
    rendimiento_m2: float = Field(0, ge=0, le=100_000)
    fuente_url: str = Field('', max_length=500)
    m2_por_unidad: float = Field(0, ge=0, le=100_000)
    mano_obra_m2: float = Field(0, ge=0, le=1_000_000)  # mano de obra por m² instalado (0 = no aplica)
    verificado: bool = False
    activo: bool = True

    @field_validator("fuente_url")
    @classmethod
    def _url(cls, x):
        x = (x or "").strip()
        if x.startswith("http://"):  # las tiendas atienden por https: la ficha se guarda así y nunca se pide por http
            x = "https://" + x[len("http://"):]
        if x and not x.startswith("https://"):
            raise ValueError("La dirección de la ficha debe comenzar con http:// o https://")
        return x

    @field_validator("nombre")
    @classmethod
    def _nombre(cls, x):
        return v.texto(x, "El nombre", 2, 150) if x and x.strip() else ""

    @field_validator("unidad_medida")
    @classmethod
    def _unidad(cls, x):
        u = (x or "").strip().upper()
        if u not in UNIDADES:
            raise ValueError("Elija la unidad de medida del material (unidad, m², metro lineal, kg, saco, caja, rollo, plancha…).")
        return u


class InsumoSchema(Schema):
    """Fila de la tabla 'Materiales y precios': precio de lista, descuento vigente y costo neto final (CLP)."""
    id: int
    categoria: str
    nombre: str
    proveedor_id: Optional[int] = None
    proveedor: Optional[str] = None
    unidad_medida: str
    url: str = ''
    sku: str = ''
    precio_base_unitario: float = 0  # precio cargado a mano (bases sin ficha de tienda)
    precio_lista: Optional[float] = None  # lo que cobra hoy la tienda (con su oferta, si hay)
    precio_normal: Optional[float] = None  # precio tachado de la tienda cuando tiene oferta
    oferta_tienda_pct: Optional[float] = None  # % de la oferta de la tienda (sale de los dos precios anteriores)
    descuento_pct: float = 0  # descuento de la empresa (convenio), se resta sobre el precio de lista
    costo_neto: Optional[float] = None
    m2_por_unidad: float = 0
    neto_por_m2: Optional[float] = None  # solo revestimientos: costo neto por m² (lo que usa la cotización)
    mano_obra_m2: float = 0
    actualizado_en: Optional[datetime] = None
    verificado: bool = False
    activo: bool
    sin_stock: bool = False  # la tienda lo muestra agotado: la lectura lo desactivó y lo reactiva cuando vuelva
    ultimo_error: str = ''


# --- Tarifas del cálculo ---
class TarifaSchema(Schema):
    """Una tarifa con su valor vigente, el de fábrica y si la empresa la cambió."""
    clave: str
    grupo: str
    nombre: str
    unidad: str
    descripcion: str
    valor: float
    valor_de_fabrica: float
    modificada: bool


class TarifaInSchema(Schema):
    """Nuevo valor de una tarifa (o de un precio por litro de combustible)."""
    valor: float = Field(ge=0, le=1_000_000_000)


class TipoArriendoSchema(Schema):
    """Equipo que se arrienda para las obras, con su valor por día por defecto."""
    id: int
    nombre: str
    precio_dia: float
    activo: bool


class TipoArriendoInSchema(Schema):
    """Crear o editar un tipo de arriendo."""
    nombre: str = Field(min_length=2, max_length=80)
    precio_dia: float = Field(ge=0, le=100_000_000)
    activo: bool = True

    @field_validator("nombre")
    @classmethod
    def _nombre(cls, x):
        x = " ".join(x.split())
        if len(x) < 2:
            raise ValueError("Escriba el nombre del arriendo.")
        return x
