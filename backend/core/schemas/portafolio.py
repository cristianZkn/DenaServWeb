"""Schemas del portafolio de obras y del catálogo de casas (página pública)."""
from typing import List, Optional
from urllib.parse import quote

from django.conf import settings
from ninja import Schema
from pydantic import Field, field_validator

from ..dominio import validadores as v

# Viñetas que puede llevar una obra del portafolio ("" = sin viñeta)
ETIQUETAS_PORTAFOLIO = ("", "NUEVO", "DESTACADO", "ENTREGADO", "EN_CONSTRUCCION")


def _etiqueta_valida(x):
    """La viñeta si es una de las permitidas; ValueError si no."""
    if x not in ETIQUETAS_PORTAFOLIO:
        raise ValueError("La viñeta debe ser nuevo, destacado, entregado o en construcción.")
    return x


def _caracteristicas(lista):
    """Las características de una casa ya validadas (máximo 8, de 2 a 120 caracteres cada una)."""
    if len(lista) > 8:
        raise ValueError("Se admiten hasta 8 características por casa.")
    return [v.texto(x, "Cada característica", 2, 120) for x in lista if x and x.strip()]


# ==============================================================================
# PORTAFOLIO DE OBRAS
# ==============================================================================
class PortafolioProyectoSchema(Schema):
    """Una obra del portafolio con sus fotos y el enlace de WhatsApp para consultar por ella."""
    id: int
    titulo: str
    descripcion: Optional[str] = None
    ubicacion_comuna: Optional[str] = None
    imagen_url: Optional[str] = None
    publicado: bool
    etiqueta: str = ""
    cotizacion_id: Optional[int] = None
    whatsapp_url: Optional[str] = None
    imagenes: List[str] = []
    superficie_m2: Optional[float] = None
    revestimiento: Optional[str] = None

    @staticmethod
    def resolve_superficie_m2(obj):
        return float(obj.cotizacion.superficie_m2) if obj.cotizacion else None

    @staticmethod
    def resolve_revestimiento(obj):
        return obj.cotizacion.revestimiento.nombre if obj.cotizacion and obj.cotizacion.revestimiento else None

    @staticmethod
    def resolve_imagenes(obj):
        # La foto externa (imagen_url, de obras cargadas antes de subir fotos) va primero y se conserva al agregar fotos nuevas.
        urls = [f"/api/portafolio/imagenes/{i.id}/" for i in obj.imagenes.all()]
        return ([obj.imagen_url] if obj.imagen_url else []) + urls

    @staticmethod
    def resolve_whatsapp_url(obj):
        # RFS-17: enlace wa.me con mensaje prellenado (modelo, m² y revestimiento si hay cotización asociada).
        c = obj.cotizacion
        detalle = f"{obj.titulo}"
        if c:
            detalle += f", {c.superficie_m2} m²"
            if c.revestimiento:
                detalle += f", revestimiento {c.revestimiento.nombre}"
        texto = f"Hola, me interesa una casa como esta: {detalle}"
        return f"https://wa.me/{settings.WHATSAPP_NUMERO}?text={quote(texto)}"


class PortafolioProyectoInSchema(Schema):
    """Obra nueva del portafolio con sus fotos."""
    titulo: str = Field(min_length=3, max_length=150)
    descripcion: Optional[str] = Field(None, max_length=2000)
    ubicacion_comuna: Optional[str] = Field(None, max_length=100)
    imagen_url: Optional[str] = None
    publicado: bool = True
    etiqueta: str = ""
    cotizacion_id: Optional[int] = None
    imagenes: List[str] = []  # imágenes como data URL (data:image/jpeg;base64,...)

    @field_validator("etiqueta")
    @classmethod
    def _etiqueta(cls, x):
        return _etiqueta_valida(x)

    @field_validator("imagen_url")
    @classmethod
    def _imagen_url(cls, x):
        x = (x or "").strip()
        if x and not x.startswith(("http://", "https://")):
            raise ValueError("La dirección de la imagen debe comenzar con http:// o https://")
        return x or None


class PortafolioProyectoUpdateSchema(Schema):
    """Cambios a una obra: solo se envían los campos que cambian, más las fotos que se agregan o quitan."""
    titulo: Optional[str] = Field(None, min_length=3, max_length=150)
    descripcion: Optional[str] = Field(None, max_length=2000)
    ubicacion_comuna: Optional[str] = Field(None, max_length=100)
    publicado: Optional[bool] = None
    etiqueta: Optional[str] = None
    agregar_imagenes: List[str] = []
    quitar_imagenes: List[int] = []
    quitar_portada: bool = False  # quita la foto externa (imagen_url)

    @field_validator("etiqueta")
    @classmethod
    def _etiqueta(cls, x):
        return _etiqueta_valida(x or "")


# ==============================================================================
# CATÁLOGO DE CASAS PREDISEÑADAS
# ==============================================================================
class CasaCatalogoSchema(Schema):
    """Una casa del catálogo con sus características y fotos."""
    id: int
    nombre: str
    etiqueta: str = ""
    m2: int = 0
    dormitorios: int = 0
    banos: int = 0
    resumen: str = ""
    ideal: str = ""
    incluye: List[str] = []
    personalizado: bool = False
    publicado: bool = True
    orden: int = 0
    imagenes: List[str] = []

    @staticmethod
    def resolve_incluye(obj):
        return [x for x in obj.incluye.splitlines() if x.strip()]

    @staticmethod
    def resolve_imagenes(obj):
        return [f"/api/catalogo-casas/imagenes/{i.id}/" for i in obj.imagenes.all()]


class CasaCatalogoInSchema(Schema):
    """Casa nueva del catálogo con sus fotos."""
    nombre: str
    etiqueta: str = ""
    m2: int = Field(0, ge=0, le=1000)
    dormitorios: int = Field(0, ge=0, le=20)
    banos: int = Field(0, ge=0, le=20)
    resumen: str = ""
    ideal: str = ""
    incluye: List[str] = []
    personalizado: bool = False
    publicado: bool = True
    orden: int = Field(0, ge=0, le=999)
    imagenes: List[str] = []  # data URL (data:image/jpeg;base64,...)

    @field_validator("nombre")
    @classmethod
    def _nombre(cls, x):
        return v.texto(x, "El nombre", 3, 100)

    @field_validator("etiqueta")
    @classmethod
    def _etiqueta(cls, x):
        return v.texto(x, "La viñeta", 0, 30)

    @field_validator("resumen")
    @classmethod
    def _resumen(cls, x):
        return v.texto(x, "La descripción", 0, 600)

    @field_validator("ideal")
    @classmethod
    def _ideal(cls, x):
        return v.texto(x, "«Ideal para»", 0, 200)

    @field_validator("incluye")
    @classmethod
    def _incluye(cls, x):
        return _caracteristicas(x)


class CasaCatalogoUpdateSchema(Schema):
    """Cambios a una casa: solo se envían los campos que cambian, más las fotos que se agregan o quitan."""
    nombre: Optional[str] = None
    etiqueta: Optional[str] = None
    m2: Optional[int] = Field(None, ge=0, le=1000)
    dormitorios: Optional[int] = Field(None, ge=0, le=20)
    banos: Optional[int] = Field(None, ge=0, le=20)
    resumen: Optional[str] = None
    ideal: Optional[str] = None
    incluye: Optional[List[str]] = None
    personalizado: Optional[bool] = None
    publicado: Optional[bool] = None
    orden: Optional[int] = Field(None, ge=0, le=999)
    agregar_imagenes: List[str] = []
    quitar_imagenes: List[int] = []

    @field_validator("nombre")
    @classmethod
    def _nombre(cls, x):
        return None if x is None else v.texto(x, "El nombre", 3, 100)

    @field_validator("etiqueta")
    @classmethod
    def _etiqueta(cls, x):
        return None if x is None else v.texto(x, "La viñeta", 0, 30)

    @field_validator("resumen")
    @classmethod
    def _resumen(cls, x):
        return None if x is None else v.texto(x, "La descripción", 0, 600)

    @field_validator("ideal")
    @classmethod
    def _ideal(cls, x):
        return None if x is None else v.texto(x, "«Ideal para»", 0, 200)

    @field_validator("incluye")
    @classmethod
    def _incluye(cls, x):
        return None if x is None else _caracteristicas(x)
