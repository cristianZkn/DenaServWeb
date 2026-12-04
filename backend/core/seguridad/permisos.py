"""Permisos del rol Operador que el Admin activa o desactiva desde el panel (sección «Permisos»).

El Admin siempre puede todo. Cada permiso guarda su estado en la tabla `permiso_operador`; si no hay fila, rige el valor
por defecto de PERMISOS, que reproduce lo que el Operador podía hacer antes de que existiera esta sección.

Usuarios, Auditoría y Permisos no aparecen aquí a propósito: si un Operador pudiera tocarlos, podría darse más
permisos a sí mismo.
"""
from django.db import transaction
from django.utils import timezone

# clave -> (grupo, texto, ayuda, valor por defecto). El orden es el de la pantalla.
PERMISOS = {
    "eliminar_proyectos": (
        "Proyectos", "Eliminar proyectos sin pagos",
        "Borra la cotización u obra con su lista, bitácora y avance.", True),
    "eliminar_proyectos_con_pagos": (
        "Proyectos", "Eliminar proyectos con pagos registrados",
        "También borra los pagos y comprobantes. No se puede deshacer.", False),
    "anular_pagos": (
        "Proyectos", "Anular pagos",
        "Quita un abono registrado y recalcula el estado del proyecto.", True),
    "eliminar_bitacora": (
        "Proyectos", "Eliminar entradas de la bitácora",
        "Borra un registro de avance con sus fotos.", True),
    "gestionar_contrato": (
        "Proyectos", "Subir o eliminar el contrato notarial",
        "El PDF firmado ante notario del proyecto.", True),
    "editar_tarifas": (
        "Precios", "Cambiar tarifas y precio del combustible",
        "Rige para todas las cotizaciones nuevas.", True),
    "editar_materiales": (
        "Precios", "Crear, editar y eliminar materiales del catálogo",
        "Sin este permiso solo consulta y sincroniza precios.", False),
    "editar_proveedores": (
        "Precios", "Crear, editar y eliminar proveedores",
        "Sin este permiso solo los consulta.", False),
    "editar_portafolio": (
        "Sitio público", "Crear, editar y eliminar proyectos del portafolio",
        "Sin este permiso solo los oculta o publica.", False),
    "editar_casas": (
        "Sitio público", "Crear, editar y eliminar casas del catálogo",
        "Sin este permiso solo las oculta o publica.", False),
    "reporte_gerencial": (
        "Reportes", "Ver el reporte gerencial",
        "Ganancia por trimestre y estado.", False),
}


def _guardados():
    """Estado guardado de cada permiso: {clave: bool}. Las claves que ya no existen en PERMISOS se ignoran."""
    from ..models import PermisoOperador
    return {p.clave: p.permitido for p in PermisoOperador.objects.filter(clave__in=PERMISOS)}


def del_operador():
    """Estado vigente de todos los permisos del Operador: {clave: bool}."""
    guardados = _guardados()
    return {clave: guardados.get(clave, defecto) for clave, (*_, defecto) in PERMISOS.items()}


def de_usuario(usuario):
    """Permisos efectivos de un usuario: el Admin tiene todos."""
    if usuario.rol == "ADMIN":
        return dict.fromkeys(PERMISOS, True)
    return del_operador()


def permitido(usuario, clave):
    """¿Puede este usuario hacer la acción `clave`? Una clave desconocida es un error de programación."""
    if clave not in PERMISOS:
        raise KeyError(f"Permiso desconocido: {clave}")
    if usuario.rol == "ADMIN":
        return True
    from ..models import PermisoOperador
    fila = PermisoOperador.objects.filter(clave=clave).values_list("permitido", flat=True).first()
    return PERMISOS[clave][3] if fila is None else fila


def listado():
    """Los permisos con su texto y estado, para la pantalla del Admin."""
    vigentes = del_operador()
    return [
        {"clave": clave, "grupo": grupo, "texto": texto, "ayuda": ayuda, "permitido": vigentes[clave]}
        for clave, (grupo, texto, ayuda, _) in PERMISOS.items()
    ]


def guardar(cambios, usuario):
    """Guarda {clave: bool} de una vez. Si alguna clave no existe lanza ValueError y no guarda nada."""
    from ..models import PermisoOperador
    desconocidas = set(cambios) - set(PERMISOS)
    if desconocidas:
        raise ValueError(f"Permisos desconocidos: {', '.join(sorted(desconocidas))}.")
    with transaction.atomic():
        for clave, valor in cambios.items():
            PermisoOperador.objects.update_or_create(
                clave=clave, defaults={"permitido": bool(valor), "usuario": usuario, "actualizado_en": timezone.now()})
