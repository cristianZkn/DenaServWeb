"""Validación y normalización de datos de contacto chilenos (RUT, teléfono, correo, textos)."""
import re

_EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]{2,}$")


def dv_correcto(cuerpo: str) -> str:
    """Dígito verificador (módulo 11) que le corresponde a los números del RUN/RUT."""
    suma = sum(int(d) * f for d, f in zip(reversed(cuerpo), [2, 3, 4, 5, 6, 7] * 3))
    return {11: "0", 10: "K"}.get(11 - suma % 11, str(11 - suma % 11))


def rut_valido(rut: str) -> bool:
    """True si el dígito verificador del RUT (ya normalizado) es correcto."""
    return dv_correcto(rut[:-1]) == rut[-1]


def normalizar_rut(valor: str, nombre: str = "RUT") -> str:
    """'12345678-5' / '12.345.678-5' -> '12.345.678-5'. Valida largo (7-8 dígitos + DV) y dígito verificador."""
    limpio = re.sub(r"[.\-\s]", "", valor or "").upper()
    if not re.fullmatch(r"\d{7,8}[\dK]", limpio):
        raise ValueError(f"El {nombre} debe tener 7 u 8 números y un dígito verificador (0-9 o K). Ejemplo: 12.345.678-5")
    if not rut_valido(limpio):
        cuerpo = f"{int(limpio[:-1]):,}".replace(",", ".")
        raise ValueError(f"El dígito verificador del {nombre} no corresponde: para {cuerpo} debería ser {dv_correcto(limpio[:-1])}, "
                         f"no {limpio[-1]}. Revise que lo haya escrito bien.")
    cuerpo = f"{int(limpio[:-1]):,}".replace(",", ".")
    return f"{cuerpo}-{limpio[-1]}"


def normalizar_telefono(valor: str) -> str:
    """Teléfono chileno de 9 dígitos (móvil 9XXXXXXXX o fijo con código de área), con o sin +56. -> '+56 9 1234 5678'."""
    s = re.sub(r"[\s\-().]", "", valor or "")
    if not re.fullmatch(r"\+?\d+", s):
        raise ValueError("El teléfono solo puede llevar números, espacios y el signo +.")
    if s.startswith("+56"):
        s = s[3:]
    elif s.startswith("56") and len(s) == 11:
        s = s[2:]
    if not re.fullmatch(r"[2-9]\d{8}", s):
        raise ValueError("El teléfono debe tener 9 dígitos. Ejemplo: +56 9 8765 4321")
    return f"+56 {s[0]} {s[1:5]} {s[5:]}"


def validar_email(valor: str) -> str:
    """Correo en minúsculas; ValueError con un mensaje claro si no es válido."""
    v = (valor or "").strip().lower()
    if len(v) > 254 or not _EMAIL.match(v):
        if "@" not in v:
            raise ValueError("Al correo le falta el «@». Ejemplo: nombre@correo.cl")
        if re.search(r"\s", v) or v.count("@") > 1:
            raise ValueError("El correo no puede llevar espacios ni más de un «@». Ejemplo: nombre@correo.cl")
        raise ValueError("El correo está incompleto: después del «@» falta el dominio. Ejemplo: nombre@correo.cl")
    return v


def texto(valor: str, etiqueta: str, minimo: int, maximo: int) -> str:
    """Texto sin espacios de más; ValueError si su largo no está entre `minimo` y `maximo`."""
    v = re.sub(r"\s+", " ", valor or "").strip()
    if not minimo <= len(v) <= maximo:
        raise ValueError(f"{etiqueta} debe tener entre {minimo} y {maximo} caracteres.")
    return v


_LETRA = r"[^\W\d_]"  # letra Unicode (Python `re` no tiene \p{L})


def nombre_persona(valor: str) -> str:
    """Nombre del cliente: solo letras y signos comunes de nombres."""
    v = texto(valor, "El nombre del cliente", 3, 80)
    if not re.fullmatch(r"(?:[^\W\d_]|[ '.\-])+", v) or len(re.findall(_LETRA, v)) < 2:
        raise ValueError("El nombre del cliente solo puede llevar letras, espacios, guion, punto o apóstrofo (sin números ni símbolos).")
    return v


def direccion(valor: str) -> str:
    """Dirección del terreno: debe nombrar la calle, camino o sector (no solo números)."""
    v = texto(valor, "La dirección del terreno", 5, 150)
    if len(re.findall(_LETRA, v)) < 3:
        raise ValueError("La dirección del terreno debe incluir el nombre de la calle, camino o sector: no puede ser solo números.")
    return v


# Firma (primeros bytes) de cada tipo de archivo que se acepta subir. El tipo que declara el navegador en el data URL lo
# elige quien sube el archivo, así que no basta: el contenido tiene que empezar como corresponde a ese tipo.
_FIRMAS = {
    "image/jpeg": (b"\xff\xd8\xff",),
    "image/png": (b"\x89PNG",),
    "application/pdf": (b"%PDF-",),
}


def contenido_coincide(mime: str, contenido: bytes) -> bool:
    """¿Los bytes son de verdad del tipo declarado? WebP es un contenedor RIFF con la marca WEBP en los bytes 8 a 12."""
    if mime == "image/webp":
        return contenido[:4] == b"RIFF" and contenido[8:12] == b"WEBP"
    return any(contenido.startswith(f) for f in _FIRMAS.get(mime, ()))
