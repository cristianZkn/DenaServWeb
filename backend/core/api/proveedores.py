"""Proveedores de materiales (tiendas o empresas con convenio)."""
from typing import List

from ninja import Router

from ..models import Proveedor
from ..schemas import MessageSchema, ProveedorInSchema, ProveedorSchema
from .autenticacion import AuthBearer, AuthPermiso
from .comun import mensaje_error

router = Router(tags=["Proveedores"])


@router.get("/proveedores/", response=List[ProveedorSchema], auth=AuthBearer())
def listar_proveedores(request):
    """Todos los proveedores, ordenados por razón social."""
    return Proveedor.objects.all().order_by("razon_social")


@router.post("/proveedores/", response={200: ProveedorSchema, 400: MessageSchema}, auth=AuthPermiso("editar_proveedores"))
def crear_proveedor(request, data: ProveedorInSchema):
    """Agrega un proveedor (el RUT no se puede repetir)."""
    if Proveedor.objects.filter(rut_empresa=data.rut_empresa).exists():
        return 400, {"message": "Ya existe un proveedor con ese RUT."}
    try:
        proveedor = Proveedor.objects.create(**data.dict())
        return 200, proveedor
    except Exception as e:
        return 400, {"message": mensaje_error(e)}


@router.put("/proveedores/{proveedor_id}", response={200: ProveedorSchema, 404: MessageSchema, 400: MessageSchema}, auth=AuthPermiso("editar_proveedores"))
def actualizar_proveedor(request, proveedor_id: int, data: ProveedorInSchema):
    """Cambia los datos de un proveedor."""
    if Proveedor.objects.filter(rut_empresa=data.rut_empresa).exclude(id=proveedor_id).exists():
        return 400, {"message": "Ya existe otro proveedor con ese RUT."}
    try:
        proveedor = Proveedor.objects.get(id=proveedor_id)
        for attr, value in data.dict().items():
            setattr(proveedor, attr, value)
        proveedor.save()
        return 200, proveedor
    except Proveedor.DoesNotExist:
        return 404, {"message": "Proveedor no encontrado"}
    except Exception as e:
        return 400, {"message": mensaje_error(e)}


@router.delete("/proveedores/{proveedor_id}", response={200: MessageSchema, 404: MessageSchema, 400: MessageSchema}, auth=AuthPermiso("editar_proveedores"))
def eliminar_proveedor(request, proveedor_id: int):
    """Elimina un proveedor."""
    try:
        proveedor = Proveedor.objects.get(id=proveedor_id)
        proveedor.delete()
        return 200, {"message": "Proveedor eliminado correctamente"}
    except Proveedor.DoesNotExist:
        return 404, {"message": "Proveedor no encontrado"}
    except Exception as e:
        return 400, {"message": f"No se puede eliminar: {mensaje_error(e)}"}
