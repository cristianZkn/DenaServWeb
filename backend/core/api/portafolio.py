"""Portafolio de obras terminadas y catálogo de casas prediseñadas (ambos se muestran en la página pública)."""
from typing import List

from django.db import transaction
from django.db.models import Prefetch
from ninja import Router

from ..models import CasaCatalogo, CasaCatalogoImagen, PortafolioImagen, PortafolioProyecto
from ..schemas import (CasaCatalogoInSchema, CasaCatalogoSchema, CasaCatalogoUpdateSchema, MessageSchema, PortafolioProyectoInSchema,
                       PortafolioProyectoSchema, PortafolioProyectoUpdateSchema)
from ..seguridad import permisos
from .autenticacion import AuthBearer, AuthPermiso, PermisoDenegado
from .comun import MAX_IMAGENES, decodificar_imagen, mensaje_error, responder_imagen

router = Router(tags=["Portafolio y casas"])


# ==============================================================================
# PORTAFOLIO DE OBRAS
# ==============================================================================
def _guardar_imagenes(proyecto, data_urls):
    """Guarda las fotos nuevas de una obra, respetando el máximo (la portada por URL también cuenta)."""
    existentes = proyecto.imagenes.count()
    if existentes + (1 if proyecto.imagen_url else 0) + len(data_urls) > MAX_IMAGENES:
        raise ValueError(f"Un proyecto admite hasta {MAX_IMAGENES} imágenes.")
    for n, du in enumerate(data_urls, start=existentes):
        mime, contenido = decodificar_imagen(du)
        PortafolioImagen.objects.create(proyecto=proyecto, contenido=contenido, tipo_mime=mime, orden=n)


def _portafolio():
    """Obras con sus fotos, sin leer los bytes de cada foto (solo se necesita el id para su dirección)."""
    fotos = Prefetch("imagenes", queryset=PortafolioImagen.objects.defer("contenido"))
    return PortafolioProyecto.objects.select_related("cotizacion__revestimiento").prefetch_related(fotos).order_by("-id")


@router.get("/portafolio/", response=List[PortafolioProyectoSchema])
def listar_portafolio(request):
    """Obras publicadas (página pública, sin sesión)."""
    return _portafolio().filter(publicado=True)


@router.get("/portafolio/admin/", response=List[PortafolioProyectoSchema], auth=AuthBearer())
def listar_portafolio_admin(request):
    """Todas las obras, también las ocultas (panel)."""
    return _portafolio()


@router.get("/portafolio/imagenes/{imagen_id}/")
def servir_imagen_portafolio(request, imagen_id: int):
    """Una foto del portafolio (pública)."""
    return responder_imagen(PortafolioImagen.objects.filter(id=imagen_id).first(), "public, max-age=86400")


@router.post("/portafolio/", response={200: PortafolioProyectoSchema, 400: MessageSchema}, auth=AuthPermiso("editar_portafolio"))
def crear_proyecto_portafolio(request, data: PortafolioProyectoInSchema):
    """Agrega una obra al portafolio con sus fotos."""
    try:
        with transaction.atomic():
            proyecto = PortafolioProyecto.objects.create(**data.dict(exclude={"imagenes"}))
            _guardar_imagenes(proyecto, data.imagenes)
        return 200, proyecto
    except Exception as e:
        return 400, {"message": mensaje_error(e)}


@router.patch("/portafolio/{proyecto_id}/", response={200: PortafolioProyectoSchema, 404: MessageSchema, 400: MessageSchema}, auth=AuthBearer())
def editar_proyecto_portafolio(request, proyecto_id: int, data: PortafolioProyectoUpdateSchema):
    """Edita una obra. Sin el permiso «editar_portafolio» solo se puede ocultar o publicar."""
    proyecto = PortafolioProyecto.objects.filter(id=proyecto_id).first()
    if not proyecto:
        return 404, {"message": "Proyecto no encontrado"}
    if set(data.dict(exclude_unset=True)) != {"publicado"} and not permisos.permitido(request.auth, "editar_portafolio"):
        raise PermisoDenegado("Su rol (Operador) solo puede ocultar o publicar proyectos del portafolio.")
    try:
        with transaction.atomic():
            for k, v in data.dict(exclude_unset=True, exclude={"agregar_imagenes", "quitar_imagenes", "quitar_portada"}).items():
                setattr(proyecto, k, v)
            if data.quitar_portada:
                proyecto.imagen_url = None
            proyecto.save()
            proyecto.imagenes.filter(id__in=data.quitar_imagenes).delete()
            _guardar_imagenes(proyecto, data.agregar_imagenes)
        return 200, proyecto
    except ValueError as e:
        return 400, {"message": mensaje_error(e)}


@router.delete("/portafolio/{proyecto_id}/", response={200: MessageSchema, 404: MessageSchema}, auth=AuthPermiso("editar_portafolio"))
def eliminar_proyecto_portafolio(request, proyecto_id: int):
    """Quita una obra del portafolio."""
    n, _ = PortafolioProyecto.objects.filter(id=proyecto_id).delete()
    return (200, {"message": "Proyecto eliminado"}) if n else (404, {"message": "Proyecto no encontrado"})


# ==============================================================================
# CATÁLOGO DE CASAS PREDISEÑADAS
# ==============================================================================
def _guardar_imagenes_casa(casa, data_urls):
    """Guarda las fotos nuevas de una casa, respetando el máximo."""
    existentes = casa.imagenes.count()
    if existentes + len(data_urls) > MAX_IMAGENES:
        raise ValueError(f"Una casa admite hasta {MAX_IMAGENES} imágenes.")
    for n, du in enumerate(data_urls, start=existentes):
        mime, contenido = decodificar_imagen(du)
        CasaCatalogoImagen.objects.create(casa=casa, contenido=contenido, tipo_mime=mime, orden=n)


def _catalogo_casas():
    """Casas con sus fotos, sin leer los bytes de cada foto."""
    return CasaCatalogo.objects.prefetch_related(Prefetch("imagenes", queryset=CasaCatalogoImagen.objects.defer("contenido")))


@router.get("/catalogo-casas/", response=List[CasaCatalogoSchema])
def listar_catalogo_casas(request):
    """Casas publicadas (página pública, sin sesión)."""
    return _catalogo_casas().filter(publicado=True)


@router.get("/catalogo-casas/admin/", response=List[CasaCatalogoSchema], auth=AuthBearer())
def listar_catalogo_casas_admin(request):
    """Todas las casas, también las ocultas (panel)."""
    return _catalogo_casas()


@router.get("/catalogo-casas/imagenes/{imagen_id}/")
def servir_imagen_casa(request, imagen_id: int):
    """Una foto del catálogo de casas (pública)."""
    return responder_imagen(CasaCatalogoImagen.objects.filter(id=imagen_id).first(), "public, max-age=86400")


@router.post("/catalogo-casas/", response={200: CasaCatalogoSchema, 400: MessageSchema}, auth=AuthPermiso("editar_casas"))
def crear_casa_catalogo(request, data: CasaCatalogoInSchema):
    """Agrega una casa al catálogo con sus fotos."""
    try:
        with transaction.atomic():
            campos = data.dict(exclude={"imagenes", "incluye"})
            casa = CasaCatalogo.objects.create(**campos, incluye="\n".join(data.incluye))
            _guardar_imagenes_casa(casa, data.imagenes)
        return 200, casa
    except Exception as e:
        return 400, {"message": mensaje_error(e)}


@router.patch("/catalogo-casas/{casa_id}/", response={200: CasaCatalogoSchema, 404: MessageSchema, 400: MessageSchema}, auth=AuthBearer())
def editar_casa_catalogo(request, casa_id: int, data: CasaCatalogoUpdateSchema):
    """Edita una casa. Sin el permiso «editar_casas» solo se puede ocultar o publicar."""
    casa = CasaCatalogo.objects.filter(id=casa_id).first()
    if not casa:
        return 404, {"message": "Casa no encontrada"}
    if set(data.dict(exclude_unset=True)) != {"publicado"} and not permisos.permitido(request.auth, "editar_casas"):
        raise PermisoDenegado("Su rol (Operador) solo puede ocultar o publicar casas del catálogo.")
    try:
        with transaction.atomic():
            for k, val in data.dict(exclude_unset=True, exclude={"agregar_imagenes", "quitar_imagenes", "incluye"}).items():
                if val is not None:
                    setattr(casa, k, val)
            if data.incluye is not None:
                casa.incluye = "\n".join(data.incluye)
            casa.save()
            casa.imagenes.filter(id__in=data.quitar_imagenes).delete()
            _guardar_imagenes_casa(casa, data.agregar_imagenes)
        return 200, casa
    except Exception as e:
        return 400, {"message": mensaje_error(e)}


@router.delete("/catalogo-casas/{casa_id}/", response={200: MessageSchema, 404: MessageSchema}, auth=AuthPermiso("editar_casas"))
def eliminar_casa_catalogo(request, casa_id: int):
    """Quita una casa del catálogo."""
    n, _ = CasaCatalogo.objects.filter(id=casa_id).delete()
    return (200, {"message": "Casa eliminada"}) if n else (404, {"message": "Casa no encontrada"})
