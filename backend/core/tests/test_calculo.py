"""Cálculo del valor de la obra: fórmulas, tarifas, traslados y mano de obra."""
from decimal import Decimal as D

from django.core.cache import cache
from django.test import Client, TestCase

from ..api import create_jwt_token
from ..dominio import calculo
from ..models import CatalogoTipo, Cotizacion, DetalleCotizacionInsumo, ManoObraLinea, Proveedor, Usuario
from ..servicios.precios import _m2_unidad


class CalculoTests(TestCase):
    def test_formulas(self):
        self.assertEqual(calculo.volumen_estabilizado(D(60), D(10)), D("7.2"))
        self.assertEqual(calculo.costo_neto(D(1000), D(15)), D("850"))
        p = calculo.precio_venta(D(1547))
        self.assertEqual((p["neto"], p["iva"], p["total"]), (D(1300), D(247), D(1547)))
        self.assertEqual(sum(h[2] for h in calculo.hitos(D("1547"))), D("1547"))

    def test_endpoint(self):
        u = Usuario.objects.create(rut="8-8", nombre_completo="T", email="t@d.cl")
        res = Client().post("/api/cotizaciones/calcular", {"superficie_m2": 60, "distancia_km": 10, "espesor_cm": 10},
            content_type="application/json", HTTP_AUTHORIZATION=f"Bearer {create_jwt_token(u)}")
        self.assertEqual(res.status_code, 200)
        self.assertIn("total", res.json())


class GananciaNetaTests(TestCase):
    def cot(self, total, mat=0, mo=0, flete=0, niv=0):
        return Cotizacion(costo_total=D(total), costo_materiales=D(mat), costo_mano_obra=D(mo), costo_flete=D(flete), costo_nivelacion=D(niv))

    def test_helper_ganancia_neta(self):
        self.assertEqual(calculo.ganancia_neta(self.cot(1_190_000, 500_000, 200_000, 30_000, 20_000)), 369_748)   # 440.000 / 1,19
        self.assertEqual(calculo.ganancia_neta(self.cot(1_000_000, 900_000, 200_000)), -84_034)                  # pérdida: negativa, sin piso
        self.assertEqual(calculo.ganancia_neta(self.cot(D("1.785"), 0)), 2)                                      # exactamente 1,5 -> 2 (round() de Python daría 2 por par)
        self.assertEqual(calculo.ganancia_neta(self.cot(D("0.595"), 0)), 1)                                      # exactamente 0,5 -> 1 (round() daría 0)
        self.assertEqual(calculo.ganancia_neta(self.cot(D("-0.595"), 0)), -1)                                    # half-up simétrico


class TarifasEmpresaTests(TestCase):
    def test_tramos_de_traslado_y_ganancia_fija(self):
        r = calculo.calcular(10, 20, 0, 0)
        self.assertEqual((r["costo_flete"], r["costo_mano_obra"], r["ganancia"]), (50000, 250000, 300000))
        self.assertEqual(calculo.calcular(10, 80, 0, 0)["costo_flete"], 100000)
        with self.assertRaises(ValueError):
            calculo.calcular(10, 101, 0, 0)

    def test_vigas_a_la_vista(self):
        self.assertEqual(calculo.calcular(10, 0, 0, 0, m2_vigas_vista=2)["costo_vigas_vista"], 130000)


    def test_precio_195k_incluye_iva_y_referencia_de_materiales(self):
        r = calculo.calcular(10, 20, 0, 0)  # sin catálogo: materiales = referencia $135.000/m²
        self.assertEqual(r["total"], 1950000)  # 135k + 25k + 30k + 5k por m² x 10 m², IVA incluido


    def test_solo_radier(self):
        r = calculo.calcular(20, 10, 0, 0, tipo_proyecto="SOLO_RADIER")
        self.assertEqual((r["costo_materiales"], r["costo_flete"], r["total"]), (750000, 100000, 850000))  # radier + traslado (10 km: $5.000/m²)
        self.assertEqual(r["neto"] + r["iva"], r["total"])
        self.assertEqual(sum(h["monto"] for h in r["hitos"]), r["total"])
        self.assertEqual(calculo.calcular(20, 10, 0, 0, tipo_proyecto="SOLO_RADIER", radier_m2=40000)["total"], 900000)


    def test_m2_desde_nombre(self):
        self.assertAlmostEqual(_m2_unidad("OSB SMARTSIDE PANEL R4 11.1MM 1.22 X 2.44"), 2.9768, places=3)
        self.assertAlmostEqual(_m2_unidad("OSB LAP SIDING 9.5 MM 200X4880"), 0.976, places=3)
        self.assertAlmostEqual(_m2_unidad("Siding metal 1.6x38x380 cm cedro"), 1.444, places=3)
        self.assertAlmostEqual(_m2_unidad("Siding 0.19x3.66 m"), 0.6954, places=3)
        self.assertIsNone(_m2_unidad("Revestimiento sin medidas"))


class FlujoEmpresaTests(TestCase):
    def test_estabilizado_cubicado_aparte_de_la_cotizacion_inicial(self):
        n = calculo.nivelacion(10, 10)  # 10 m² x 10 cm x 1,20 = 1,2 m³ a $32.000
        self.assertEqual((n["m3"], n["costo"], n["modalidad"]), (D("1.20"), 38400, "EMPRESA"))
        self.assertEqual(calculo.nivelacion(10, 10, arido_empresa=False)["costo"], 0)
        self.assertNotIn("costo_nivelacion", calculo.calcular(10, 0))

    def test_revestimiento_mas_caro_suma_solo_la_diferencia(self):
        base = calculo.calcular(10, 0, precio_revest_m2=10000, revest_min_m2=10000)["costo_materiales_total"]
        caro = calculo.calcular(10, 0, precio_revest_m2=12000, revest_min_m2=10000)
        self.assertEqual(base, 1350000)  # referencia $135.000/m²
        self.assertEqual(caro["costo_materiales_total"] - base, 20000)  # 2.000/m² x 10 m²

    def test_visita_tecnica_suma_al_valor_y_reparte_en_hitos_pendientes(self):
        u = Usuario.objects.create(rut="5-5", nombre_completo="N", email="n@d.cl")
        h = {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(u)}"}
        c = Client()
        cot = c.post("/api/cotizaciones/", {"cliente_nombre": "Cliente X", "direccion_terreno": "Calle Uno 1", "superficie_m2": 10},
                     content_type="application/json", **h).json()
        antes = Cotizacion.objects.get(id=cot["id"]).costo_total
        url = f"/api/cotizaciones/{cot['id']}/nivelacion"
        prev = c.post(url, {"espesor_cm": 10}, content_type="application/json", **h).json()
        self.assertEqual(Cotizacion.objects.get(id=cot["id"]).costo_total, antes)  # vista previa: no guarda
        c.post(url, {"espesor_cm": 10, "aplicar": True}, content_type="application/json", **h)
        cobj = Cotizacion.objects.get(id=cot["id"])
        self.assertEqual(cobj.costo_total, antes + D(str(prev["costo"])))
        self.assertEqual(sum(x.monto_pago for x in cobj.hitos_pago.all()), cobj.costo_total)
        # el cliente compra el árido: se resta lo sumado
        c.post(url, {"espesor_cm": 10, "arido_empresa": False, "aplicar": True}, content_type="application/json", **h)
        cobj.refresh_from_db()
        self.assertEqual((cobj.costo_total, cobj.nivelacion_modalidad), (antes, "CLIENTE"))


class ModoListaTests(TestCase):
    """El valor sale de la lista: materiales + maestros + traslado + vigas + ganancia (sin tarifas por m²)."""
    def setUp(self):
        u = Usuario.objects.create(rut="9-1", nombre_completo="L", email="l@d.cl")
        self.c, self.h = Client(), {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(u)}"}
        prov = Proveedor.objects.create(rut_empresa="PROV-L", razon_social="Prov L")
        self.cem = CatalogoTipo.objects.create(categoria="BASE_RADIER", nombre="Saco cemento", unidad_medida="SACO",
                                               precio_base_unitario=5000, proveedor=prov)
        self.base = {"superficie_m2": 50, "distancia_km": 10, "modo_lista": True, "m2_vigas_vista": 10,
                     "ganancia_m2": 30000,
                     "materiales": [{"catalogo_id": self.cem.id, "cantidad": 10}],
                     "maestros": [{"cantidad": 2, "cobro": 400000}]}

    def calcular(self, **over):
        return self.c.post("/api/cotizaciones/calcular", {**self.base, **over}, content_type="application/json", **self.h)

    def test_formula_exacta(self):
        r = self.calcular().json()
        materiales, mano, flete, vigas, ganancia = 50000, 800000, 50 * 5000, 10 * 65000, 50 * 30000
        self.assertEqual(float(r["costo_materiales_total"]), materiales)
        self.assertEqual(float(r["costo_mano_obra"]), mano)
        self.assertEqual(float(r["costo_flete"]), flete)
        self.assertEqual(float(r["total"]), materiales + mano + flete + vigas + ganancia)
        self.assertEqual(float(r["mano_obra_lineas"][0]["subtotal"]), mano)

    def test_sin_lista_no_inventa_materiales_ni_mano_de_obra(self):
        r = self.calcular(materiales=[], maestros=[]).json()
        self.assertEqual((float(r["costo_materiales_total"]), float(r["costo_mano_obra"])), (0, 0))

    def test_radier_no_cobra_vigas(self):
        r = self.calcular(tipo_proyecto="SOLO_RADIER").json()
        self.assertEqual(float(r["costo_vigas_vista"]), 0)

    def test_modo_antiguo_no_cambia(self):
        r = self.calcular(modo_lista=False, materiales=[], maestros=[]).json()
        self.assertGreater(float(r["costo_mano_obra"]), 0)  # tarifa por m² de las cotizaciones antiguas

    def test_guarda_maestros_y_conserva_valor_al_reajustar(self):
        cot = self.c.post("/api/cotizaciones/", {"cliente_nombre": "Cliente Lista", "direccion_terreno": "Calle Uno 1",
                          "superficie_m2": 50, "distancia_flete_km": 10, "m2_vigas_vista": 10, "modo_lista": True,
                          "materiales": self.base["materiales"], "maestros": self.base["maestros"]},
                          content_type="application/json", **self.h).json()
        self.assertEqual(ManoObraLinea.objects.get(cotizacion_id=cot["id"]).cobro, 400000)
        self.assertTrue(cot["modo_lista"])
        r = self.c.patch(f"/api/cotizaciones/{cot['id']}/", {"superficie_m2": 50, "aplicar": False},
                         content_type="application/json", **self.h).json()
        self.assertEqual(float(r["diferencia"]), 0)

    def test_pagos_diferenciados_se_suman(self):
        r = self.calcular(maestros=[{"cantidad": 2, "cobro": 400000}, {"cantidad": 1, "cobro": 250000}]).json()
        self.assertEqual(float(r["costo_mano_obra"]), 2 * 400000 + 250000)
        self.assertEqual(len(r["mano_obra_lineas"]), 2)

    def test_maestros_invalidos(self):
        self.assertEqual(self.calcular(maestros=[{"cantidad": 0, "cobro": 1000}]).status_code, 422)
        self.assertEqual(self.calcular(maestros=[{"cantidad": 1, "cobro": -5}]).status_code, 422)


class TarifasCalculoTests(TestCase):
    """Cotización por tarifas: traslado por combustible y mano de obra por m² x trabajadores."""

    OSB = [{"id": 1, "nombre": "OSB Smartside Lap", "unidad": "M2", "cantidad": 40, "precio_neto": 9881,
            "etapa": "ETAPA_1", "mano_obra_m2": 2000}]

    def test_traslado_ejemplo_de_la_empresa(self):
        # 50 km (ida y vuelta) = 5 litros por día; 25 días = 125 litros a $1.650
        t = calculo.traslado_combustible(50, 25, D(1650), D(10))
        self.assertEqual((t["litros"], t["costo"]), (D("125.00"), 206250))

    def test_casa_sin_radier(self):
        r = calculo.calcular(50, 50, modo_tarifas=True, n_trabajadores=2, dias_obra=25, m2_vigas_vista=10, adicionales=self.OSB)
        mo = {l["concepto"]: l["subtotal"] for l in r["mano_obra_detalle"]}
        self.assertEqual(mo, {"Casa": 2500000, "Vigas a la vista": 160000, "Instalación de OSB Smartside Lap": 160000})
        self.assertEqual((r["costo_mano_obra"], r["costo_flete"], r["dias_total"]), (2820000, 206250, 25))
        self.assertEqual(r["total"], 40 * 9881 + 2820000 + 206250 + 50 * 30000)
        self.assertEqual(r["neto"] + r["iva"], r["total"])
        self.assertEqual(sum(h["monto"] for h in r["hitos"]), r["total"])

    def test_radier_suma_cuatro_dias_y_su_mano_de_obra(self):
        r = calculo.calcular(50, 50, modo_tarifas=True, n_trabajadores=2, dias_obra=25, lleva_radier=True, tarifa_radier_m2=38000)
        self.assertEqual((r["dias_total"], r["costo_flete"]), (29, 239250))
        self.assertEqual(r["costo_mano_obra"], 50 * 25000 * 2 + 50 * 38000 * 2)

    def test_solo_radier_paga_solo_la_tarifa_del_radier(self):
        r = calculo.calcular(20, 30, modo_tarifas=True, n_trabajadores=2, tipo_proyecto="SOLO_RADIER", m2_vigas_vista=9)
        self.assertEqual([l["concepto"] for l in r["mano_obra_detalle"]], ["Radier / base"])
        self.assertEqual((r["costo_mano_obra"], r["dias_total"], r["costo_flete"]), (1400000, 4, 19800))

    def test_precio_del_litro_es_editable_y_los_modos_antiguos_no_cambian(self):
        self.assertEqual(calculo.calcular(50, 50, modo_tarifas=True, n_trabajadores=1, dias_obra=10, precio_litro=1800)["costo_flete"], 90000)
        self.assertEqual(calculo.calcular(10, 20, 0, 0)["costo_flete"], 50000)
        self.assertEqual(calculo.calcular(10, 20, modo_lista=True)["costo_flete"], 50000)


class TrasladoCamionTests(TestCase):
    def test_el_traslado_flete_cuesta_la_tarifa_diaria_sin_combustible_y_es_opcional(self):
        cache.clear()
        u = Usuario.objects.create(rut="12345678-9", nombre_completo="A", email="a@d.cl", google_id="g1", activo=True)
        h = {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(u)}"}
        base = {"superficie_m2": 40, "distancia_km": 30, "modo_tarifas": True, "n_trabajadores": 2}
        tr = [{"tipo": "MAESTROS", "combustible": "93", "dias": 1, "precio_litro": 1000},
              {"tipo": "MATERIALES", "combustible": "93", "dias": 1, "precio_litro": 1000}]
        sin = self.client.post("/api/cotizaciones/calcular", {**base, "traslados": tr}, content_type="application/json", **h).json()
        uno = self.client.post("/api/cotizaciones/calcular", {**base, "traslados": tr + [{"tipo": "CAMION", "dias": 1}]},
                               content_type="application/json", **h)
        con = self.client.post("/api/cotizaciones/calcular", {**base, "traslados": tr + [{"tipo": "CAMION", "dias": 2}]},
                               content_type="application/json", **h)
        self.assertEqual(uno.status_code, 200)
        self.assertEqual(float(uno.json()["costo_flete"]) - float(sin["costo_flete"]), 120000)
        self.assertEqual(con.status_code, 200)
        self.assertEqual(float(con.json()["costo_flete"]) - float(sin["costo_flete"]), 2 * 120000)  # 2 días x tarifa «flete_camion_dia»


class CamionCementoTests(TestCase):
    def _calcular(self, km, traslados_extra, h):
        base = {"superficie_m2": 40, "distancia_km": km, "modo_tarifas": True, "n_trabajadores": 2}
        tr = [{"tipo": "MAESTROS", "combustible": "93", "dias": 1, "precio_litro": 1000},
              {"tipo": "MATERIALES", "combustible": "93", "dias": 1, "precio_litro": 1000}]
        return self.client.post("/api/cotizaciones/calcular", {**base, "traslados": tr + traslados_extra},
                                content_type="application/json", **h)

    def test_el_valor_del_camion_de_cemento_depende_de_la_distancia_y_se_puede_editar(self):
        cache.clear()
        u = Usuario.objects.create(rut="12345678-9", nombre_completo="A", email="a@d.cl", google_id="g1", activo=True)
        h = {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(u)}"}
        for km, esperado in ((60, 120000), (61, 135000)):
            sin = self._calcular(km, [], h).json()
            con = self._calcular(km, [{"tipo": "CEMENTO", "dias": 1}], h)
            self.assertEqual(con.status_code, 200)
            self.assertEqual(float(con.json()["costo_flete"]) - float(sin["costo_flete"]), esperado)
        # valor escrito a mano en la cotización
        sin = self._calcular(30, [], h).json()
        manual = self._calcular(30, [{"tipo": "CEMENTO", "dias": 2, "precio_litro": 150000}], h).json()
        self.assertEqual(float(manual["costo_flete"]) - float(sin["costo_flete"]), 300000)

    def test_las_tarifas_del_camion_de_cemento_son_editables(self):
        claves = {t[0] for t in calculo.TARIFAS_META}
        self.assertIn("cemento_camion_hasta_60km", claves)
        self.assertIn("cemento_camion_mas_60km", claves)
        self.assertEqual(calculo.DEFAULTS["cemento_camion_hasta_60km"], 120000)
        self.assertEqual(calculo.DEFAULTS["cemento_camion_mas_60km"], 135000)


class TarifasEditablesTests(TestCase):
    def setUp(self):
        u = Usuario.objects.create(rut="11.111.111-1", nombre_completo="Admin", email="admin@x.cl")
        self.h = {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(u)}"}

    def test_cambiar_tarifa_modifica_el_calculo_y_se_restablece(self):
        base = calculo.calcular(50, 10, modo_lista=True)["total"]
        r = self.client.put("/api/tarifas/ganancia_m2", {"valor": 40000}, content_type="application/json", **self.h)
        self.assertEqual((r.status_code, r.json()["modificada"]), (200, True))
        self.assertEqual(calculo.calcular(50, 10, modo_lista=True)["total"] - base, 500000)  # 10.000 más por m² × 50 m²
        self.assertEqual(self.client.delete("/api/tarifas/ganancia_m2", **self.h).json()["modificada"], False)
        self.assertEqual(calculo.calcular(50, 10, modo_lista=True)["total"], base)

    def test_tarifa_divisor_y_precio_de_combustible_fuera_de_rango_dan_400(self):
        put = lambda url, v: self.client.put(url, {"valor": v}, content_type="application/json", **self.h).status_code
        self.assertEqual((put("/api/tarifas/km_por_litro", 0), put("/api/tarifas/km_por_litro", 12)), (400, 200))
        self.assertEqual((put("/api/combustibles/93", 1), put("/api/combustibles/93", 9_999_999)), (400, 400))

    def test_lista_todas_y_rechaza_negativos(self):
        self.assertEqual(len(self.client.get("/api/tarifas/", **self.h).json()), len(calculo.TARIFAS_META))
        self.assertEqual(self.client.put("/api/tarifas/ganancia_m2", {"valor": -1}, content_type="application/json", **self.h).status_code, 422)
        self.assertEqual(self.client.put("/api/tarifas/inventada", {"valor": 1}, content_type="application/json", **self.h).status_code, 404)

    def test_iva_editable_desglosa_sin_cambiar_el_total_ni_las_cotizaciones_emitidas(self):
        crear = lambda: Cotizacion.objects.get(id=self.client.post("/api/cotizaciones/", {
            "cliente_nombre": "Cliente IVA", "direccion_terreno": "Calle 1", "superficie_m2": 40},
            content_type="application/json", **self.h).json()["id"])
        antigua = crear()
        put = lambda v: self.client.put("/api/tarifas/iva_pct", {"valor": v}, content_type="application/json", **self.h).status_code
        self.assertEqual((put(101), put(10)), (400, 200))
        nueva = crear()
        # IVA incluido: el total es el mismo, solo cambia cuánto es neto y cuánto IVA.
        self.assertEqual((antigua.iva_pct, nueva.iva_pct, nueva.costo_total), (19, 10, antigua.costo_total))
        self.assertEqual(calculo.precio_venta(D(1100), 10)["neto"], D(1000))
        publica = self.client.get(f"/api/cotizaciones/public/{antigua.token_publico}").json()
        self.assertEqual(publica["iva_pct"], 19)
        self.assertGreater(calculo.ganancia_neta(nueva), calculo.ganancia_neta(antigua))  # se divide por 1,10 en vez de 1,19


class TarifasPorCotizacionTests(TestCase):
    """Una cotización puede cambiar una tarifa solo para sí misma; las demás siguen las vigentes."""

    def setUp(self):
        cache.clear()
        u = Usuario.objects.create(rut="12345678-9", nombre_completo="A", email="a@d.cl", google_id="g1", activo=True)
        self.h = {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(u)}"}

    def cuerpo(self, **extra):
        return {"superficie_m2": 40, "distancia_km": 10, "modo_tarifas": True, "n_trabajadores": 2, "m2_vigas_vista": 10,
                "traslados": [{"tipo": "MAESTROS", "combustible": "93", "dias": 1, "precio_litro": 1000},
                              {"tipo": "MATERIALES", "combustible": "93", "dias": 1, "precio_litro": 1000}], **extra}

    def calcular(self, **extra):
        return self.client.post("/api/cotizaciones/calcular", self.cuerpo(**extra), content_type="application/json", **self.h)

    def guardar(self, **extra):
        c = self.cuerpo(**extra)
        c.update(cliente_nombre="Ana", direccion_terreno="Calle 1234", distancia_flete_km=c.pop("distancia_km"))
        r = self.client.post("/api/cotizaciones/", c, content_type="application/json", **self.h)
        self.assertEqual(r.status_code, 200, r.content)
        return r.json()

    def test_el_cobro_de_vigas_cambia_solo_en_la_cotizacion_que_lo_pide(self):
        normal = float(self.calcular().json()["costo_mano_obra"])
        propia = float(self.calcular(tarifas_personalizadas={"mo_viga_vista_m2": 12000}).json()["costo_mano_obra"])
        self.assertEqual(propia - normal, 10 * (12000 - 8000) * 2)       # 10 m² x diferencia por trabajador x 2 trabajadores
        self.assertEqual(float(self.calcular().json()["costo_mano_obra"]), normal)   # otra cotización sigue con la tarifa vigente

    def test_la_cotizacion_guarda_sus_tarifas_y_el_desglose_las_usa(self):
        cot = self.guardar(tarifas_personalizadas={"mo_viga_vista_m2": 12000, "dias_fabricacion_radier": 6}, lleva_radier=True, tarifa_radier_m2=35000)
        self.assertEqual(cot["tarifas_personalizadas"], {"mo_viga_vista_m2": 12000, "dias_fabricacion_radier": 6})
        d = self.client.get(f"/api/cotizaciones/{cot['id']}/desglose/", **self.h).json()
        vigas = next(l for l in d["mano_obra"] if l["concepto"] == "Vigas a la vista")
        self.assertEqual(vigas["tarifa"], 12000)
        self.assertEqual(next(l for l in d["traslado"]["lineas"] if l["tipo"] == "MAESTROS")["dias_extra"], 6)
        # si la tarifa vigente cambia después, la cotización con tarifa propia no se mueve y la demás sí sigue a la vigente
        self.client.put("/api/tarifas/mo_viga_vista_m2", {"valor": 9000}, content_type="application/json", **self.h)
        d2 = self.client.get(f"/api/cotizaciones/{cot['id']}/desglose/", **self.h).json()
        self.assertEqual(next(l for l in d2["mano_obra"] if l["concepto"] == "Vigas a la vista")["tarifa"], 12000)
        otra = self.guardar()
        d3 = self.client.get(f"/api/cotizaciones/{otra['id']}/desglose/", **self.h).json()
        self.assertEqual(next(l for l in d3["mano_obra"] if l["concepto"] == "Vigas a la vista")["tarifa"], 9000)

    def test_se_pueden_cambiar_o_quitar_las_tarifas_al_editar_la_cotizacion(self):
        cot = self.guardar()
        previa = self.client.patch(f"/api/cotizaciones/{cot['id']}/", {"tarifas_personalizadas": {"mo_viga_vista_m2": 12000}},
                                   content_type="application/json", **self.h).json()
        self.assertEqual(float(previa["diferencia"]), 10 * 4000 * 2)            # vista previa: todavía no se guarda
        self.assertEqual(self.client.get(f"/api/cotizaciones/{cot['id']}/", **self.h).json()["tarifas_personalizadas"], {})
        ok = self.client.patch(f"/api/cotizaciones/{cot['id']}/", {"tarifas_personalizadas": {"mo_viga_vista_m2": 12000}, "aplicar": True, "motivo": "Vigas más caras"},
                               content_type="application/json", **self.h)
        self.assertEqual(ok.status_code, 200, ok.content)
        self.assertEqual(self.client.get(f"/api/cotizaciones/{cot['id']}/", **self.h).json()["tarifas_personalizadas"], {"mo_viga_vista_m2": 12000})
        vuelta = self.client.patch(f"/api/cotizaciones/{cot['id']}/", {"tarifas_personalizadas": {}, "aplicar": True, "motivo": "Vuelve a la tarifa vigente"},
                                   content_type="application/json", **self.h)
        self.assertEqual(float(vuelta.json()["diferencia"]), -(10 * 4000 * 2))

    def test_rechaza_tarifas_desconocidas_o_fuera_de_rango(self):
        for malo in ({"ganancia_m2": 1}, {"km_por_litro": 0}, {"mo_viga_vista_m2": -1}, {"dias_fabricacion_radier": 2.5}, {"mano_obra_m2": 999_999_999}):
            self.assertEqual(self.calcular(tarifas_personalizadas=malo).status_code, 422, malo)


class InstalacionPorCotizacionTests(TestCase):
    """La mano de obra por m² instalado se decide en cada cotización y queda guardada con la tarifa que se usó."""

    def setUp(self):
        cache.clear()
        u = Usuario.objects.create(rut="12345678-9", nombre_completo="A", email="a@d.cl", google_id="g1", activo=True)
        self.h = {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(u)}"}
        prov = Proveedor.objects.create(rut_empresa="PROV-I", razon_social="Prov I")
        self.osb = CatalogoTipo.objects.create(categoria="REVESTIMIENTO", nombre="OSB Lap", unidad_medida="M2", precio_base_unitario=5000,
                                               proveedor=prov, mano_obra_m2=2000)

    def calc(self, **mat):
        cuerpo = {"superficie_m2": 40, "distancia_km": 10, "modo_tarifas": True, "n_trabajadores": 2,
                  "materiales": [{"catalogo_id": self.osb.id, "cantidad": 10, **mat}]}
        return self.client.post("/api/cotizaciones/calcular", cuerpo, content_type="application/json", **self.h).json()

    def test_sin_dato_usa_la_tarifa_del_catalogo_con_dato_la_cambia_o_la_quita(self):
        base = float(self.calc(mano_obra_m2=0)["costo_mano_obra"])
        con_catalogo = float(self.calc()["costo_mano_obra"])
        otra_tarifa = float(self.calc(mano_obra_m2=3000)["costo_mano_obra"])
        self.assertEqual(con_catalogo - base, 10 * 2000 * 2)    # 10 m² x $2.000 x 2 trabajadores
        self.assertEqual(otra_tarifa - base, 10 * 3000 * 2)

    def test_la_cotizacion_guarda_la_tarifa_usada_y_no_cambia_si_el_catalogo_cambia_despues(self):
        cuerpo = {"cliente_nombre": "Ana", "direccion_terreno": "Calle 1234", "superficie_m2": 40, "distancia_flete_km": 10, "modo_tarifas": True,
                  "n_trabajadores": 2, "materiales": [{"catalogo_id": self.osb.id, "cantidad": 10, "mano_obra_m2": 0}]}
        cot = self.client.post("/api/cotizaciones/", cuerpo, content_type="application/json", **self.h)
        self.assertEqual(cot.status_code, 200, cot.content)
        d = DetalleCotizacionInsumo.objects.get(cotizacion_id=cot.json()["id"], es_adicional=True)
        self.assertEqual(d.mano_obra_m2, 0)                       # esta vez no se instaló
        CatalogoTipo.objects.filter(id=self.osb.id).update(mano_obra_m2=9999)   # la tarifa del catálogo sube
        desglose = self.client.get(f"/api/cotizaciones/{cot.json()['id']}/desglose/", **self.h).json()
        self.assertFalse(any(l["concepto"].startswith("Instalación") for l in desglose["mano_obra"]))
