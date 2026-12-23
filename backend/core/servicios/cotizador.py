"""Cotizador: arma los datos del cálculo desde el catálogo de materiales y llama al motor (core/dominio/calculo.py)."""
from decimal import Decimal

from ..dominio import calculo
from ..models import CatalogoTipo, TipoArriendo
from . import combustibles
from .precios import CATEGORIAS_INSUMO


def costo_neto_item(item):
    """Costo neto unitario de un material, aplicando el descuento del proveedor (convenio)."""
    if not item:
        return Decimal(0)
    return calculo.costo_neto(item.precio_base_unitario, item.descuento_pct)


def precio_minimo(categoria):
    """Precio neto por m² del material activo más económico de la categoría (referencia 'casa económica')."""
    precios_ = [costo_neto_item(i) for i in CatalogoTipo.objects.select_related('proveedor').filter(categoria=categoria, activo=True)]
    precios_ = [x for x in precios_ if x > 0]
    return min(precios_) if precios_ else None


def calcular_desde_catalogo(data):
    """Resuelve precios e insumos desde la base y ejecuta el motor de cálculo."""
    get = lambda i: CatalogoTipo.objects.select_related('proveedor').filter(id=i).first() if i else None
    insumos_db = list(CatalogoTipo.objects.select_related('proveedor').filter(
        categoria__in=CATEGORIAS_INSUMO, activo=True, rendimiento_m2__gt=0))

    # Materiales que el usuario agregó a la lista (deben seguir activos en el catálogo)
    adicionales = []
    elegidos = CatalogoTipo.objects.select_related('proveedor').filter(activo=True).in_bulk({m.catalogo_id for m in data.materiales})
    for mat in data.materiales:
        it = elegidos.get(mat.catalogo_id)
        if not it:
            raise ValueError("Uno de los materiales de la lista ya no está disponible en el catálogo.")
        adicionales.append({'id': it.id, 'nombre': it.nombre, 'unidad': it.unidad_medida,
                            'cantidad': mat.cantidad, 'precio_neto': costo_neto_item(it), 'etapa': it.etapa_obra or 'ETAPA_1',
                            'mano_obra_m2': it.mano_obra_m2 if mat.mano_obra_m2 is None else mat.mano_obra_m2})

    # Insumos que se calculan solos por rendimiento (clavos, tornillos, etc.)
    insumos = [{'id': i.id, 'nombre': i.nombre, 'unidad': i.unidad_medida, 'etapa': i.etapa_obra,
                'rendimiento': i.rendimiento_m2, 'precio_neto': costo_neto_item(i)} for i in insumos_db]

    # Traslados: si no traen precio propio, se usa la tarifa vigente o el precio actual del combustible
    traslados = [{"tipo": x.tipo, "combustible": x.combustible, "dias": x.dias,
                  "precio_litro": x.precio_litro if x.precio_litro is not None else (
                      calculo.vigentes()["flete_camion_dia"] if x.tipo == calculo.TRASLADO_CAMION
                      else calculo.precio_cemento_camion(data.distancia_km) if x.tipo == calculo.TRASLADO_CEMENTO
                      else combustibles.precio(x.combustible))}
                 for x in data.traslados]

    # Arriendos: el valor por día de esta cotización o, si no trae, el del tipo de arriendo
    tipos = TipoArriendo.objects.in_bulk({a.tipo_id for a in data.arriendos})
    arriendos = []
    for a in data.arriendos:
        tipo = tipos.get(a.tipo_id)
        if not tipo:
            raise ValueError("Uno de los arriendos ya no existe en la lista de arriendos.")
        arriendos.append({"tipo_id": tipo.id, "nombre": tipo.nombre, "cantidad": a.cantidad, "dias": a.dias,
                          "precio_dia": tipo.precio_dia if a.precio_dia is None else a.precio_dia})

    return calculo.calcular(
        m2=data.superficie_m2, km=data.distancia_km, traslados=traslados, arriendos=arriendos,
        precio_base_m2=costo_neto_item(get(data.base_terreno_id)), precio_revest_m2=costo_neto_item(get(data.revestimiento_id)),
        base_min_m2=precio_minimo('BASE_TERRENO'), revest_min_m2=precio_minimo('REVESTIMIENTO'),
        separacion_cm=data.separacion_cm, ganancia_m2=data.ganancia_m2, m2_vigas_vista=data.m2_vigas_vista, insumos=insumos,
        tipo_proyecto=data.tipo_proyecto, radier_m2=data.radier_m2, adicionales=adicionales,
        maestros=[m.dict() for m in data.maestros], modo_lista=data.modo_lista,
        modo_tarifas=data.modo_tarifas, n_trabajadores=data.n_trabajadores, dias_obra=data.dias_obra,
        lleva_radier=data.lleva_radier, tarifa_radier_m2=data.tarifa_radier_m2, precio_litro=data.precio_litro,
        **data.tarifas_personalizadas)
