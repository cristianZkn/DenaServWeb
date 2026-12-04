"""Validación de datos de entrada (RUN, teléfono, correo, nombres, CRUD)."""
from django.test import Client, TestCase

from ..api import create_jwt_token
from ..dominio import validadores as v
from ..models import Usuario


class ValidacionDatosTests(TestCase):
    def setUp(self):
        u = Usuario.objects.create(rut="9-9", nombre_completo="V", email="v@d.cl")
        self.c, self.h = Client(), {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(u)}"}

    def post(self, **extra):
        d = {"cliente_nombre": "Juan Pérez", "direccion_terreno": "Calle Uno 1", "superficie_m2": 30}
        return self.c.post("/api/cotizaciones/", {**d, **extra}, content_type="application/json", **self.h)

    def test_rut_y_telefono_se_normalizan(self):
        r = self.post(cliente_rut="12345678-5", cliente_telefono="912345678")
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual((r.json()["cliente_rut"], r.json()["cliente_telefono"]), ("12.345.678-5", "+56 9 1234 5678"))

    def test_rechaza_datos_invalidos(self):
        for extra in ({"cliente_rut": "12345678-9"}, {"cliente_rut": "abc"}, {"cliente_telefono": "123"},
                      {"cliente_telefono": "+56 9 1234 56789"}, {"cliente_nombre": "A"}, {"cliente_nombre": "x" * 151},
                      {"direccion_terreno": "abc"}, {"superficie_m2": 0}, {"superficie_m2": -5}, {"distancia_flete_km": -1}):
            r = self.post(**extra)
            self.assertEqual(r.status_code, 422, extra)
            self.assertIn("message", r.json())

    def test_rut_y_telefono_vacios_son_opcionales(self):
        self.assertEqual(self.post(cliente_rut="", cliente_telefono="").status_code, 200)


class ValidacionCrudsTests(TestCase):
    def setUp(self):
        u = Usuario.objects.create(rut="11.111.111-1", nombre_completo="Admin", email="admin@x.cl")
        self.h = {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(u)}"}

    def _prov(self, rut):
        return self.client.post("/api/proveedores/", {"rut_empresa": rut, "razon_social": "Maderas SpA"}, content_type="application/json", **self.h)

    def test_proveedor_exige_rut_real_y_no_duplicado(self):
        self.assertEqual(self._prov("76.123.456-7").status_code, 422)
        self.assertEqual(self._prov("abc").status_code, 422)
        self.assertEqual(self._prov("76123456-0").json()["rut_empresa"], "76.123.456-0")
        self.assertEqual(self._prov("76.123.456-0").status_code, 400)

    def test_catalogo_rechaza_valores_invalidos(self):
        def post(**d):
            return self.client.post("/api/catalogo-tipos/", {"categoria": "TABIQUERIA", "nombre": "Pino", "unidad_medida": "UN", **d}, content_type="application/json", **self.h)
        self.assertEqual(post(precio_base_unitario=-1).status_code, 422)
        self.assertEqual(post(fuente_url="ftp://x").status_code, 422)
        self.assertEqual(post(precio_base_unitario=1000).status_code, 200)


class RunYCorreoMensajesTests(TestCase):
    def test_el_run_con_digito_verificador_incorrecto_dice_cual_deberia_ser(self):
        with self.assertRaises(ValueError) as e:
            v.normalizar_rut("12.121.212-1", "RUN")
        self.assertIn("debería ser 9", str(e.exception))
        self.assertIn("12.121.212", str(e.exception))
        self.assertEqual(v.normalizar_rut("12121212-9", "RUN"), "12.121.212-9")

    def test_un_run_con_letras_o_largo_incorrecto_explica_el_formato(self):
        for malo in ("kkkkkkkk-k", "12345-6", "abc", ""):
            with self.assertRaises(ValueError) as e:
                v.normalizar_rut(malo, "RUN")
            self.assertIn("7 u 8 números", str(e.exception), malo)

    def test_el_correo_incompleto_dice_que_falta(self):
        for malo, frase in (("gmail.com", "falta el «@»"), ("ana@", "falta el dominio"), ("a b@c.cl", "espacios")):
            with self.assertRaises(ValueError) as e:
                v.validar_email(malo)
            self.assertIn(frase, str(e.exception), malo)


class NombreYDireccionTests(TestCase):
    def test_nombre_rechaza_numeros_y_largo(self):
        for malo in ("1" * 32, "Juan 2", "J.", "a" * 81):
            with self.assertRaises(ValueError, msg=malo):
                v.nombre_persona(malo)
        self.assertEqual(v.nombre_persona("María José O'Higgins-Pérez"), "María José O'Higgins-Pérez")

    def test_direccion_exige_letras_y_largo(self):
        for mala in ("111111111", "a" * 151):
            with self.assertRaises(ValueError, msg=mala):
                v.direccion(mala)
        self.assertEqual(v.direccion("Parcela 14, Camino Los Boldos"), "Parcela 14, Camino Los Boldos")
