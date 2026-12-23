"""Crear, editar y consultar cotizaciones por la API."""
from django.test import Client, TestCase

from ..api import create_jwt_token
from ..dominio import calculo
from ..models import (CatalogoTipo, Cotizacion, DetalleCotizacionInsumo, HitoPago, PortafolioProyecto, PrecioCombustible,
                      Proveedor, RegistroAuditoria, TipoArriendo, Usuario)


class CrearCotizacionTests(TestCase):
    def test_backend_recalcula_y_hitos_suman_total(self):
        u = Usuario.objects.create(rut="1-9", nombre_completo="A", email="a@d.cl")
        base = CatalogoTipo.objects.create(categoria="BASE_TERRENO", nombre="R", unidad_medida="M2", precio_base_unitario=25000)
        rev = CatalogoTipo.objects.create(categoria="REVESTIMIENTO", nombre="S", unidad_medida="M2", precio_base_unitario=28000)
        res = Client().post("/api/cotizaciones/", {
            "cliente_nombre": "Cliente X", "direccion_terreno": "Calle Uno 1", "superficie_m2": 54, "distancia_flete_km": 25,
            "base_terreno_id": base.id, "revestimiento_id": rev.id, "costo_total": 1,
        }, content_type="application/json", HTTP_AUTHORIZATION=f"Bearer {create_jwt_token(u)}")
        self.assertEqual(res.status_code, 200, res.content)
        c = Cotizacion.objects.get()
        self.assertGreater(c.costo_total, 1)
        self.assertEqual(sum(h.monto_pago for h in c.hitos_pago.all()), c.costo_total)


class BomTests(TestCase):
    def test_insumos_por_etapa_con_descuento_y_detalle_guardado(self):
        u = Usuario.objects.create(rut="2-7", nombre_completo="B", email="b@d.cl")
        prov = Proveedor.objects.create(rut_empresa="9-9", razon_social="Sodimac")
        CatalogoTipo.objects.create(categoria="INSUMO", nombre="Pino 2x3", unidad_medida="UN", precio_base_unitario=1000,
                                    proveedor=prov, etapa_obra="ETAPA_1", rendimiento_m2=2, descuento_pct=10)
        CatalogoTipo.objects.create(categoria="INSUMO", nombre="Yeso", unidad_medida="UN", precio_base_unitario=500,
                                    etapa_obra="ETAPA_2", rendimiento_m2=1)
        r = Client().post("/api/cotizaciones/calcular", {"superficie_m2": 10}, content_type="application/json",
                          HTTP_AUTHORIZATION=f"Bearer {create_jwt_token(u)}").json()
        pino = next(i for i in r["insumos"] if i["nombre"] == "Pino 2x3")
        self.assertEqual(float(pino["cantidad"]), 20.0)
        self.assertEqual(float(pino["subtotal"]), 18000.0)  # 20 x 1000 x 0.9
        res = Client().post("/api/cotizaciones/", {"cliente_nombre": "Cliente X", "direccion_terreno": "Calle Uno 1", "superficie_m2": 10},
                            content_type="application/json", HTTP_AUTHORIZATION=f"Bearer {create_jwt_token(u)}")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(Cotizacion.objects.get().detalles_insumo.count(), 2)


class EdicionCotizacionTests(TestCase):
    def setUp(self):
        self.u = Usuario.objects.create(rut="6-6", nombre_completo="E", email="e@d.cl")
        self.h = {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(self.u)}"}
        self.c = Client()
        self.cot = self.c.post("/api/cotizaciones/", {"cliente_nombre": "Cliente X", "direccion_terreno": "Calle Uno 1", "superficie_m2": 10,
                               "distancia_flete_km": 10}, content_type="application/json", **self.h).json()
        self.url = f"/api/cotizaciones/{self.cot['id']}/"

    def patch(self, body):
        return self.c.patch(self.url, body, content_type="application/json", **self.h)

    def test_reajuste_manual_reparte_en_hitos_y_queda_en_historial(self):
        antes = Cotizacion.objects.get(id=self.cot["id"]).costo_total
        prev = self.patch({"ajuste_monto": 100000}).json()
        self.assertEqual(Cotizacion.objects.get(id=self.cot["id"]).costo_total, antes)  # solo vista previa
        self.assertEqual(float(prev["diferencia"]), 100000.0)
        self.assertEqual(self.patch({"ajuste_monto": 100000, "aplicar": True}).status_code, 400)  # sin motivo
        self.assertEqual(self.patch({"ajuste_monto": 100000, "aplicar": True, "motivo": "alza del zinc"}).status_code, 200)
        cot = Cotizacion.objects.get(id=self.cot["id"])
        self.assertEqual(cot.costo_total, antes + 100000)
        self.assertEqual(sum(h.monto_pago for h in cot.hitos_pago.all()), cot.costo_total)
        hist = self.c.get(self.url + "cambios/", **self.h).json()
        self.assertEqual((len(hist), hist[0]["motivo"]), (1, "alza del zinc"))

    def test_cambiar_superficie_recalcula_y_solo_datos_no_reprecia(self):
        antes = Cotizacion.objects.get(id=self.cot["id"]).costo_total
        self.patch({"cliente_nombre": "Otro", "aplicar": True})  # solo datos: no cambia el monto
        self.assertEqual(Cotizacion.objects.get(id=self.cot["id"]).costo_total, antes)
        self.patch({"superficie_m2": 20, "aplicar": True, "motivo": "ampliación"})
        self.assertGreater(Cotizacion.objects.get(id=self.cot["id"]).costo_total, antes)

    def test_hitos_pagados_no_se_tocan(self):
        h = HitoPago.objects.filter(cotizacion_id=self.cot["id"])
        h.update(estado="PAGADO")
        r = self.patch({"ajuste_monto": 5000, "aplicar": True, "motivo": "x"})
        self.assertEqual(r.status_code, 409)

    def test_detalle_interno_accesible(self):
        r = self.c.get(self.url, **self.h)
        self.assertEqual((r.status_code, r.json()["codigo_cotizacion"]), (200, self.cot["codigo_cotizacion"]))

    def test_vista_publica_no_expone_datos_internos(self):
        self.assertEqual(self.c.get(f"/api/cotizaciones/public/{self.cot['codigo_cotizacion']}").status_code, 422)  # el folio ya no abre la ficha
        pub = self.c.get(f"/api/cotizaciones/public/{self.cot['token_publico']}").json()
        for k in ("usuario", "obras_ejecucion", "ganancia_m2", "ajuste_monto", "detalles_insumo", "base_terreno",
                  "revestimiento", "costo_materiales", "costo_mano_obra", "costo_flete", "distancia_flete_km"):
            self.assertNotIn(k, pub)
        self.assertEqual(pub["avance"], 0)


class MaterialesAdicionalesTests(TestCase):
    def setUp(self):
        u = Usuario.objects.create(rut="8-1", nombre_completo="M", email="m@d.cl")
        self.c, self.h = Client(), {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(u)}"}
        prov = Proveedor.objects.create(rut_empresa="PROV-M", razon_social="Prov M")
        self.osb = CatalogoTipo.objects.create(categoria="INSUMO", nombre="Plancha OSB", unidad_medida="UN",
                                               precio_base_unitario=10000, proveedor=prov, descuento_pct=10)  # neto 9.000

    def calc(self, **extra):
        return self.c.post("/api/cotizaciones/calcular", {"superficie_m2": 40, "distancia_km": 10, "modo_lista": True, **extra},
                           content_type="application/json", **self.h)

    def test_lista_suma_al_valor_con_costo_neto(self):
        base = self.calc().json()
        con = self.calc(materiales=[{"catalogo_id": self.osb.id, "cantidad": 25}]).json()
        self.assertEqual(int(float(con["costo_adicionales"])), 225000)         # 25 x 9.000 (con descuento)
        self.assertEqual(int(float(con["adicionales"][0]["subtotal"])), 225000)
        self.assertEqual(float(con["costos_directos"]) - float(base["costos_directos"]), 225000)
        self.assertGreater(float(con["total"]), float(base["total"]))

    def test_material_inexistente_o_cantidad_invalida(self):
        self.assertEqual(self.calc(materiales=[{"catalogo_id": 99999, "cantidad": 1}]).status_code, 400)
        self.assertEqual(self.calc(materiales=[{"catalogo_id": self.osb.id, "cantidad": 0}]).status_code, 422)

    def test_se_guarda_y_sobrevive_al_reajuste(self):
        cot = self.c.post("/api/cotizaciones/", {"cliente_nombre": "Cliente Lista", "direccion_terreno": "Calle Uno 1",
                          "superficie_m2": 40, "modo_lista": True, "materiales": [{"catalogo_id": self.osb.id, "cantidad": 3}]},
                          content_type="application/json", **self.h).json()
        d = DetalleCotizacionInsumo.objects.get(cotizacion_id=cot["id"], es_adicional=True)
        self.assertEqual((d.catalogo_tipo_id, int(d.subtotal_costo)), (self.osb.id, 27000))
        # Reajuste sin cambiar nada de precio: la lista agregada se conserva y el valor no cambia.
        r = self.c.patch(f"/api/cotizaciones/{cot['id']}/", {"superficie_m2": 40, "aplicar": False},
                         content_type="application/json", **self.h).json()
        self.assertEqual(float(r["diferencia"]), 0)


class CotizacionTarifasApiTests(TestCase):
    def setUp(self):
        u = Usuario.objects.create(rut="4-4", nombre_completo="Tarifas", email="tarifas@d.cl")
        self.c, self.h = Client(), {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(u)}"}
        prov = Proveedor.objects.create(rut_empresa="PROV-T", razon_social="Prov T")
        self.osb = CatalogoTipo.objects.create(categoria="REVESTIMIENTO", nombre="LP Smartside Lap Siding", unidad_medida="M2",
                                               precio_base_unitario=10000, proveedor=prov, mano_obra_m2=2000)
        self.cot = self.c.post("/api/cotizaciones/", {
            "cliente_nombre": "Cliente Tarifas", "direccion_terreno": "Calle Tres 3", "superficie_m2": 50,
            "distancia_flete_km": 50, "modo_lista": True, "modo_tarifas": True, "n_trabajadores": 2, "dias_obra": 25,
            "m2_vigas_vista": 10, "materiales": [{"catalogo_id": self.osb.id, "cantidad": 40}],
        }, content_type="application/json", **self.h).json()
        self.url = f"/api/cotizaciones/{self.cot['id']}/"

    def patch(self, body):
        return self.c.patch(self.url, body, content_type="application/json", **self.h).json()

    def test_se_guarda_con_traslado_por_combustible_y_mano_de_obra_por_tarifa(self):
        self.assertEqual((self.cot["costo_mano_obra"], self.cot["costo_flete"]), (2820000, 206250))
        self.assertEqual(self.cot["costo_total"], 400000 + 2820000 + 206250 + 50 * 30000)
        self.assertEqual((self.cot["modo_tarifas"], self.cot["n_trabajadores"], self.cot["dias_obra"], self.cot["precio_litro"]),
                         (True, 2, 25, 1650))

    def test_calcular_devuelve_el_detalle_para_la_pantalla(self):
        r = self.c.post("/api/cotizaciones/calcular", {
            "superficie_m2": 50, "distancia_km": 50, "modo_tarifas": True, "n_trabajadores": 2, "dias_obra": 25,
            "lleva_radier": True, "tarifa_radier_m2": 38000,
        }, content_type="application/json", **self.h).json()
        self.assertEqual((r["dias_total"], float(r["traslado"]["litros"])), (29, 145.0))
        self.assertIn("Radier / base", [l["concepto"] for l in r["mano_obra_detalle"]])

    def test_reajustar_dias_y_radier_recalcula(self):
        self.assertEqual(float(self.patch({"dias_obra": 30})["diferencia"]), 41250)          # 5 L x 5 días más x $1.650
        r = self.patch({"lleva_radier": True, "tarifa_radier_m2": 38000})
        self.assertEqual(float(r["diferencia"]), 33000 + 3800000)                             # +4 días de traslado + mano de obra del radier
        self.assertEqual(float(self.patch({"aplicar": False})["diferencia"]), 0)              # sin cambios, el valor se conserva

    def test_cotizacion_antigua_sigue_con_sus_tarifas(self):
        antigua = self.c.post("/api/cotizaciones/", {"cliente_nombre": "Cliente Antiguo", "direccion_terreno": "Calle Cuatro 4",
                              "superficie_m2": 10, "distancia_flete_km": 20, "modo_lista": True},
                              content_type="application/json", **self.h).json()
        self.assertEqual((antigua["modo_tarifas"], antigua["costo_flete"]), (False, 50000))  # tramo por m², no combustible


class ArriendosTests(TestCase):
    def setUp(self):
        u = Usuario.objects.create(rut="8-8", nombre_completo="Arriendos", email="arriendos@d.cl")
        self.c, self.h = Client(), {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(u)}"}
        self.compactadora = TipoArriendo.objects.get(nombre="Compactadora de cemento")   # sembrado por la migración
        self.base = {"superficie_m2": 40, "modo_tarifas": True, "n_trabajadores": 2}

    def post(self, url, body):
        return self.c.post(url, body, content_type="application/json", **self.h)

    def test_arriendos_de_partida(self):
        self.assertEqual({t.nombre: t.precio_dia for t in TipoArriendo.objects.all()},
                         {"Compactadora de cemento": 20000, "Andamios": 25000})

    def test_suma_cantidad_por_dias_por_valor_y_admite_valor_propio(self):
        sin = self.post("/api/cotizaciones/calcular", self.base).json()
        r = self.post("/api/cotizaciones/calcular", {**self.base, "arriendos": [{"tipo_id": self.compactadora.id, "dias": 3}]}).json()
        self.assertEqual((float(r["costo_arriendos"]), float(r["total"]) - float(sin["total"])), (60000, 60000))
        propio = self.post("/api/cotizaciones/calcular", {**self.base, "arriendos": [
            {"tipo_id": self.compactadora.id, "cantidad": 2, "dias": 3, "precio_dia": 15000}]}).json()
        self.assertEqual(float(propio["costo_arriendos"]), 90000)

    def test_se_guarda_con_su_valor_y_entra_en_los_costos(self):
        cot = self.post("/api/cotizaciones/", {**self.base, "cliente_nombre": "Cliente A", "direccion_terreno": "Calle 1",
                        "arriendos": [{"tipo_id": self.compactadora.id, "dias": 2, "precio_dia": 18000}]}).json()
        self.assertEqual(cot["costo_arriendos"], 36000)
        TipoArriendo.objects.filter(id=self.compactadora.id).update(precio_dia=99999)   # cambiar el valor no toca lo guardado
        d = self.c.get(f"/api/cotizaciones/{cot['id']}/desglose/", **self.h).json()
        self.assertEqual(d["arriendos"], [{"nombre": "Compactadora de cemento", "cantidad": 1, "dias": 2, "precio_dia": 18000, "subtotal": 36000}])
        self.assertEqual(calculo.ganancia_neta(Cotizacion.objects.get(id=cot["id"])), round(40 * 30000 / 1.19))   # el arriendo es costo, no ganancia
        ficha = self.c.get(f"/api/cotizaciones/{cot['id']}/", **self.h).json()
        self.assertEqual(ficha["arriendos"][0]["precio_dia"], 18000)

    def test_editar_arriendos_reajusta_el_valor(self):
        cot = self.post("/api/cotizaciones/", {**self.base, "cliente_nombre": "Cliente B", "direccion_terreno": "Calle 2"}).json()
        url = f"/api/cotizaciones/{cot['id']}/"
        body = {"arriendos": [{"tipo_id": self.compactadora.id, "dias": 5}], "aplicar": True, "motivo": "Se necesita compactadora"}
        r = self.c.patch(url, body, content_type="application/json", **self.h).json()
        self.assertEqual(float(r["diferencia"]), 100000)
        self.assertEqual(Cotizacion.objects.get(id=cot["id"]).arriendos.get().dias, 5)
        r = self.c.patch(url, {"dias_obra": 1}, content_type="application/json", **self.h).json()   # otro cambio conserva el arriendo
        self.assertNotIn("Arriendos", " ".join(c["concepto"] for c in r["causas"]))

    def test_nuevo_tipo_desde_el_cotizador_y_validaciones(self):
        r = self.post("/api/arriendos/", {"nombre": "  Carretilla   de cemento ", "precio_dia": 5000})
        self.assertEqual((r.status_code, r.json()["nombre"]), (200, "Carretilla de cemento"))
        self.assertEqual(self.post("/api/arriendos/", {"nombre": "andamios", "precio_dia": 1}).status_code, 400)
        repetido = [{"tipo_id": self.compactadora.id}, {"tipo_id": self.compactadora.id}]
        self.assertEqual(self.post("/api/cotizaciones/calcular", {**self.base, "arriendos": repetido}).status_code, 422)
        self.assertEqual(self.post("/api/cotizaciones/calcular", {**self.base, "arriendos": [{"tipo_id": 999999}]}).status_code, 400)
        put = self.c.put(f"/api/arriendos/{self.compactadora.id}", {"nombre": "Compactadora de cemento", "precio_dia": 22000, "activo": False},
                         content_type="application/json", **self.h)
        self.assertEqual((put.status_code, put.json()["activo"]), (200, False))

    def test_eliminar_solo_si_ninguna_cotizacion_lo_usa(self):
        libre = TipoArriendo.objects.create(nombre="Carretilla de cemento", precio_dia=5000)
        Usuario.objects.filter(rut="8-8").update(rol="OPERADOR")
        self.assertEqual(self.c.delete(f"/api/arriendos/{libre.id}", **self.h).status_code, 403)   # el Operador, por defecto, solo desactiva
        Usuario.objects.filter(rut="8-8").update(rol="ADMIN")
        self.assertEqual(self.c.delete(f"/api/arriendos/{libre.id}", **self.h).status_code, 200)
        self.assertFalse(TipoArriendo.objects.filter(id=libre.id).exists())
        self.post("/api/cotizaciones/", {**self.base, "cliente_nombre": "Cliente C", "direccion_terreno": "Calle 3",
                  "arriendos": [{"tipo_id": self.compactadora.id}]})
        r = self.c.delete(f"/api/arriendos/{self.compactadora.id}", **self.h)
        self.assertEqual(r.status_code, 400)
        self.assertIn("desactívelo", r.json()["message"])
        self.assertEqual(self.c.delete("/api/arriendos/999999", **self.h).status_code, 404)

    def test_altas_cambios_y_bajas_de_arriendos_quedan_en_la_auditoria(self):
        nuevo = self.post("/api/arriendos/", {"nombre": "Carretilla de cemento", "precio_dia": 5000}).json()
        put = lambda body: self.c.put(f"/api/arriendos/{nuevo['id']}", body, content_type="application/json", **self.h)
        put({"nombre": "Carretilla", "precio_dia": 6000, "activo": False})
        put({"nombre": "Carretilla", "precio_dia": 6000, "activo": False})   # sin cambios: no anota nada
        self.c.delete(f"/api/arriendos/{nuevo['id']}", **self.h)
        filas = list(RegistroAuditoria.objects.filter(entidad="TipoArriendo", entidad_id=nuevo["id"]).order_by("id").values_list("accion", "detalle"))
        self.assertEqual(filas, [("CREAR", "Carretilla de cemento: $5.000 por día"),
                                 ("MODIFICAR", "Carretilla: nombre «Carretilla de cemento» → «Carretilla», valor por día $5.000 → $6.000, desactivado"),
                                 ("ELIMINAR", "Carretilla: $6.000 por día")])


class TrasladosConCombustibleTests(TestCase):
    def setUp(self):
        u = Usuario.objects.create(rut="7-7", nombre_completo="T", email="t@d.cl")
        self.h = {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(u)}"}
        for tipo, precio in (("93", 1000), ("95", 1100), ("97", 1200), ("DIESEL", 900)):
            PrecioCombustible.objects.create(tipo=tipo, precio=precio)   # vigentes: no se consulta a la CNE
        self.base = {"cliente_nombre": "Cliente Uno", "direccion_terreno": "Calle Uno 1", "superficie_m2": 40, "distancia_flete_km": 30,
                     "modo_tarifas": True, "n_trabajadores": 3}

    def calcular(self, traslados):
        return self.client.post("/api/cotizaciones/calcular", {"superficie_m2": 40, "distancia_km": 30, "modo_tarifas": True, "n_trabajadores": 3,
                                "traslados": traslados}, content_type="application/json", **self.h).json()

    def test_cada_traslado_usa_su_combustible_y_sus_dias(self):
        r = self.calcular([{"tipo": "MAESTROS", "combustible": "93", "dias": 30}, {"tipo": "MATERIALES", "combustible": "DIESEL", "dias": 15},
                           {"tipo": "FLETE", "combustible": "97", "dias": 2}])
        costos = {l["tipo"]: float(l["costo"]) for l in r["traslado"]["lineas"]}
        # 30 km / 10 = 3 L por día: 3 x 1.000 x 30 = 90.000; 3 x 900 x 15 = 40.500; 3 x 1.200 x 2 = 7.200
        self.assertEqual(costos, {"MAESTROS": 90000, "MATERIALES": 40500, "FLETE": 7200})
        self.assertEqual(float(r["costo_flete"]), 137700)
        self.assertEqual(float(r["traslado"]["lineas"][0]["costo_por_dia"]), 3000)

    def test_se_guarda_con_el_precio_del_litro_de_ese_dia_y_el_desglose_lo_muestra(self):
        tr = [{"tipo": "MAESTROS", "combustible": "93", "dias": 10}, {"tipo": "MATERIALES", "combustible": "95", "dias": 5},
              {"tipo": "FLETE", "combustible": "DIESEL", "dias": 1}]
        cot = self.client.post("/api/cotizaciones/", {**self.base, "traslados": tr}, content_type="application/json", **self.h).json()
        PrecioCombustible.objects.filter(tipo="93").update(precio=2000)        # el combustible sube después
        d = self.client.get(f"/api/cotizaciones/{cot['id']}/desglose/", **self.h).json()
        self.assertEqual([(l["tipo"], l["precio_litro"], l["costo"]) for l in d["traslado"]["lineas"]],
                         [("MAESTROS", 1000, 30000), ("MATERIALES", 1100, 16500), ("FLETE", 900, 2700)])
        self.assertEqual(d["costo_flete"], 49200)

    def test_rechaza_tipo_combustible_y_repetidos(self):
        mal = lambda tr: self.client.post("/api/cotizaciones/calcular", {"superficie_m2": 40, "traslados": tr}, content_type="application/json", **self.h).status_code
        self.assertEqual(mal([{"tipo": "AVION", "combustible": "93", "dias": 1}]), 422)
        self.assertEqual(mal([{"tipo": "FLETE", "combustible": "91", "dias": 1}]), 422)
        self.assertEqual(mal([{"tipo": "FLETE", "combustible": "93", "dias": 1}, {"tipo": "FLETE", "combustible": "95", "dias": 1}]), 422)

    def test_sin_radier_en_el_terreno_los_maestros_suman_4_dias(self):
        tr = [{"tipo": "MAESTROS", "combustible": "93", "dias": 10}, {"tipo": "MATERIALES", "combustible": "93", "dias": 10},
              {"tipo": "FLETE", "combustible": "93", "dias": 1}]
        r = self.client.post("/api/cotizaciones/calcular", {"superficie_m2": 40, "distancia_km": 30, "modo_tarifas": True, "n_trabajadores": 3,
                             "lleva_radier": True, "tarifa_radier_m2": 35000, "traslados": tr}, content_type="application/json", **self.h).json()
        lin = {l["tipo"]: l for l in r["traslado"]["lineas"]}
        self.assertEqual((lin["MAESTROS"]["dias_total"], float(lin["MAESTROS"]["costo"])), (14, 3 * 1000 * 14))   # 10 + 4 días de fabricación
        self.assertEqual((lin["MATERIALES"]["dias_total"], lin["FLETE"]["dias_total"]), (10, 1))                   # solo los maestros


class GananciasWhatsappTests(TestCase):
    def test_ganancias_y_whatsapp(self):
        u = Usuario.objects.create(rut="3-5", nombre_completo="C", email="c@d.cl")
        h = {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(u)}"}
        c = Client()
        cot = c.post("/api/cotizaciones/", {"cliente_nombre": "Cliente X", "direccion_terreno": "Calle Uno 1", "superficie_m2": 50},
                     content_type="application/json", **h).json()
        avance = {"porcentaje": 55, "comentario": "Avance de obra"}
        bitacora = f"/api/cotizaciones/{cot['id']}/bitacora/"
        self.assertEqual(c.post(bitacora, avance, content_type="application/json", **h).status_code, 409)  # sin pagos no hay avance
        for hito in HitoPago.objects.filter(cotizacion_id=cot["id"]).order_by("id")[:2]:
            c.patch(f"/api/hitos-pago/{hito.id}/", {"pago_completo": True}, content_type="application/json", **h)
        c.post(bitacora, avance, content_type="application/json", **h)
        g = c.get(f"/api/cotizaciones/{cot['id']}/ganancias/", **h).json()
        self.assertEqual((g["avance_real"], g["avance_minimo"], g["avance_maximo"]), (55, 50, 99))
        self.assertNotIn("gasto_real", g)
        self.assertEqual(g["ganancia_estimada"], calculo.ganancia_neta(Cotizacion.objects.get(id=cot["id"])))  # un solo redondeo, no neto - neto
        PortafolioProyecto.objects.create(titulo="Casa Maipú", cotizacion_id=cot["id"])
        url = c.get("/api/portafolio/").json()[0]["whatsapp_url"]
        self.assertTrue(url.startswith("https://wa.me/") and "Casa%20Maip" in url and "50" in url)
