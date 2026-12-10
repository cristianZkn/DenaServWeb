"""Lectura del precio de lista desde la ficha exacta de un producto (Easy, Sodimac, MCT, Ferrelan u otro proveedor).

No usa buscadores: cada producto del catálogo guarda la URL de su ficha. En Easy y Sodimac el precio sale del
JSON-LD (schema.org/Product) incrustado en la página; MCT no lo publica y se lee del HTML de la ficha. En la ficha
de cualquier otro proveedor se prueba el JSON-LD y luego los metadatos de precio, solo si el sitio es público.
Ante bloqueos anti-bot (403/429/503) se reintenta con `cloudscraper`, si está instalado.
"""
import html as html_lib
import ipaddress
import json
import re
import socket
import tempfile
import time
from decimal import Decimal, InvalidOperation
from functools import lru_cache
from pathlib import Path
from urllib.parse import urljoin, urlsplit

import requests
from bs4 import BeautifulSoup

TIMEOUT = 25
INTENTOS = 3
HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
    "Accept": "text/html,application/xhtml+xml",
    "Accept-Language": "es-CL,es;q=0.9",
}
BLOQUEO = {403, 429, 503}
REDIRECCION = {301, 302, 303, 307, 308}
MAX_SALTOS = 5  # las tiendas redirigen una o dos veces (por ejemplo, a la URL canónica de la ficha)


class ErrorExtraccion(Exception):
    """No se pudo leer el precio (tienda caída, ficha eliminada, bloqueo o página sin precio). El mensaje es para el usuario."""


def tienda_de(url: str) -> str:
    """'easy', 'sodimac', 'mct' o 'ferrelan' según la dirección de la ficha."""
    host = (urlsplit(url or "").hostname or "").lower()
    for tienda, dominio in (("easy", "easy.cl"), ("sodimac", "sodimac.cl"), ("mct", "mct.cl"), ("ferrelan", "ferrelan.cl")):
        if host == dominio or host.endswith("." + dominio):
            return tienda
    raise ErrorExtraccion("La dirección no es de una tienda conocida (Easy, Sodimac, MCT o Ferrelan).")


def tienda_conocida(url: str) -> str | None:
    """Como `tienda_de`, pero None si la ficha es de otro proveedor (se lee con el método genérico)."""
    try:
        return tienda_de(url)
    except ErrorExtraccion:
        return None


def _host_publico(host: str) -> None:
    """La ficha de un proveedor que no es una tienda conocida solo se pide si su dominio apunta a internet:
    nunca a la red interna, al propio servidor ni a los metadatos de la nube (SSRF).
    shortcut: valida la IP al momento de revisar; un DNS que cambie justo antes de la descarga no se detecta."""
    if not host:
        raise ErrorExtraccion("La dirección de la ficha no es válida.")
    try:
        ips = {info[4][0] for info in socket.getaddrinfo(host, 443, proto=socket.IPPROTO_TCP)}
    except (socket.gaierror, UnicodeError):
        raise ErrorExtraccion("No se encontró el sitio de la ficha: revise la dirección.")
    if not ips or not all(ipaddress.ip_address(ip.split("%")[0]).is_global for ip in ips):
        raise ErrorExtraccion("La dirección de la ficha no es un sitio público de internet.")


def url_segura(url: str) -> str:
    """URL lista para pedirla: https, y de una tienda conocida o de un sitio público. Una ficha guardada con http://
    se pide por https."""
    url = (url or "").strip()
    if url.startswith("http://"):
        url = "https://" + url[len("http://"):]
    if not url.startswith("https://"):
        raise ErrorExtraccion("La dirección de la ficha debe comenzar con https://")
    if not tienda_conocida(url):
        _host_publico(urlsplit(url).hostname or "")
    return url


def _mismo_sitio(origen: str, destino: str) -> bool:
    """Un salto solo vale dentro de la misma tienda o del mismo sitio del proveedor (con o sin «www.»)."""
    t = tienda_conocida(origen)
    if t:
        return tienda_conocida(destino) == t
    base = lambda u: (urlsplit(u).hostname or "").lower().removeprefix("www.")
    return base(origen) == base(destino)


def _pedir(obtener, url: str, verify):
    """GET sin seguir redirecciones solas: cada salto se valida antes de pedirlo. Así una redirección (o un open
    redirect en la tienda) no puede usar el servidor para consultar direcciones internas o de otros sitios."""
    for _ in range(MAX_SALTOS + 1):
        r = obtener(url, headers=HEADERS, timeout=TIMEOUT, verify=verify, allow_redirects=False)
        if r.status_code not in REDIRECCION or not r.headers.get("Location"):
            return r
        destino = url_segura(urljoin(url, r.headers["Location"]))  # lanza ErrorExtraccion si apunta a la red interna
        if not _mismo_sitio(url, destino):
            raise ErrorExtraccion("La ficha redirige a otro sitio: revise la dirección.")
        url = destino
    raise ErrorExtraccion("La tienda redirige demasiadas veces: revise la dirección de la ficha.")


@lru_cache(maxsize=1)
def _ca_mct() -> str:
    """mct.cl no envía su certificado intermedio (Thawte TLS RSA CA G1): se agrega a las CA de certifi
    para verificar el TLS sin desactivar la verificación."""
    import certifi
    extra = (Path(__file__).parent / "certs" / "thawte_tls_rsa_ca_g1.pem").read_text()
    f = tempfile.NamedTemporaryFile("w", suffix=".pem", delete=False)
    f.write(Path(certifi.where()).read_text() + "\n" + extra)
    f.close()
    return f.name


def _con_cloudscraper(url: str, verify):
    """Segundo intento de descarga para tiendas con anti-bots; None si cloudscraper no está instalado."""
    try:
        import cloudscraper
    except ImportError:
        return None
    return _pedir(cloudscraper.create_scraper().get, url, verify)


def descargar(url: str, pausa=time.sleep) -> str:
    """HTML de la ficha. Reintenta ante caídas de red; si la tienda bloquea, prueba con cloudscraper."""
    url = url_segura(url)
    verify = _ca_mct() if tienda_conocida(url) == "mct" else True
    ultimo = "sin respuesta"
    for intento in range(INTENTOS):
        try:
            r = _pedir(requests.get, url, verify)
            if r.status_code in BLOQUEO:
                r = _con_cloudscraper(url, verify) or r
        except requests.RequestException as e:  # caída de conexión, timeout, TLS
            ultimo = f"sin conexión con la tienda ({type(e).__name__})"
        else:
            if r.status_code == 404:
                raise ErrorExtraccion("La ficha ya no existe en la tienda (404).")
            if r.status_code < 400:
                return r.text
            ultimo = f"la tienda respondió {r.status_code}"
        if intento < INTENTOS - 1:
            pausa(2 * (intento + 1))
    raise ErrorExtraccion(f"No se pudo abrir la ficha: {ultimo}.")


def _precio(valor) -> Decimal | None:
    """Convierte el precio leído ('$28.907', '28907.0') a número; None si no se entiende."""
    try:
        p = Decimal(str(valor).strip())
    except (InvalidOperation, ValueError):
        digitos = re.sub(r"\D", "", str(valor))  # "$28.907" -> 28907
        p = Decimal(digitos) if digitos else None
    return p if p and p > 0 else None


def _productos_ld(html: str) -> list:
    """Los productos (schema.org/Product) del JSON-LD incrustado en la página."""
    out = []

    def visitar(o):
        if isinstance(o, list):
            for x in o:
                visitar(x)
        elif isinstance(o, dict):
            t = o.get("@type")
            if t == "Product" or (isinstance(t, list) and "Product" in t):
                out.append(o)
            for v in o.values():
                if isinstance(v, (dict, list)):
                    visitar(v)

    for s in BeautifulSoup(html, "html.parser").find_all("script", type="application/ld+json"):
        try:
            visitar(json.loads(s.string or s.get_text()))
        except ValueError:
            continue  # un bloque JSON-LD roto no invalida los demás
    return out


def parsear_json_ld(html: str) -> dict:
    """Producto y precio de lista del JSON-LD de la ficha (Easy, Sodimac)."""
    for p in _productos_ld(html):
        ofertas = p.get("offers") or []
        for o in ofertas if isinstance(ofertas, list) else [ofertas]:
            precio = _precio(o.get("price", o.get("lowPrice"))) if isinstance(o, dict) else None
            if precio:
                return {"nombre": html_lib.unescape((p.get("name") or p.get("description") or "").strip()),
                        "sku": str(p.get("sku") or p.get("productID") or ""), "precio": precio}
    raise ErrorExtraccion("La ficha no publica un precio (puede estar agotada o haber cambiado de formato).")


def parsear_mct(html: str, url: str = "") -> dict:
    """Ficha de mct.cl: nombre en el <h1> y precio vigente en span.precioOfertaFicha."""
    soup = BeautifulSoup(html, "html.parser")
    precio = soup.select_one("span.precioOfertaFicha")
    nombre = soup.select_one("h1")
    if not precio or not _precio(precio.get_text()):
        raise ErrorExtraccion("La ficha de MCT no muestra un precio (puede estar agotada o haber cambiado de formato).")
    m = re.search(r"/ficha/(\d+)", url)
    normal = soup.select_one(".precio-ficha span.precioNormal")  # precio tachado, solo cuando hay oferta
    return _con_normal({"nombre": nombre.get_text(strip=True) if nombre else "", "sku": m.group(1) if m else "",
                        "precio": _precio(precio.get_text())}, _precio(normal.get_text()) if normal else None)


def _precio_meta(valor) -> Decimal | None:
    """Precio de un metadato HTML. Entiende '13190.0', '28.907' (miles chilenos) y '28,907.00' (miles con coma)."""
    s = str(valor or "").strip().replace("$", "").strip()
    if re.fullmatch(r"\d{1,3}(\.\d{3})+(,\d+)?", s):
        s = s.replace(".", "").split(",")[0]
    elif re.fullmatch(r"\d{1,3}(,\d{3})+(\.\d+)?", s):
        s = s.replace(",", "")
    return _precio(s)


def parsear_meta(html: str) -> dict:
    """Ficha de tiendas Jumpseller (Ferrelan): el precio vigente va en los metadatos `product:price:amount` y el
    nombre en `og:title`; `og:id` es el código interno del producto (sirve como SKU)."""
    soup = BeautifulSoup(html, "html.parser")

    def meta(*claves):
        for c in claves:
            tag = soup.find("meta", attrs={"property": c}) or soup.find("meta", attrs={"name": c}) \
                or soup.find("meta", attrs={"itemprop": c})
            if tag and tag.get("content"):
                return tag["content"].strip()
        return ""

    precio = _precio_meta(meta("product:price:amount", "og:price:amount"))
    if not precio:
        raise ErrorExtraccion("La ficha no muestra un precio legible (¿producto sin precio o agotado?).")
    h1 = soup.select_one("h1")
    nombre = meta("og:title") or (h1.get_text(strip=True) if h1 else "")
    return _con_normal({"nombre": html_lib.unescape(nombre), "sku": meta("product:retailer_item_id", "og:id"), "precio": precio},
                       _precio_meta(meta("product:original_price:amount")))


def parsear_generico(html: str) -> dict:
    """Ficha de otro proveedor: primero los datos de producto (JSON-LD), luego los metadatos de precio."""
    for parsear in (parsear_json_ld, parsear_meta):
        try:
            return parsear(html)
        except ErrorExtraccion:
            continue
    raise ErrorExtraccion("La página del proveedor no publica el precio en un formato legible: "
                          "marque que no tiene ficha en línea e ingrese el precio a mano.")


def _tachado_ld(html: str, vigente: Decimal) -> Decimal | None:
    """Precio tachado del propio producto en su JSON-LD (Easy: priceSpecification «StrikethroughPrice» o «ListPrice»)."""
    for p in _productos_ld(html):
        ofertas = p.get("offers") or []
        for o in ofertas if isinstance(ofertas, list) else [ofertas]:
            specs = (o.get("priceSpecification") or []) if isinstance(o, dict) else []
            for e in specs if isinstance(specs, list) else [specs]:
                tipo = str(e.get("priceType", "")) if isinstance(e, dict) else ""
                if tipo.endswith(("StrikethroughPrice", "ListPrice")):
                    normal = _precio(e.get("price"))
                    if normal and normal > vigente:
                        return normal
    return None


def _normal_easy(html: str, vigente: Decimal) -> Decimal | None:
    """Precio normal de Easy: primero el tachado del JSON-LD del producto; si no está, los {normalPrice, offerPrice} de la
    página, cuando el precio de oferta es el vigente."""
    tachado = _tachado_ld(html, vigente)
    if tachado:
        return tachado
    for m in re.finditer(r'"normalPrice":(\d+),"currency":"CLP","offerPrice":(null|\d+)|"normalPrice":(\d+),"offerPrice":(null|\d+)', html):
        normal, oferta = (m.group(1), m.group(2)) if m.group(1) else (m.group(3), m.group(4))
        if oferta != "null" and Decimal(oferta) == vigente:   # la oferta debe ser el precio de ESTE producto (la página trae otros)
            return Decimal(normal)
    return None


def _precios_sodimac(html: str, sku: str = "") -> tuple:
    """(vigente, normal) de Sodimac desde los datos del producto (__NEXT_DATA__), de la variante con ese SKU.
    Vigente = el menor precio sin tachar que paga cualquiera (internet o evento); el precio con tarjeta CMR no cuenta
    porque exige esa tarjeta. Normal = el precio tachado. El JSON-LD de Sodimac trae esos precios como varias ofertas
    sin orden fijo, así que no sirve para saber cuál es cuál."""
    nd = BeautifulSoup(html, "html.parser").find("script", id="__NEXT_DATA__")
    variantes = json.loads(nd.string)["props"]["pageProps"]["productData"]["variants"]
    variante = next((v for v in variantes if sku and str(v.get("id")) == sku), variantes[0])
    vigentes, normal = [], None
    for p in variante.get("prices") or []:
        valor = _precio_meta((p.get("price") or [None])[0])  # «7.414»: el punto es separador de miles
        if not valor:
            continue
        if p.get("crossed"):
            normal = valor if p.get("type") == "normalPrice" or normal is None else normal
        elif "cmr" not in str(p.get("type", "")).lower():
            vigentes.append(valor)
    return (min(vigentes) if vigentes else None), normal


def _normal_sodimac(html: str) -> Decimal | None:
    """Sodimac: en los datos del producto, el precio normal viene tachado (`crossed`) junto al precio vigente."""
    return _precios_sodimac(html)[1]


def _con_normal(lectura: dict, normal) -> dict:
    """Agrega `precio_normal` solo si es mayor al vigente (si no, la ficha no tiene descuento)."""
    if normal and normal > lectura["precio"]:
        lectura["precio_normal"] = normal
    return lectura


def extraer(url: str) -> dict:
    """{'nombre', 'sku', 'precio'(vigente, Decimal CLP) y, si la tienda muestra un descuento, 'precio_normal'} de la ficha.
    Lanza ErrorExtraccion con un mensaje claro."""
    tienda = tienda_conocida(url)
    html = descargar(url)
    if tienda is None:
        return parsear_generico(html)
    if tienda == "mct":
        return parsear_mct(html, url)
    if tienda == "ferrelan":
        return parsear_meta(html)
    lectura = parsear_json_ld(html)
    try:  # el precio normal es un dato extra: si la página cambió de formato se sigue con el precio del JSON-LD
        if tienda == "easy":
            normal = _normal_easy(html, lectura["precio"])
        else:
            vigente, normal = _precios_sodimac(html, lectura["sku"])
            if vigente:
                lectura["precio"] = vigente
    except (ValueError, KeyError, IndexError, TypeError, AttributeError, StopIteration, InvalidOperation):
        normal = None
    return _con_normal(lectura, normal)
