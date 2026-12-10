"""Actualización de precios de mercado del catálogo.

Cada producto guarda la URL exacta de su ficha en la tienda (mapeo 1 a 1, sin buscadores). Al actualizar se lee de la
ficha el precio vigente (con la oferta de la tienda, si hay) y pasa a ser el precio de lista; si la tienda muestra un precio
tachado, se guarda como precio normal para mostrar su oferta. El descuento del material es el convenio de la empresa y la
lectura nunca lo pisa:
    precio_lista = precio vigente · precio_normal = precio tachado o None · costo_neto = precio_lista × (1 − descuento_pct / 100)
Si la tienda lo muestra agotado, el material deja de estar disponible para cotizar (`activo`) hasta que vuelva a tener stock.
"""
import re
import logging
import threading
import time
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from urllib.parse import urlsplit

from django.db import connection
from django.db.models import Max
from django.utils import timezone

from ..dominio import calculo
from ..models import CatalogoTipo, Proveedor
from ..seguridad import auditoria
from . import scraper

logger = logging.getLogger(__name__)

# Categorías que deben tener, como mínimo, un producto activo y verificado con precio leído de su ficha.
GRUPOS_OBLIGATORIOS = {
    "TECHUMBRE": "Techumbre",
    "REVESTIMIENTO": "Revestimiento",
    "TABIQUERIA": "Tabiquería",
    "BASE_RADIER": "Base / Radier",
}
# Categorías de insumos informativos (cubicación/BOM); las bases y revestimientos sí entran al valor de la cotización.
CATEGORIAS_INSUMO = ["INSUMO", *[c for c in GRUPOS_OBLIGATORIOS if c != "REVESTIMIENTO"]]

CAMPOS_LECTURA = ["precio_lista", "precio_normal", "costo_neto", "precio_base_unitario", "sku", "nombre_tienda",
                  "precio_actualizado_en", "ultimo_error", "sin_stock", "activo"]


def costo_neto(precio_lista, descuento_pct) -> Decimal:
    """Costo neto con el descuento de la empresa, redondeado a centavos."""
    return calculo.costo_neto(precio_lista, descuento_pct).quantize(Decimal("0.01"))


def _m2_unidad(nombre: str):
    """m² que cubre una unidad según las medidas del nombre (ancho x largo; si hay 3 cifras la 1ª es el espesor)."""
    m = re.search(r"(\d+(?:[.,]\d+)?)\s*[xX]\s*(\d+(?:[.,]\d+)?)(?:\s*[xX]\s*(\d+(?:[.,]\d+)?))?", nombre or "")
    if not m:
        return None
    nums = [float(g.replace(",", ".")) for g in m.groups() if g]
    a, b = nums[-2], nums[-1]
    mayor = max(a, b)
    f = 1 if mayor <= 20 else (0.01 if mayor <= 1000 else 0.001)  # metros / centímetros / milímetros
    return round(a * b * f * f, 4) or None


def proveedor_de(url: str) -> Proveedor:
    """Proveedor (tienda) dueño de la URL del producto; se crea la primera vez."""
    tiendas = {"easy": ("EASY-WEB", "Easy"), "mct": ("MCT-WEB", "MCT Maderas"), "sodimac": ("SODIMAC-WEB", "Sodimac"),
               "ferrelan": ("FERRELAN-WEB", "Ferrelan")}
    rut, nombre = tiendas[scraper.tienda_de(url)]
    return Proveedor.objects.get_or_create(rut_empresa=rut, defaults={"razon_social": nombre})[0]


def _sitio(url: str) -> str:
    """Dominio de una dirección, sin «www.» (tienda.cl)."""
    host = (urlsplit(url or "").hostname or "").lower()
    return host[4:] if host.startswith("www.") else host


def _compacto(texto: str) -> str:
    """Nombre sin tildes, espacios ni sufijos de sociedad, para buscarlo en un dominio: «Maderas del Sur SpA» → maderasdelsur."""
    t = unicodedata.normalize("NFKD", texto or "").encode("ascii", "ignore").decode().lower()
    t = re.sub(r"\b(spa|ltda|limitada|sa|eirl|y cia)\b", " ", t.replace(".", ""))
    return re.sub(r"[^a-z0-9]", "", t)


def detectar_proveedor(url: str) -> Proveedor | None:
    """Proveedor dueño de la ficha. Las tiendas conocidas se crean solas; para otras se busca, en orden, un material
    ya registrado del mismo sitio, un proveedor activo cuyo correo sea de ese dominio o cuyo nombre aparezca en él."""
    if scraper.tienda_conocida(url):
        return proveedor_de(url)
    sitio = _sitio(url)
    if not sitio:
        return None
    for fuente, pid in (CatalogoTipo.objects.filter(proveedor__activo=True, fuente_url__icontains=sitio)
                        .values_list("fuente_url", "proveedor_id")):
        if _sitio(fuente) == sitio:
            return Proveedor.objects.get(pk=pid)
    activos = list(Proveedor.objects.filter(activo=True))
    for p in activos:
        dominio = (p.email or "").rpartition("@")[2].lower()
        if dominio and (sitio == dominio or sitio.endswith("." + dominio)):
            return p
    etiquetas = sitio.split(".")
    for p in activos:
        nombre = _compacto(p.razon_social)
        if len(nombre) >= 4 and any(nombre == e or (len(e) >= 4 and nombre in e) for e in etiquetas):
            return p
    return None


def aplicar_stock(item: CatalogoTipo, agotado: bool) -> None:
    """Un material activo que se agota deja de estar disponible para cotizar; al volver el stock se reactiva solo si
    fue la lectura la que lo desactivó (`sin_stock`). Si alguien lo reactiva a mano estando agotado, se respeta."""
    if agotado and item.activo and not item.sin_stock:
        item.activo, item.sin_stock = False, True
    elif not agotado and item.sin_stock:
        item.activo, item.sin_stock = True, False


def aplicar_lectura(item: CatalogoTipo, lectura: dict, ahora) -> None:
    """Vuelca en el ítem lo leído de la ficha (no guarda). `precio_base_unitario` queda por unidad de cotización
    (m² en revestimientos) y SIN el descuento de la empresa: el motor de cálculo aplica `descuento_pct`, que esta lectura no toca.
    Un producto agotado que ya no muestra precio conserva el último precio leído."""
    lista = lectura["precio"]  # precio que se paga hoy en la tienda (incluye su oferta)
    if lista is not None:
        m2 = Decimal(str(item.m2_por_unidad or 0))
        item.precio_lista = lista
        item.precio_normal = lectura.get("precio_normal")  # precio tachado de la tienda; None = hoy no tiene oferta
        item.costo_neto = costo_neto(lista, item.descuento_pct or 0)
        item.precio_base_unitario = (lista / m2).quantize(Decimal("1")) if m2 > 0 else lista
    aplicar_stock(item, bool(lectura.get("sin_stock")))
    item.sku = lectura.get("sku") or item.sku
    item.nombre_tienda = (lectura.get("nombre") or item.nombre_tienda)[:250]
    item.precio_actualizado_en = ahora
    item.ultimo_error = ""


def completar_desde_ficha(item: CatalogoTipo, extractor=None) -> None:
    """Lee la ficha de un ítem nuevo o editado y completa proveedor, nombre, medidas y precios (no guarda).
    Lanza ValueError con un mensaje para el usuario si la ficha no se puede leer."""
    extractor = extractor or scraper.extraer
    if not item.proveedor_id:
        item.proveedor = detectar_proveedor(item.fuente_url)
        if item.proveedor is None:
            raise ValueError("No se reconoció el proveedor de esta ficha: elíjalo en «Empresa» (o registre su correo con el dominio de su página).")
    try:
        lectura = extractor(item.fuente_url)
    except scraper.ErrorExtraccion as e:
        raise ValueError(str(e))
    if lectura["precio"] is None and not item.precio_lista:
        raise ValueError("La tienda muestra este producto agotado y sin precio: ingréselo cuando vuelva a tener stock.")
    if not item.nombre:
        item.nombre = lectura["nombre"][:150]
    if item.categoria == "REVESTIMIENTO" and not item.m2_por_unidad:
        m2 = _m2_unidad(lectura["nombre"])
        if not m2:
            raise ValueError("No se pudieron leer las medidas del producto: indique cuántos m² cubre cada unidad.")
        item.m2_por_unidad = m2
    aplicar_lectura(item, lectura, timezone.now())


def actualizar_item(item: CatalogoTipo, extractor=None, ahora=None) -> str:
    """Actualiza un ítem desde su ficha. Devuelve 'actualizado', 'sin_cambio', 'revision' o 'error'. Nunca lanza:
    un fallo deja el precio anterior y anota el motivo en `ultimo_error`."""
    extractor = extractor or scraper.extraer
    try:
        lectura = extractor(item.fuente_url)
    except Exception as e:  # tienda caída, ficha eliminada, bloqueo anti-bot...
        item.ultimo_error = str(e)[:300]
        item.save(update_fields=["ultimo_error"])
        return "error"
    if item.sku and lectura.get("sku") and item.sku != lectura["sku"]:
        item.ultimo_error = "La ficha ahora muestra otro producto (cambió su código en la tienda): revíselo antes de usar el precio."
        item.verificado = False
        item.save(update_fields=["ultimo_error", "verificado"])
        return "revision"
    antes = (item.precio_lista, item.precio_normal, item.sin_stock)
    aplicar_lectura(item, lectura, ahora or timezone.now())
    cambio = antes != (item.precio_lista, item.precio_normal, item.sin_stock)
    item.save(update_fields=CAMPOS_LECTURA)
    return "actualizado" if cambio else "sin_cambio"


def grupos_sin_cobertura() -> list:
    """Categorías obligatorias que no tienen ningún material activo con precio verificado."""
    ok = set(CatalogoTipo.objects.filter(activo=True, verificado=True, precio_lista__gt=0).values_list("categoria", flat=True))
    return [{"codigo": c, "nombre": n} for c, n in GRUPOS_OBLIGATORIOS.items() if c not in ok]


def ultima_actualizacion():
    """Fecha de la última lectura de precios del catálogo."""
    return CatalogoTipo.objects.aggregate(m=Max("precio_actualizado_en"))["m"]


LECTORES = 4  # fichas que se leen a la vez: con una por vez, ~100 productos tardaban varios minutos


def actualizar_precios_mercado(extractor=None, pausa=1.0) -> dict:
    """Recorre todos los productos con URL y refresca sus precios. Un producto caído no detiene a los demás.
    Las fichas se descargan en paralelo (LECTORES a la vez, con `pausa` entre las de cada lector) y los precios se
    guardan después, en este hilo, para no repartir la escritura en la base entre hilos."""
    extractor = extractor or scraper.extraer
    items = list(CatalogoTipo.objects.select_related("proveedor").exclude(fuente_url="").order_by("id"))
    res = {"revisados": len(items), "actualizados": 0, "sin_cambio": 0, "errores": [], "a_revisar": []}
    urls = list(dict.fromkeys(it.fuente_url for it in items))  # una misma ficha usada por varios productos se lee una sola vez
    _estado.update(total=len(urls), hechos=0)
    leidas = {}

    def descargar(url):
        try:
            leidas[url] = (extractor(url), None)
        except Exception as e:
            leidas[url] = (None, e)
        finally:
            with _lock:
                _estado["hechos"] = _estado.get("hechos", 0) + 1
            if pausa:
                time.sleep(pausa)  # pausa entre fichas de un mismo lector para no saturar las tiendas

    with ThreadPoolExecutor(max_workers=LECTORES) as ex:
        list(ex.map(descargar, urls))

    def leer(url):
        lectura, error = leidas[url]
        if error:
            raise error
        return lectura

    for it in items:
        estado = actualizar_item(it, extractor=leer)
        if estado == "error":
            res["errores"].append({"id": it.id, "nombre": it.nombre, "error": it.ultimo_error})
        elif estado == "revision":
            res["a_revisar"].append({"id": it.id, "nombre": it.nombre, "error": it.ultimo_error})
        elif estado == "actualizado":
            res["actualizados"] += 1
        else:
            res["sin_cambio"] += 1
    res["sin_stock"] = sum(1 for it in items if it.sin_stock)
    res["grupos_sin_cobertura"] = grupos_sin_cobertura()
    return res


# --- Ejecución en segundo plano (tarda ~1 min; una petición HTTP larga la cortarían gunicorn/proxy) ---
_estado = {"estado": "idle", "resultado": None}
_lock = threading.Lock()
_hilo: threading.Thread | None = None


def resumen_actualizacion(r: dict) -> str:
    """Una línea con el resultado, para la auditoría y la consola."""
    return (f"Revisados {r.get('revisados', 0)}: {r.get('actualizados', 0)} con precio nuevo, {r.get('sin_cambio', 0)} sin cambio, "
            f"{r.get('sin_stock', 0)} sin stock, {len(r.get('errores', []))} con error, {len(r.get('a_revisar', []))} por revisar.")


def ejecutar_actualizacion(tarea=actualizar_precios_mercado, usuario=None):
    """Corre la actualización, deja el estado para la pantalla y la anota en la auditoría a nombre de `usuario`
    (o del planificador semanal si no hay usuario)."""
    try:
        resultado = tarea()
        _estado.update(estado="done", resultado=resultado)
        detalle = resumen_actualizacion(resultado)
    except Exception as e:
        _estado.update(estado="error", resultado={"message": str(e)})
        detalle = f"Falló: {e}"
    try:  # si la auditoría falla, la actualización igual quedó hecha: solo se deja en el log
        auditoria.registrar("ACTUALIZAR", "Precios", detalle, usuario=usuario, nombre=None if usuario else "Planificador semanal")
    except Exception:
        logger.exception("No se pudo registrar la actualización de precios en la auditoría")


def iniciar_actualizacion(tarea=actualizar_precios_mercado, usuario=None) -> bool:
    """Lanza la actualización en un hilo. False si ya hay una en curso."""
    global _hilo
    with _lock:
        if _estado["estado"] == "running" and _hilo is not None and _hilo.is_alive():
            return False
        _estado.clear()
        _estado.update(estado="running", resultado=None, total=0, hechos=0, iniciado=timezone.now().isoformat())

    def correr():
        try:
            ejecutar_actualizacion(tarea, usuario)
        finally:
            connection.close()  # cierra la conexión a BD propia del hilo

    _hilo = threading.Thread(target=correr, daemon=True)
    _hilo.start()
    return True


def estado_actualizacion() -> dict:
    """Copia del avance de la actualización en curso (para mostrarlo en pantalla). Si el hilo murió sin dejar
    resultado, se informa como error en vez de quedar «en curso» para siempre."""
    with _lock:
        if _estado["estado"] == "running" and (_hilo is None or not _hilo.is_alive()):
            _estado.update(estado="error", resultado={"message": "La actualización se interrumpió. Vuelva a sincronizar."})
        return dict(_estado)
