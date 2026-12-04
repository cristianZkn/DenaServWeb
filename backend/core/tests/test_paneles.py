"""Gráficos del panel y resumen del proyecto con IA."""
from unittest import mock

import requests
from django.core.cache import cache
from django.test import Client, override_settings, TestCase
from django.utils import timezone

from ..api import create_jwt_token
from ..dominio import calculo
from ..models import Cotizacion, HitoPago, Usuario


class EstadisticasPanelTests(TestCase):
    def setUp(self):
        u = Usuario.objects.create(rut="3-9", nombre_completo="Panel", email="panel@d.cl")
        self.c, self.h = Client(), {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(u)}"}

    def crear(self, nombre):
        return self.c.post("/api/cotizaciones/", {"cliente_nombre": nombre, "direccion_terreno": "Calle Uno 1", "superficie_m2": 40},
                           content_type="application/json", **self.h).json()

    def test_cuenta_por_estado_y_por_trimestre(self):
        self.crear("Cliente Uno")                                              # Cotizado
        en_obra = self.crear("Cliente Dos")
        listo = self.crear("Cliente Tres")
        for hito in HitoPago.objects.filter(cotizacion_id=en_obra["id"]).order_by("id")[:1]:
            self.c.patch(f"/api/hitos-pago/{hito.id}/", {"pago_completo": True}, content_type="application/json", **self.h)
        for hito in HitoPago.objects.filter(cotizacion_id=listo["id"]).order_by("id"):
            self.c.patch(f"/api/hitos-pago/{hito.id}/", {"pago_completo": True}, content_type="application/json", **self.h)
        e = self.c.get("/api/cotizaciones/estadisticas/", **self.h).json()
        self.assertEqual((e["cotizados"], e["en_ejecucion"], e["terminados"]), (1, 1, 1))
        self.assertEqual(len(e["trimestres"]), 4)
        actual = e["trimestres"][-1]                                           # el trimestre en curso es el último
        self.assertEqual((actual["creados"], actual["terminados"]), (3, 1))

    def test_ganancia_del_trimestre_separada_por_estado(self):
        cot = self.crear("Cliente Uno")
        for hito in HitoPago.objects.filter(cotizacion_id=cot["id"]).order_by("id"):
            self.c.patch(f"/api/hitos-pago/{hito.id}/", {"pago_completo": True}, content_type="application/json", **self.h)
        self.crear("Cliente Dos")                                              # sigue cotizado, con la misma ganancia
        c = Cotizacion.objects.get(id=cot["id"])
        esperada = calculo.ganancia_neta(c)
        self.assertGreater(esperada, 0)
        actual = self.c.get("/api/cotizaciones/estadisticas/", **self.h).json()["trimestres"][-1]
        self.assertEqual((actual["ganancia_terminadas"], actual["ganancia_cotizadas"], actual["ganancia_ejecucion"]), (esperada, esperada, 0))
        self.assertEqual(self.c.get("/api/cotizaciones/estadisticas/", **self.h).json()["trimestres"][0]["ganancia_terminadas"], 0)

    def test_estadisticas_por_anio_y_buscar(self):
        self.crear("Cliente Uno")
        self.crear("Otra Persona")
        url = "/api/cotizaciones/estadisticas/"
        año = timezone.localdate().year
        e = self.c.get(url, {"anio": año}, **self.h).json()
        self.assertEqual([t["etiqueta"] for t in e["trimestres"]], [f"T{i} {año}" for i in (1, 2, 3, 4)])
        self.assertEqual(sum(t["creados"] for t in e["trimestres"]), 2)
        self.assertEqual(sum(t["creados"] for t in self.c.get(url, {"anio": año - 1}, **self.h).json()["trimestres"]), 0)
        e = self.c.get(url, {"buscar": "otra"}, **self.h).json()
        self.assertEqual((e["cotizados"], e["trimestres"][-1]["creados"]), (1, 1))
        self.assertEqual(self.c.get(url, {"buscar": "' OR 1=1 --"}, **self.h).json()["cotizados"], 0)
        self.assertEqual(len(self.c.get(url, **self.h).json()["trimestres"]), 4)         # sin parámetros: últimos 4 trimestres
        for malo in ({"anio": 1999}, {"anio": año + 2}, {"anio": "x"}, {"buscar": "a" * 61}):
            self.assertIn(self.c.get(url, malo, **self.h).status_code, (400, 422), malo)

    def test_requiere_sesion(self):
        self.assertEqual(self.client.get("/api/cotizaciones/estadisticas/").status_code, 401)


class ResumenProyectoTests(TestCase):
    def setUp(self):
        cache.clear()
        u = Usuario.objects.create(rut="12345678-9", nombre_completo="A", email="a@d.cl", google_id="g1", activo=True)
        self.h = {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(u)}"}
        self.cot = Cotizacion.objects.create(codigo_cotizacion="COT-R", cliente_nombre="Juan Pérez", cliente_rut="12345678-5",
                                             direccion_terreno="Calle Secreta 123", superficie_m2=60, costo_total=1000000, usuario=u)
        HitoPago.objects.create(cotizacion=self.cot, fase="ANTICIPO_40", porcentaje=40, monto_pago=400000)

    def pedir(self, para="interno"):
        return self.client.post(f"/api/cotizaciones/{self.cot.id}/resumen/?para={para}", **self.h)

    def test_sin_clave_entrega_el_resumen_base_sin_datos_personales(self):
        r = self.pedir()
        d = r.json()
        self.assertEqual((r.status_code, d["origen"]), (200, "base"))
        self.assertIn("60 m²", d["texto"])
        self.assertIn("Pendiente: anticipo", d["texto"])
        self.assertNotIn("Juan", d["texto"])

    def test_con_ia_usa_su_texto_y_no_envia_datos_personales_y_si_falla_cae_al_base(self):
        resp = mock.Mock(); resp.raise_for_status.return_value = None
        resp.json.return_value = {"choices": [{"message": {"content": "Todo va bien."}}]}
        with override_settings(GROQ_API_KEY="k"):
            with mock.patch("core.servicios.resumen.requests.post", return_value=resp) as p:
                d = self.pedir("cliente").json()
            enviado = str(p.call_args.kwargs["json"])
            self.assertEqual((d["origen"], d["texto"]), ("ia", "Todo va bien."))
            self.assertNotIn("Secreta", enviado); self.assertNotIn("Juan", enviado); self.assertNotIn("12345678", enviado)
            with mock.patch("core.servicios.resumen.requests.post", side_effect=requests.ConnectionError()):
                self.assertEqual(self.pedir().json()["origen"], "base")

    def test_ia_con_tiempo_maximo_y_errores_del_servicio_externo_cae_al_resumen_base(self):
        caida = mock.Mock()
        caida.raise_for_status.side_effect = requests.HTTPError(response=mock.Mock(status_code=500, text="boom"))
        with override_settings(GROQ_API_KEY="k"):
            with mock.patch("core.servicios.resumen.requests.post", side_effect=requests.Timeout()) as p:
                self.assertEqual(self.pedir().json()["origen"], "base")             # se agotó la espera
            self.assertEqual(p.call_args.kwargs["timeout"], 20)                     # la llamada nunca queda colgada
            with mock.patch("core.servicios.resumen.requests.post", return_value=caida):
                self.assertEqual(self.pedir().json()["origen"], "base")             # el servicio respondió con error
            malformada = mock.Mock(); malformada.raise_for_status.return_value = None; malformada.json.return_value = {"choices": []}
            with mock.patch("core.servicios.resumen.requests.post", return_value=malformada):
                self.assertEqual(self.pedir().json()["origen"], "base")             # respuesta sin el formato esperado

    def test_valida_el_destino_y_la_cotizacion(self):
        self.assertEqual(self.pedir("otro").status_code, 400)
        self.assertEqual(self.client.post("/api/cotizaciones/99999/resumen/", **self.h).status_code, 404)
