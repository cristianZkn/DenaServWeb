"""Precio del combustible: CNE, estaciones, zonas y precios manuales."""
from datetime import timedelta
from unittest import mock

import requests
from django.test import TestCase
from django.utils import timezone

from ..api import create_jwt_token
from ..dominio.calculo import TARIFAS_META
from ..models import PrecioCombustible, RegistroAuditoria, Usuario
from ..servicios import combustibles


class CombustiblesCneTests(TestCase):
    FILAS = [{"zona_geografica_nombre": z, "combustible_nombre_largo": n, "precio_promedio": p}
             for z in ("Zona Centro", "Zona Sur") for n, p in (("Gasolina 93", "1614.4"), ("Gasolina 95", "1649"), ("Gasolina 97", "1688"),
                                                                ("Petroleo Diesel", "1619"), ("GLP Vehicular", "710"))]

    def _cne(self, filas):
        r = mock.Mock(); r.json.return_value = {"data": filas}; r.raise_for_status.return_value = None
        return mock.patch("core.servicios.combustibles.requests.get", return_value=r)

    def test_lee_la_zona_configurada_y_guarda_los_precios(self):
        with self._cne(self.FILAS):
            precios = combustibles.listar()
        self.assertEqual({p["tipo"]: p["precio"] for p in precios}, {"93": 1614, "95": 1649, "97": 1688, "DIESEL": 1619})
        with self._cne([]) as sin_red:   # vigentes: no vuelve a consultar
            combustibles.listar()
        sin_red.assert_not_called()

    def test_si_la_cne_falla_se_usa_el_ultimo_precio_guardado(self):
        for t, p in (("93", 1), ("95", 2), ("97", 3), ("DIESEL", 4)):
            PrecioCombustible.objects.create(tipo=t, precio=p, actualizado_en=timezone.now() - timedelta(days=2))
        with mock.patch("core.servicios.combustibles.requests.get", side_effect=requests.ConnectionError()):
            self.assertEqual([p["precio"] for p in combustibles.listar()], [1, 2, 3, 4])

    def test_sin_precios_guardados_ni_cne_da_error_claro(self):
        with mock.patch("core.servicios.combustibles.requests.get", side_effect=requests.ConnectionError()):
            with self.assertRaises(ValueError):
                combustibles.listar()


class CombustibleManualTests(TestCase):
    def setUp(self):
        u = Usuario.objects.create(rut="7-7", nombre_completo="T", email="t@d.cl")
        self.h = {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(u)}"}

    def caida(self):
        return mock.patch("core.servicios.combustibles.requests.get", side_effect=requests.ConnectionError())

    def fijar(self, tipo, valor):
        return self.client.put(f"/api/combustibles/{tipo}", {"valor": valor}, content_type="application/json", **self.h)

    def test_con_la_cne_caida_se_cotiza_con_los_precios_manuales(self):
        with self.caida():
            estado = self.client.get("/api/combustibles/estado/", **self.h).json()
            self.assertIn("CNE", estado["error"])
            self.assertEqual([f["precio"] for f in estado["filas"]], [None] * 4)      # se pueden editar aunque no haya ninguno
            for tipo, v in (("93", 1500), ("95", 1600), ("97", 1700), ("DIESEL", 1400)):
                self.assertEqual(self.fijar(tipo, v).status_code, 200)
            r = self.client.post("/api/cotizaciones/calcular", {"superficie_m2": 40, "distancia_km": 30, "modo_tarifas": True, "n_trabajadores": 2,
                                 "traslados": [{"tipo": "FLETE", "combustible": "DIESEL", "dias": 2}]}, content_type="application/json", **self.h)
        self.assertEqual((r.status_code, float(r.json()["costo_flete"])), (200, 3 * 1400 * 2))

    def test_la_consulta_a_la_cne_no_pisa_un_precio_manual_y_se_puede_volver(self):
        filas = [{"zona_geografica_nombre": "Zona Centro", "combustible_nombre_largo": n, "precio_promedio": "1000"}
                 for n in ("Gasolina 93", "Gasolina 95", "Gasolina 97", "Petroleo Diesel")]
        resp = mock.Mock(); resp.json.return_value = {"data": filas}; resp.raise_for_status.return_value = None
        with mock.patch("core.servicios.combustibles.requests.get", return_value=resp):
            combustibles.actualizar()
            self.fijar("93", 2000)
            combustibles.actualizar()
            precios = {f["tipo"]: (f["precio"], f["manual"]) for f in combustibles.listar()}
            self.assertEqual((precios["93"], precios["95"]), ((2000, True), (1000, False)))
            r = self.client.delete("/api/combustibles/93", **self.h)
            self.assertEqual(r.status_code, 200)
            self.assertEqual({f["tipo"]: f["precio"] for f in r.json()["filas"]}["93"], 1000)
        with self.caida():
            self.fijar("93", 2000)
            self.assertEqual(self.client.delete("/api/combustibles/93", **self.h).status_code, 503)   # sigue el manual

    def test_rechaza_precio_cero_y_combustible_desconocido(self):
        self.assertEqual(self.fijar("93", 0).status_code, 400)
        self.assertEqual(self.fijar("91", 1000).status_code, 404)

    def test_consultas_y_cambios_manuales_quedan_en_la_auditoria(self):
        filas = [{"zona_geografica_nombre": "Zona Centro", "combustible_nombre_largo": n, "precio_promedio": "1000"}
                 for n in ("Gasolina 93", "Gasolina 95", "Gasolina 97", "Petroleo Diesel")]
        resp = mock.Mock(); resp.json.return_value = {"data": filas}; resp.raise_for_status.return_value = None
        with mock.patch("core.servicios.combustibles.requests.get", return_value=resp):
            self.assertEqual(self.client.post("/api/combustibles/actualizar/", **self.h).status_code, 200)
            self.fijar("93", 2000)
            self.client.delete("/api/combustibles/93", **self.h)
        detalles = list(RegistroAuditoria.objects.filter(entidad="Combustible").order_by("id").values_list("accion", "detalle", "usuario_nombre"))
        self.assertEqual([d[0] for d in detalles], ["ACTUALIZAR", "MODIFICAR", "MODIFICAR"])
        self.assertIn("Consulta a la CNE: Bencina 93 $1.000", detalles[0][1])
        self.assertEqual(detalles[1][1], "Bencina 93: $1.000 → $2.000 por litro (ingresado a mano)")
        self.assertIn("vuelve al precio de la CNE, $2.000 → $1.000", detalles[2][1])
        self.assertEqual({d[2] for d in detalles}, {"T"})


class CombustibleCentroSurTests(TestCase):
    def test_promedia_la_zona_centro_y_la_zona_sur_e_ignora_las_demas(self):
        filas = [{"zona_geografica_nombre": z, "combustible_nombre_largo": n, "precio_promedio": str(p)}
                 for z, p in (("Zona Centro", 1600), ("Zona Sur", 1700), ("Zona Norte", 9999))
                 for n in ("Gasolina 93", "Gasolina 95", "Gasolina 97", "Petroleo Diesel")]
        r = mock.Mock(); r.json.return_value = {"data": filas}; r.raise_for_status.return_value = None
        with mock.patch("core.servicios.combustibles.requests.get", return_value=r):
            precios = combustibles.leer_cne()
        self.assertEqual(precios, {"93": 1650, "95": 1650, "97": 1650, "DIESEL": 1650})
        self.assertEqual(combustibles.nombre_zona(), "Zona Centro + Zona Sur")

    def test_el_catalogo_de_tarifas_ya_no_muestra_traslado_por_tramo_ni_bencina(self):
        claves = {t[0] for t in TARIFAS_META}
        self.assertFalse({"traslado_m2_hasta_35km", "traslado_m2_hasta_100km", "precio_litro"} & claves)


class CombustiblesPorEstacionTests(TestCase):
    """Precio de Copec en Los Ángeles (Biobío) tomado de las estaciones de la CNE, con respaldo zonal."""
    @staticmethod
    def estacion(marca, comuna, region, precios):
        return {"distribuidor": {"marca": marca}, "ubicacion": {"nombre_comuna": comuna, "nombre_region": region},
                "precios": {k: {"precio": str(v)} for k, v in precios.items()}}

    def respuesta(self, estaciones):
        r = mock.Mock(); r.json.return_value = {"data": estaciones}; r.raise_for_status.return_value = None
        return mock.patch("core.servicios.combustibles.requests.get", return_value=r)

    def test_solo_cuenta_copec_de_los_angeles(self):
        est = [self.estacion("COPEC", "Los Ángeles", "Región del Biobío", {"93": 1600, "95": 1640, "97": 1700, "DI": 1500}),
               self.estacion("COPEC", "Los Angeles", "Biobío", {"93": 1608, "95": 1644, "97": 1710, "DI": 1520}),
               self.estacion("SHELL", "Los Ángeles", "Biobío", {"93": 1000, "95": 1000, "97": 1000, "DI": 1000}),
               self.estacion("COPEC", "Providencia", "Metropolitana", {"93": 1900, "95": 1900, "97": 1900, "DI": 1900})]
        with self.respuesta(est):
            precios = combustibles.leer_estaciones()
        self.assertEqual({t: int(p) for t, (p, _) in precios.items()}, {"93": 1604, "95": 1642, "97": 1705, "DIESEL": 1510})
        self.assertEqual(precios["93"][1], "Copec · Los Ángeles")

    def test_si_la_comuna_no_informa_un_combustible_usa_la_region(self):
        est = [self.estacion("COPEC", "Los Ángeles", "Biobío", {"93": 1600, "95": 1640, "97": 1700}),
               self.estacion("COPEC", "Concepción", "Biobío", {"93": 1700, "95": 1700, "97": 1800, "DI": 1600})]
        with self.respuesta(est):
            precios = combustibles.leer_estaciones()
        self.assertEqual((int(precios["DIESEL"][0]), precios["DIESEL"][1]), (1600, "Copec · Región del Biobío"))

    def test_se_guarda_con_el_lugar_y_si_no_hay_estaciones_usa_el_promedio_zonal(self):
        est = [self.estacion("COPEC", "Los Ángeles", "Biobío", {"93": 1600, "95": 1640, "97": 1700, "DI": 1500})]
        with self.respuesta(est):
            combustibles.actualizar()
        self.assertEqual({f["tipo"]: (f["precio"], f["zona"]) for f in combustibles.listar(refrescar=False)}["93"], (1600, "Copec · Los Ángeles"))
        PrecioCombustible.objects.all().delete()
        zonal = [{"zona_geografica_nombre": "Zona Sur", "combustible_nombre_largo": n, "precio_promedio": "1650"}
                 for n in ("Gasolina 93", "Gasolina 95", "Gasolina 97", "Petroleo Diesel")]
        with self.respuesta(zonal):
            combustibles.actualizar()
        self.assertEqual(combustibles.listar(refrescar=False)[0]["zona"], "Zona Centro + Zona Sur")

    def test_lee_el_formato_real_de_la_cne_precio_con_tres_decimales_y_lista_de_combustibles(self):
        self.assertEqual(int(combustibles._numero("1666.000")), 1666)
        self.assertEqual(int(combustibles._numero("1.666")), 1666)
        self.assertEqual(int(combustibles._numero("1.666,00")), 1666)
        self.assertIsNone(combustibles._numero("17"))
        est = {"marca": "COPEC", "comuna": "Los Ángeles", "region": "Biobío",
               "combustibles": [{"nombre_largo": n, "precio": p, "unidad_cobro": "$/L"} for n, p in
                                (("Gasolina 93", "1604.000"), ("Gasolina 95", "1666.000"), ("Gasolina 97", "1700.000"), ("Petroleo Diesel", "1500.000"))]}
        with self.respuesta([est]):
            precios = combustibles.leer_estaciones()
        self.assertEqual({t: int(p) for t, (p, _) in precios.items()}, {"93": 1604, "95": 1666, "97": 1700, "DIESEL": 1500})

    def test_la_cne_entrega_la_marca_como_numero_y_se_usa_la_cadena_mas_grande(self):

        def est(marca, comuna, p93):
            return {"marca": marca, "comuna": comuna, "region": "Biobío", "combustibles": [
                {"nombre_largo": n, "precio": f"{p}.000"} for n, p in (("Gasolina 93", p93), ("Gasolina 95", p93 + 40), ("Gasolina 97", p93 + 100), ("Petroleo Diesel", 1500))]}
        lista = [est(5, "Los Ángeles", 1600), est(5, "Los Ángeles", 1610), est(5, "Concepción", 1700), est(5, "Iquique", 1900), est(5, "Temuco", 1800),
                 est(7, "Los Ángeles", 1000), est(7, "Iquique", 1000), est(9, "Los Ángeles", 1200)]
        with self.respuesta(lista):
            self.assertEqual(int(combustibles.leer_estaciones()["93"][0]), 1605)       # solo la marca 5 (la más grande) y solo Los Ángeles
        with self.respuesta(lista), mock.patch("core.servicios.combustibles.MARCA_ID", "7"):
            self.assertEqual(int(combustibles.leer_estaciones()["93"][0]), 1000)       # marca fijada a mano
