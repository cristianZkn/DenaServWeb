"""Portafolio de obras y catálogo de casas de la página pública."""
import base64

from django.core.cache import cache
from django.test import TestCase

from ..api import create_jwt_token
from ..models import Usuario


class PortafolioEtiquetaTests(TestCase):
    def test_la_vineta_se_guarda_se_publica_y_solo_admite_valores_validos(self):
        cache.clear()
        u = Usuario.objects.create(rut="12345678-9", nombre_completo="A", email="a@d.cl", google_id="g1", activo=True)
        h = {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(u)}"}
        crear = lambda **kw: self.client.post("/api/portafolio/", {"titulo": "Casa 54 m²", **kw}, content_type="application/json", **h)
        r = crear(etiqueta="NUEVO")
        self.assertEqual((r.status_code, r.json()["etiqueta"]), (200, "NUEVO"))
        self.assertEqual(self.client.get("/api/portafolio/").json()[0]["etiqueta"], "NUEVO")
        self.assertEqual(crear(etiqueta="OFERTON").status_code, 422)
        p = self.client.patch(f"/api/portafolio/{r.json()['id']}/", {"etiqueta": None}, content_type="application/json", **h)
        self.assertEqual((p.status_code, p.json()["etiqueta"]), (200, ""))


class CatalogoCasasTests(TestCase):
    def setUp(self):
        cache.clear()
        u = Usuario.objects.create(rut="12345678-9", nombre_completo="A", email="a@d.cl", google_id="g1", activo=True)
        self.h = {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(u)}"}

    def crear(self, **kw):
        base = {"nombre": "Modelo Familia", "m2": 54, "dormitorios": 2, "banos": 1, "incluye": ["Cubierta de zinc", "Ventanas de aluminio"]}
        return self.client.post("/api/catalogo-casas/", {**base, **kw}, content_type="application/json", **self.h)

    def test_crud_publico_y_admin(self):
        r = self.crear(etiqueta="Más consultado", resumen="Dos dormitorios.")
        self.assertEqual(r.status_code, 200)
        d = r.json()
        self.assertEqual((d["m2"], d["incluye"], d["etiqueta"]), (54, ["Cubierta de zinc", "Ventanas de aluminio"], "Más consultado"))
        self.crear(nombre="Oculta", publicado=False)
        self.assertEqual([c["nombre"] for c in self.client.get("/api/catalogo-casas/").json()], ["Modelo Familia"])       # el público no ve las ocultas
        self.assertEqual(len(self.client.get("/api/catalogo-casas/admin/", **self.h).json()), 2)
        self.assertEqual(self.client.get("/api/catalogo-casas/admin/").status_code, 401)                                  # el admin exige sesión
        p = self.client.patch(f"/api/catalogo-casas/{d['id']}/", {"m2": 60, "incluye": ["Solo una"]}, content_type="application/json", **self.h)
        self.assertEqual((p.status_code, p.json()["m2"], p.json()["incluye"]), (200, 60, ["Solo una"]))
        self.assertEqual(self.client.delete(f"/api/catalogo-casas/{d['id']}/", **self.h).status_code, 200)
        self.assertEqual(self.client.delete(f"/api/catalogo-casas/{d['id']}/", **self.h).status_code, 404)

    def test_valida_los_datos_y_exige_sesion_para_escribir(self):
        self.assertEqual(self.crear(nombre="ab").status_code, 422)
        self.assertEqual(self.crear(m2=-5).status_code, 422)
        self.assertEqual(self.crear(incluye=["x"] * 9).status_code, 422)
        self.assertEqual(self.client.post("/api/catalogo-casas/", {"nombre": "Sin sesión"}, content_type="application/json").status_code, 401)

    def test_sube_y_sirve_imagenes(self):
        png = base64.b64encode(b"\x89PNG\r\n\x1a\n" + b"0" * 64).decode()
        d = self.crear(imagenes=[f"data:image/png;base64,{png}"]).json()
        self.assertEqual(len(d["imagenes"]), 1)
        self.assertEqual(self.client.get(d["imagenes"][0]).status_code, 200)
