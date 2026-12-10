"""Búsqueda de texto que ignora tildes, diéresis, eñes y mayúsculas: «gonzalez» encuentra «González».

Usa TRANSLATE de PostgreSQL sobre la columna, así no hace falta la extensión unaccent en la base."""
from django.db.models import F, Func, Q, Value

CON_TILDE = "áéíóúüñàèìòùÁÉÍÓÚÜÑÀÈÌÒÙ"
SIN_TILDE = "aeiouunaeiouAEIOUUNAEIOU"
assert len(CON_TILDE) == len(SIN_TILDE)
_TABLA = str.maketrans(CON_TILDE, SIN_TILDE)


def sin_tildes(texto: str) -> str:
    """«Peña González» -> «Pena Gonzalez»."""
    return (texto or "").translate(_TABLA)


def filtrar(qs, texto: str, *campos: str):
    """Filas cuyo algún campo contiene `texto`, sin importar tildes ni mayúsculas (icontains sobre el campo sin tildes)."""
    b = sin_tildes((texto or "").strip())
    if not b:
        return qs
    alias = {f"_sin_tildes_{i}": Func(F(c), Value(CON_TILDE), Value(SIN_TILDE), function="TRANSLATE") for i, c in enumerate(campos)}
    q = Q()
    for nombre in alias:
        q |= Q(**{f"{nombre}__icontains": b})
    return qs.alias(**alias).filter(q)


def sql_contiene(columnas, texto: str):
    """(condición SQL, parámetros) para SQL directo: alguna columna contiene `texto`, sin tildes ni mayúsculas.
    % y _ del usuario son literales, no comodines (mismo criterio que icontains del ORM)."""
    literal = sin_tildes(texto.strip()).replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    cond = " OR ".join(f"TRANSLATE({c}, '{CON_TILDE}', '{SIN_TILDE}') ILIKE %s" for c in columnas)
    return f"({cond})", [f"%{literal}%"] * len(columnas)
