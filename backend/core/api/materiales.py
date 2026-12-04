"""Catálogo de materiales (tabla catalogo_tipo) y actualización de sus precios desde las tiendas."""
from typing import List, Optional

from ninja import Router

from ..models import CatalogoTipo, Usuario
from ..schemas import CatalogoTipoInSchema, CatalogoTipoSchema, InsumoSchema, MessageSchema
from ..servicios import precios
from ..servicios.cotizador import costo_neto_item
from .autenticacion import AuthBearer, AuthPermiso, CronToken
from .comun import mensaje_error

router = Router(tags=["Materiales"])


# ==============================================================================
# PRECIOS DE MERCADO (lectura 1 a 1 de las fichas de producto)
# ==============================================================================
@router.get("/insumos/", response=List[InsumoSchema], auth=AuthBearer())
def listar_insumos(request, categoria: Optional[str] = None, activo: Optional[bool] = None):
    """Materiales con precio de lista, descuento vigente y costo neto final, filtrables por categoría."""
    qs = CatalogoTipo.objects.select_related("proveedor").all()
    if categoria:
        qs = qs.filter(categoria__iexact=categoria)
    if activo is not None:
        qs = qs.filter(activo=activo)
    out = []
    for it in qs.order_by("categoria", "nombre"):
        desc = it.descuento_pct
        lista = it.precio_lista if it.precio_lista is not None else (it.precio_base_unitario or None)
        neto = it.costo_neto if it.costo_neto is not None else (precios.costo_neto(lista, desc) if lista else None)
        m2 = float(it.m2_por_unidad or 0)
        out.append({
            "id": it.id, "categoria": it.categoria, "nombre": it.nombre, "proveedor_id": it.proveedor_id,
            "proveedor": it.proveedor.razon_social if it.proveedor else None, "unidad_medida": it.unidad_medida,
            "url": it.fuente_url, "sku": it.sku, "precio_base_unitario": it.precio_base_unitario, "precio_lista": lista, "descuento_pct": desc, "costo_neto": neto,
            "m2_por_unidad": m2, "neto_por_m2": float(costo_neto_item(it)) if m2 > 0 else None,
            "mano_obra_m2": float(it.mano_obra_m2 or 0),
            "actualizado_en": it.precio_actualizado_en, "verificado": it.verificado, "activo": it.activo,
            "ultimo_error": it.ultimo_error,
        })
    return out


@router.post("/insumos/actualizar-precios", response={202: MessageSchema, 409: MessageSchema},
             auth=[AuthBearer(), CronToken()])
def actualizar_precios_insumos(request):
    """Fuerza la actualización de precios (también la llama el planificador semanal con X-Cron-Token)."""
    quien = request.auth if isinstance(request.auth, Usuario) else None  # con X-Cron-Token es el planificador
    if not precios.iniciar_actualizacion(usuario=quien):
        return 409, {"message": "Ya hay una actualización en curso."}
    return 202, {"message": "Actualización iniciada."}


@router.get("/insumos/actualizar-precios/estado", response=dict, auth=[AuthBearer(), CronToken()])
def estado_actualizacion_precios(request):
    """Avance de la actualización en curso, fecha de la última y categorías sin precios de tienda."""
    return {**precios.estado_actualizacion(),
            "ultima_actualizacion": precios.ultima_actualizacion(),
            "grupos_sin_cobertura": precios.grupos_sin_cobertura()}


# ==============================================================================
# CATÁLOGO DE MATERIALES (alta, edición y baja)
# ==============================================================================
@router.get("/catalogo-tipos/", response=List[CatalogoTipoSchema], auth=AuthBearer())
def listar_catalogo_tipos(request, categoria: Optional[str] = None, activo: Optional[bool] = None):
    """Materiales del catálogo, filtrables por categoría y por activos."""
    qs = CatalogoTipo.objects.select_related("proveedor").all()
    if categoria:
        qs = qs.filter(categoria__iexact=categoria)
    if activo is not None:
        qs = qs.filter(activo=activo)
    return qs.order_by("categoria", "nombre")


@router.get("/catalogo-tipos/categorias/", response=List[str], auth=AuthBearer())
def listar_categorias_disponibles(request):
    """Categorías que tienen al menos un material."""
    categorias = CatalogoTipo.objects.values_list("categoria", flat=True).distinct()
    return list(categorias)


@router.post("/catalogo-tipos/", response={200: CatalogoTipoSchema, 400: MessageSchema}, auth=AuthPermiso("editar_materiales"))
def crear_catalogo_tipo(request, data: CatalogoTipoInSchema):
    """Agrega un material. Si trae la URL de la tienda, el precio, el proveedor y las medidas se leen de la ficha."""
    try:
        item = CatalogoTipo(**data.dict())
        if item.fuente_url:  # el precio, el proveedor y las medidas salen de la ficha de la tienda
            precios.completar_desde_ficha(item)
        elif not item.nombre:
            return 400, {"message": "Indique el nombre del material."}
        item.save()
        return 200, item
    except Exception as e:
        return 400, {"message": mensaje_error(e)}


@router.put("/catalogo-tipos/{catalogo_id}", response={200: CatalogoTipoSchema, 404: MessageSchema, 400: MessageSchema}, auth=AuthPermiso("editar_materiales"))
def actualizar_catalogo_tipo(request, catalogo_id: int, data: CatalogoTipoInSchema):
    """Edita un material. Si cambia la ficha de la tienda (o se confirma el producto), se vuelve a leer."""
    try:
        item = CatalogoTipo.objects.get(id=catalogo_id)
        url_antes, verificado_antes = item.fuente_url, item.verificado
        for attr, value in data.dict(exclude_unset=True).items():
            setattr(item, attr, value)
        # Si cambia la ficha o el usuario confirma el producto, se vuelve a leer y se acepta lo que muestre hoy.
        if item.fuente_url and (item.fuente_url != url_antes or (item.verificado and not verificado_antes)):
            item.sku = ""
            precios.completar_desde_ficha(item)
        if item.fuente_url and item.precio_lista:  # con ficha el neto se guarda: se rehace si cambió el descuento de la empresa
            item.costo_neto = precios.costo_neto(item.precio_lista, item.descuento_pct or 0)
        item.save()
        return 200, item
    except CatalogoTipo.DoesNotExist:
        return 404, {"message": "Elemento de catálogo no encontrado"}
    except Exception as e:
        return 400, {"message": mensaje_error(e)}


@router.delete("/catalogo-tipos/{catalogo_id}", response={200: MessageSchema, 404: MessageSchema, 400: MessageSchema}, auth=AuthPermiso("editar_materiales"))
def eliminar_catalogo_tipo(request, catalogo_id: int):
    """Elimina un material del catálogo."""
    try:
        catalogo = CatalogoTipo.objects.get(id=catalogo_id)
        catalogo.delete()
        return 200, {"message": "Elemento de catálogo eliminado correctamente"}
    except CatalogoTipo.DoesNotExist:
        return 404, {"message": "Elemento de catálogo no encontrado"}
    except Exception as e:
        return 400, {"message": f"No se puede eliminar: {mensaje_error(e)}"}
