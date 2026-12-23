"""Administración (solo Admin): permisos del Operador, usuarios autorizados y registro de auditoría."""
from datetime import date, datetime, time, timedelta
from typing import Dict, List, Optional
from zoneinfo import ZoneInfo

from ninja import Body, Router

from ..models import BitacoraAvance, ContratoNotarial, Cotizacion, DetalleRegistro, HitoPago, ObraEjecucion, RegistroAuditoria, Usuario
from ..schemas import AuditoriaSchema, MessageSchema, PermisoSchema, UsuarioInSchema, UsuarioSchema
from ..seguridad import permisos
from .autenticacion import AuthAdmin

router = Router(tags=["Usuarios y permisos"])


# ==============================================================================
# PERMISOS DEL OPERADOR
# ==============================================================================
@router.get("/permisos/operador/", response=List[PermisoSchema], auth=AuthAdmin())
def listar_permisos_operador(request):
    """Lista de permisos del Operador con su estado actual."""
    return permisos.listado()


@router.put("/permisos/operador/", response={200: List[PermisoSchema], 400: MessageSchema}, auth=AuthAdmin())
def guardar_permisos_operador(request, data: Dict[str, bool] = Body(...)):
    """Recibe {clave: bool} con los permisos que cambian; los demás quedan como estaban."""
    try:
        permisos.guardar(data, request.auth)
    except ValueError as e:
        return 400, {"message": str(e)}
    return 200, permisos.listado()


# ==============================================================================
# USUARIOS AUTORIZADOS (correos que pueden ingresar al panel)
# ==============================================================================
@router.get("/usuarios/", response=List[UsuarioSchema], auth=AuthAdmin())
def listar_usuarios(request):
    """Todos los usuarios, ordenados por nombre."""
    return Usuario.objects.all().order_by("nombre_completo")


def _usuario_duplicado(data, excluir_id=None):
    """Mensaje de error si el correo o el RUN ya están en uso por otro usuario; None si no hay choque."""
    qs = Usuario.objects.exclude(id=excluir_id) if excluir_id else Usuario.objects.all()
    if qs.filter(email__iexact=data.email).exists():
        return "Ya existe un usuario con ese correo."
    if qs.filter(rut=data.rut).exists():
        return "Ya existe un usuario con ese RUN."
    return None


@router.post("/usuarios/", response={200: UsuarioSchema, 400: MessageSchema}, auth=AuthAdmin())
def crear_usuario(request, data: UsuarioInSchema):
    """Autoriza un correo nuevo para entrar al panel."""
    error = _usuario_duplicado(data)
    if error:
        return 400, {"message": error}
    return 200, Usuario.objects.create(**data.dict())


@router.put("/usuarios/{usuario_id}", response={200: UsuarioSchema, 400: MessageSchema, 404: MessageSchema}, auth=AuthAdmin())
def actualizar_usuario(request, usuario_id: int, data: UsuarioInSchema):
    """Cambia los datos, el rol o el acceso de un usuario."""
    usuario = Usuario.objects.filter(id=usuario_id).first()
    if not usuario:
        return 404, {"message": "Usuario no encontrado"}
    error = _usuario_duplicado(data, usuario_id)
    if error:
        return 400, {"message": error}
    if usuario.id == request.auth.id and not data.activo:
        return 400, {"message": "No puedes desactivar tu propio acceso."}
    if usuario.id == request.auth.id and data.rol != "ADMIN":
        return 400, {"message": "No puedes quitarte tu propio rol de Admin."}
    nuevos = data.dict()
    cambiados = [k for k, v in nuevos.items() if getattr(usuario, k) != v]
    if not cambiados:
        return 200, usuario
    # Rol y acceso son los cambios sensibles: la auditoría guarda el antes y el después, no solo el nombre del campo.
    sensibles = []
    if "rol" in cambiados:
        sensibles.append(f"Rol: {usuario.rol} → {nuevos['rol']}")
    if "activo" in cambiados:
        sensibles.append(f"Acceso: {'activo' if usuario.activo else 'inactivo'} → {'activo' if nuevos['activo'] else 'inactivo'}")
    for attr in cambiados:
        setattr(usuario, attr, nuevos[attr])
    usuario._detalle_auditoria = "; ".join(sensibles)
    usuario.save(update_fields=cambiados)
    return 200, usuario


@router.delete("/usuarios/{usuario_id}", response={200: MessageSchema, 400: MessageSchema, 404: MessageSchema}, auth=AuthAdmin())
def eliminar_usuario(request, usuario_id: int):
    """Elimina un usuario sin registros asociados (si tiene, se debe desactivar)."""
    usuario = Usuario.objects.filter(id=usuario_id).first()
    if not usuario:
        return 404, {"message": "Usuario no encontrado"}
    if usuario.id == request.auth.id:
        return 400, {"message": "No puedes eliminar tu propio acceso."}
    try:
        usuario.delete()
    except Exception:  # tiene cotizaciones u otros registros asociados (FK protegida)
        return 400, {"message": "Tiene registros asociados: desactívalo en lugar de eliminarlo."}
    return 200, {"message": "Usuario eliminado"}


# ==============================================================================
# AUDITORÍA
# ==============================================================================
_CHILE = ZoneInfo("America/Santiago")


@router.get("/auditoria/", response=List[AuditoriaSchema], auth=AuthAdmin())
def listar_auditoria(request, entidad: Optional[str] = None, usuario_id: Optional[int] = None, accion: Optional[str] = None,
                     limite: int = 100, desde: int = 0, fecha_desde: Optional[date] = None, fecha_hasta: Optional[date] = None):
    """Historial de cambios (quién, qué y cuándo), del más reciente al más antiguo, con filtros y paginación simple.
    Las fechas son días completos en hora de Chile."""
    qs = RegistroAuditoria.objects.all()
    if fecha_desde:
        qs = qs.filter(fecha__gte=datetime.combine(fecha_desde, time.min, tzinfo=_CHILE))
    if fecha_hasta:
        qs = qs.filter(fecha__lt=datetime.combine(fecha_hasta + timedelta(days=1), time.min, tzinfo=_CHILE))
    if entidad:
        qs = qs.filter(entidad=entidad)
    if usuario_id:
        qs = qs.filter(usuario_id=usuario_id)
    if accion:
        qs = qs.filter(accion=accion)
    filas = list(qs[max(0, desde):max(0, desde) + min(max(1, limite), 500)])
    # Para abrir el cambio desde la auditoría: el proyecto (cotización) al que pertenece cada registro, si todavía existe.
    ids = lambda e: {f.entidad_id for f in filas if f.entidad == e}
    cot_de = {"Cotizacion": {i: i for i in Cotizacion.objects.filter(id__in=ids("Cotizacion")).values_list("id", flat=True)}}
    for entidad_, modelo, campo in (("HitoPago", HitoPago, "cotizacion_id"), ("DetalleRegistro", DetalleRegistro, "hito__cotizacion_id"),
                                    ("ObraEjecucion", ObraEjecucion, "cotizacion_id"), ("BitacoraAvance", BitacoraAvance, "cotizacion_id"),
                                    ("ContratoNotarial", ContratoNotarial, "cotizacion_id")):
        cot_de[entidad_] = dict(modelo.objects.filter(id__in=ids(entidad_)).values_list("id", campo))
    return [{"id": f.id, "usuario_nombre": f.usuario_nombre, "accion": f.accion, "entidad": f.entidad, "entidad_id": f.entidad_id,
             "detalle": f.detalle, "fecha": f.fecha, "cotizacion_id": cot_de.get(f.entidad, {}).get(f.entidad_id)} for f in filas]
