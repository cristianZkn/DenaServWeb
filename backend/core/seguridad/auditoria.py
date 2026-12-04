"""Auditoría automática: cada alta, cambio o baja de las entidades principales queda con el usuario que la hizo.

El usuario de la petición se guarda en una variable de contexto (la fija AuthBearer y la limpia el middleware); los
cambios de modelos que no vienen de una persona (planificador de precios, comandos) no se registran uno a uno.
Los hechos que no son un cambio de modelo (inicios de sesión, sincronización de precios) se anotan con `registrar`."""
from contextvars import ContextVar

from django.db.models.signals import post_delete, post_save

_usuario = ContextVar("usuario_auditoria", default=None)

# Entidades que se auditan (nombre del modelo en core.models).
AUDITADAS = ("Usuario", "Proveedor", "CatalogoTipo", "Cotizacion", "HitoPago", "DetalleRegistro", "ObraEjecucion", "BitacoraAvance",
             "PortafolioProyecto", "CasaCatalogo", "Tarifa", "ContratoNotarial", "PermisoOperador")


def fijar_usuario(usuario):
    """Anota quién hace la petición actual, para atribuirle los cambios."""
    _usuario.set(usuario)


class AuditoriaMiddleware:
    """Cada petición empieza y termina sin usuario, para que un hilo reutilizado no arrastre el de la anterior."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        _usuario.set(None)
        try:
            return self.get_response(request)
        finally:
            _usuario.set(None)


def registrar(accion, entidad, detalle="", usuario=None, nombre=None, entidad_id=0):
    """Anota un hecho que no es un alta, cambio o baja de un modelo. `nombre` identifica a quien lo hizo cuando no hay
    usuario (un correo no autorizado, el planificador)."""
    from ..models import RegistroAuditoria
    RegistroAuditoria.objects.create(
        usuario=usuario, usuario_nombre=(nombre or getattr(usuario, "nombre_completo", "") or "Sistema")[:150],
        accion=accion, entidad=entidad, entidad_id=entidad_id, detalle=detalle[:255])


def _registrar(accion, instancia, update_fields=None):
    """Guarda una fila de auditoría del cambio, si hay un usuario en la petición."""
    from ..models import RegistroAuditoria
    usuario = _usuario.get()
    if usuario is None:
        return
    detalle = str(instancia)[:200]
    if update_fields:
        detalle = f"{detalle} (campos: {', '.join(sorted(update_fields))})"
    extra = getattr(instancia, "_detalle_auditoria", "")  # lo que la vista quiere dejar explícito, p. ej. «Rol: A → B»
    if extra:
        detalle = f"{detalle}. {extra}"
    detalle = detalle[:255]
    RegistroAuditoria.objects.create(usuario=usuario, usuario_nombre=usuario.nombre_completo, accion=accion,
                                     entidad=type(instancia).__name__, entidad_id=instancia.pk, detalle=detalle)


def _al_guardar(sender, instance, created, update_fields=None, **kw):
    _registrar("CREAR" if created else "MODIFICAR", instance, update_fields)


def _al_eliminar(sender, instance, **kw):
    _registrar("ELIMINAR", instance)


def conectar():
    """Conecta las señales de guardar y eliminar de cada modelo auditado (se llama al iniciar la app)."""
    from django.apps import apps
    for nombre in AUDITADAS:
        modelo = apps.get_model("core", nombre)
        post_save.connect(_al_guardar, sender=modelo, dispatch_uid=f"auditar_guardar_{nombre}")
        post_delete.connect(_al_eliminar, sender=modelo, dispatch_uid=f"auditar_eliminar_{nombre}")
