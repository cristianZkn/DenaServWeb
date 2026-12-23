"""Valor de la UF del día (mindicador.cl, que publica la serie del Banco Central), solo para mostrar el total en UF."""
import logging

import requests
from django.core.cache import cache

logger = logging.getLogger(__name__)

URL_UF = "https://mindicador.cl/api/uf"
_CLAVE, _CLAVE_ULTIMO = "uf_del_dia", "uf_ultimo"
VIGENCIA_S = 6 * 3600  # la UF cambia una vez al día


def valor() -> dict:
    """{"valor": pesos por UF, "fecha": "AAAA-MM-DD"}. Si mindicador no responde, el último leído; sin ninguno, ValueError."""
    uf = cache.get(_CLAVE)
    if uf:
        return uf
    try:
        r = requests.get(URL_UF, timeout=8, headers={"User-Agent": "Mozilla/5.0 DenaServ"})
        r.raise_for_status()
        dato = r.json()["serie"][0]
        uf = {"valor": float(dato["valor"]), "fecha": str(dato["fecha"])[:10]}
        if not uf["valor"] > 0:
            raise ValueError("valor de UF no válido")
    except (requests.RequestException, ValueError, KeyError, IndexError, TypeError):
        logger.warning("No se pudo leer la UF de mindicador.cl", exc_info=True)
        ultimo = cache.get(_CLAVE_ULTIMO)
        if ultimo:
            return ultimo
        raise ValueError("No se pudo obtener el valor de la UF.")
    cache.set(_CLAVE, uf, VIGENCIA_S)
    cache.set(_CLAVE_ULTIMO, uf, None)
    return uf
