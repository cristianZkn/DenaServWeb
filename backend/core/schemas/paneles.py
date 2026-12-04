"""Schemas de los gráficos del panel principal."""
from typing import List

from ninja import Schema


class ProgresoObraSchema(Schema):
    """Avance de una obra en ejecución (barra del gráfico de avance)."""
    id: int
    codigo_cotizacion: str
    cliente_nombre: str
    avance: float


class TrimestreSchema(Schema):
    """Cifras de un trimestre: proyectos cotizados, terminados y ganancia."""
    clave: str
    etiqueta: str
    creados: int
    terminados: int
    # Ganancia neta (sin IVA) de las cotizaciones creadas en el trimestre, separada por el estado en que están hoy.
    ganancia_cotizadas: int = 0
    ganancia_ejecucion: int = 0
    ganancia_terminadas: int = 0


class EstadisticasSchema(Schema):
    """Proyectos por estado y los 4 trimestres del gráfico."""
    cotizados: int
    en_ejecucion: int
    terminados: int
    trimestres: List[TrimestreSchema]
