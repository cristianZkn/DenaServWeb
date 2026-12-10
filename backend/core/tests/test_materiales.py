"""Materiales del catálogo y lectura de precios desde las tiendas."""
import json
import time
from decimal import Decimal
from pathlib import Path
from unittest import mock

import requests
from django.core.cache import cache
from django.core.management import call_command
from django.test import Client, override_settings, TestCase

from ..api import create_jwt_token
from ..models import CatalogoTipo, Proveedor, Usuario
from ..servicios import precios, scraper
from ..servicios.catalogo_mapeo import mapear, MAPEO, MAPEO_PRESUPUESTO


class ExtraccionTests(TestCase):
    """Lectura del precio desde la ficha exacta de cada tienda (sin red)."""

    def test_json_ld_easy_con_oferta_simple(self):
        html = ('<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Product",'
                '"name":"Pino impregnado 2x3","sku":"19375","offers":{"@type":"Offer","price":4790,"priceCurrency":"CLP"}}]}</script>')
        r = scraper.parsear_json_ld(html)
        self.assertEqual((r["nombre"], r["sku"], r["precio"]), ("Pino impregnado 2x3", "19375", 4790))

    def test_json_ld_sodimac_con_lista_de_ofertas_y_bloque_roto(self):
        html = ('<script type="application/ld+json">{roto</script>'
                '<script type="application/ld+json">{"@type":"Product","description":"Plancha zinc","sku":"110269489",'
                '"offers":[{"@type":"Offer","price":"6790"},{"@type":"Offer","price":"6790"}]}</script>')
        r = scraper.parsear_json_ld(html)
        self.assertEqual((r["nombre"], r["precio"]), ("Plancha zinc", 6790))

    def test_ficha_sin_precio_es_error_claro(self):
        with self.assertRaises(scraper.ErrorExtraccion):
            scraper.parsear_json_ld('<script type="application/ld+json">{"@type":"Product","name":"X","offers":{"price":0}}</script>')
        with self.assertRaises(scraper.ErrorExtraccion):
            scraper.parsear_mct("<html><h1>X</h1></html>")

    def test_ficha_mct(self):
        html = '<h1>OSB SMARTSIDE PANEL R8 11.1MM 1.22 X 2.44</h1><span class="precioOfertaFicha">$28.907</span>'
        r = scraper.parsear_mct(html, "https://mct.cl/ficha/25972/osb-smartside")
        self.assertEqual((r["nombre"], r["sku"], r["precio"]), ("OSB SMARTSIDE PANEL R8 11.1MM 1.22 X 2.44", "25972", 28907))

    def test_solo_tiendas_conocidas(self):
        self.assertEqual(scraper.tienda_de("https://www.easy.cl/x/p"), "easy")
        self.assertEqual(scraper.tienda_de("https://mct.cl/ficha/1/x"), "mct")
        with self.assertRaises(scraper.ErrorExtraccion):
            scraper.tienda_de("https://tienda-falsa.com/x")

    def test_reintenta_ante_caida_de_conexion(self):
        ok = mock.Mock(status_code=200, text="<html/>", url="https://www.easy.cl/x/p")
        with mock.patch("core.servicios.scraper.requests.get", side_effect=[requests.ConnectionError("x"), ok]) as g:
            self.assertEqual(scraper.descargar("https://www.easy.cl/x/p", pausa=lambda s: None), "<html/>")
        self.assertEqual(g.call_count, 2)
        with mock.patch("core.servicios.scraper.requests.get", side_effect=requests.ConnectionError("x")):
            with self.assertRaises(scraper.ErrorExtraccion):
                scraper.descargar("https://www.easy.cl/x/p", pausa=lambda s: None)

    def test_no_sigue_una_redireccion_a_un_sitio_que_no_es_tienda(self):
        """La redirección se valida antes de pedirla: la dirección interna nunca se consulta."""
        desviada = mock.Mock(status_code=302, headers={"Location": "http://169.254.169.254/latest/meta-data/"})
        with mock.patch("core.servicios.scraper.requests.get", return_value=desviada) as g:
            with self.assertRaises(scraper.ErrorExtraccion):
                scraper.descargar("https://www.easy.cl/x/p", pausa=lambda s: None)
        self.assertTrue(all(c.args[0].startswith("https://www.easy.cl/") for c in g.call_args_list))
        self.assertTrue(all(c.kwargs["allow_redirects"] is False for c in g.call_args_list))

    def test_sigue_redirecciones_dentro_de_la_tienda_y_solo_por_https(self):
        salto = mock.Mock(status_code=301, headers={"Location": "/producto/canonica/p"})
        ok = mock.Mock(status_code=200, text="<html/>", headers={})
        with mock.patch("core.servicios.scraper.requests.get", side_effect=[salto, ok]) as g:
            self.assertEqual(scraper.descargar("http://www.easy.cl/x/p", pausa=lambda s: None), "<html/>")
        self.assertEqual([c.args[0] for c in g.call_args_list],
                         ["https://www.easy.cl/x/p", "https://www.easy.cl/producto/canonica/p"])
        bucle = mock.Mock(status_code=302, headers={"Location": "https://www.easy.cl/x/p"})
        with mock.patch("core.servicios.scraper.requests.get", return_value=bucle):
            with self.assertRaises(scraper.ErrorExtraccion):
                scraper.descargar("https://www.easy.cl/x/p", pausa=lambda s: None)
        with self.assertRaises(scraper.ErrorExtraccion):
            scraper.url_segura("ftp://www.easy.cl/x")


class PreciosTests(TestCase):
    def setUp(self):
        self.prov = Proveedor.objects.create(rut_empresa="EASY-WEB", razon_social="Easy")

    def _item(self, **kw):
        base = dict(categoria="TABIQUERIA", nombre="Pino 2x3", unidad_medida="UN", proveedor=self.prov,
                    fuente_url="https://www.easy.cl/pino-1/p", verificado=True)
        return CatalogoTipo.objects.create(**{**base, **kw})

    def test_costo_neto_es_lista_por_uno_menos_descuento(self):
        self.assertEqual(precios.costo_neto(10000, 10), Decimal("9000.00"))
        self.assertEqual(precios.costo_neto(4790, 0), Decimal("4790.00"))

    def test_actualiza_lista_neto_y_fecha_sin_pisar_el_descuento(self):
        it = self._item(descuento_pct=10)
        r = precios.actualizar_precios_mercado(extractor=lambda u: {"nombre": "Pino 2x3", "sku": "1", "precio": Decimal(9000), "precio_normal": Decimal(10000)}, pausa=0)
        it.refresh_from_db()
        # lista = precio vigente de la tienda; el descuento (convenio de la empresa) se conserva y se aplica sobre él
        self.assertEqual((it.precio_lista, it.descuento_pct, it.costo_neto), (Decimal("9000.00"), Decimal("10.00"), Decimal("8100.00")))
        self.assertEqual(it.precio_base_unitario, Decimal("9000.00"))
        self.assertEqual(it.precio_normal, Decimal("10000.00"))  # precio tachado de la tienda, para mostrar su oferta
        self.assertIsNotNone(it.precio_actualizado_en)
        self.assertEqual((r["actualizados"], r["errores"]), (1, []))

    def test_migracion_borra_ofertas_viejas_guardadas_como_descuento(self):
        import importlib
        from django.apps import apps
        mig = importlib.import_module("core.migrations.0035_precio_normal_tienda")
        ficha = self._item(descuento_pct=20, precio_lista=23920, costo_neto=19136)
        manual = self._item(nombre="Base", fuente_url="", descuento_pct=10, precio_base_unitario=5000)
        mig.descuento_viejo_a_cero(apps, None)
        ficha.refresh_from_db(); manual.refresh_from_db()
        self.assertEqual((ficha.descuento_pct, ficha.costo_neto), (Decimal("0.00"), Decimal("23920.00")))
        self.assertEqual(manual.descuento_pct, Decimal("10.00"))  # sin ficha, el descuento es de la empresa y se conserva

    def test_oferta_de_la_tienda_que_termina_se_borra(self):
        it = self._item(precio_lista=19136, precio_normal=23920)
        r = precios.actualizar_precios_mercado(extractor=lambda u: {"nombre": "Membrana", "sku": "", "precio": Decimal(23920)}, pausa=0)
        it.refresh_from_db()
        self.assertEqual((it.precio_lista, it.precio_normal, it.costo_neto), (Decimal("23920.00"), None, Decimal("23920.00")))
        self.assertEqual(r["actualizados"], 1)

    def test_revestimiento_se_cotiza_por_m2(self):
        it = self._item(categoria="REVESTIMIENTO", m2_por_unidad=2.5)
        precios.actualizar_precios_mercado(extractor=lambda u: {"nombre": "OSB", "sku": "", "precio": Decimal(25000)}, pausa=0)
        it.refresh_from_db()
        self.assertEqual((it.precio_lista, it.precio_base_unitario), (Decimal("25000.00"), Decimal("10000.00")))

    def test_una_tienda_caida_no_detiene_las_demas_ni_pisa_el_precio(self):
        malo = self._item(nombre="Malo", fuente_url="https://www.easy.cl/malo/p", precio_base_unitario=500, precio_lista=500)
        bueno = self._item(nombre="Bueno", fuente_url="https://www.easy.cl/bueno/p")

        def ext(url):
            if "malo" in url:
                raise scraper.ErrorExtraccion("sin conexión con la tienda")
            return {"nombre": "Bueno", "sku": "", "precio": Decimal(1000)}

        r = precios.actualizar_precios_mercado(extractor=ext, pausa=0)
        malo.refresh_from_db(); bueno.refresh_from_db()
        self.assertEqual((r["actualizados"], len(r["errores"])), (1, 1))
        self.assertEqual((malo.precio_lista, malo.precio_base_unitario), (Decimal("500.00"), Decimal("500.00")))
        self.assertIn("sin conexión", malo.ultimo_error)
        self.assertEqual(bueno.precio_lista, Decimal("1000.00"))

    def test_si_la_ficha_cambia_de_producto_no_se_usa_el_precio(self):
        it = self._item(sku="19375", precio_lista=4790, precio_base_unitario=4790)
        r = precios.actualizar_precios_mercado(extractor=lambda u: {"nombre": "Otra cosa", "sku": "999", "precio": Decimal(99999)}, pausa=0)
        it.refresh_from_db()
        self.assertEqual((len(r["a_revisar"]), it.precio_lista, it.verificado), (1, Decimal("4790.00"), False))

    def test_misma_ficha_se_lee_una_sola_vez(self):
        self._item(nombre="A"); self._item(nombre="B")
        llamadas = []
        precios.actualizar_precios_mercado(extractor=lambda u: llamadas.append(u) or {"nombre": "X", "sku": "", "precio": Decimal(1)}, pausa=0)
        self.assertEqual(len(llamadas), 1)

    def test_categorias_obligatorias_exigen_producto_verificado_con_precio(self):
        self.assertEqual([g["codigo"] for g in precios.grupos_sin_cobertura()], list(precios.GRUPOS_OBLIGATORIOS))
        for cat in precios.GRUPOS_OBLIGATORIOS:
            self._item(categoria=cat, nombre=cat, precio_lista=1000)
        self.assertEqual(precios.grupos_sin_cobertura(), [])
        CatalogoTipo.objects.filter(categoria="TECHUMBRE").update(verificado=False)
        self.assertEqual([g["codigo"] for g in precios.grupos_sin_cobertura()], ["TECHUMBRE"])

    def test_un_cambio_de_precio_en_la_tienda_conserva_el_descuento_de_la_empresa(self):
        it = self._item(precio_lista=10000, costo_neto=8000, descuento_pct=20)
        precios.actualizar_precios_mercado(extractor=lambda u: {"nombre": "Pino 2x3", "sku": "1", "precio": Decimal(12000)}, pausa=0)
        it.refresh_from_db()
        self.assertEqual((it.descuento_pct, it.precio_lista, it.costo_neto), (Decimal("20.00"), Decimal("12000.00"), Decimal("9600.00")))

    def test_actualizacion_en_segundo_plano(self):
        # El hilo usa su propia conexión: lo que escriba queda fuera de la transacción del test y ensucia a los demás
        # (en PostgreSQL). La auditoría de la sincronización se prueba aparte, sin hilo.
        with mock.patch("core.servicios.precios.auditoria.registrar"):
            self.assertTrue(precios.iniciar_actualizacion(tarea=lambda: {"revisados": 0}))
            for _ in range(50):
                if precios.estado_actualizacion()["estado"] != "running":
                    break
                time.sleep(0.1)
        e = precios.estado_actualizacion()
        self.assertEqual((e["estado"], e["resultado"]), ("done", {"revisados": 0}))

    def test_actualizacion_interrumpida_no_queda_en_curso(self):
        # Si el hilo murió sin dejar resultado, la pantalla debe poder volver a sincronizar.
        with mock.patch.object(precios, "_hilo", None):
            precios._estado.update(estado="running", resultado=None)
            self.assertEqual(precios.estado_actualizacion()["estado"], "error")
        precios._estado.update(estado="idle", resultado=None)

    def test_avance_de_la_lectura(self):
        self._item(nombre="A", fuente_url="https://www.easy.cl/a/p"); self._item(nombre="B", fuente_url="https://www.easy.cl/b/p")
        precios.actualizar_precios_mercado(extractor=lambda u: {"nombre": "X", "sku": "", "precio": Decimal(1)}, pausa=0)
        self.assertEqual((precios._estado["total"], precios._estado["hechos"]), (2, 2))

    def test_medida_desde_el_nombre(self):
        self.assertAlmostEqual(precios._m2_unidad("OSB SMARTSIDE PANEL R4 11.1MM 1.22 X 2.44"), 2.9768, places=3)
        self.assertAlmostEqual(precios._m2_unidad("OSB LAP SIDING 9.5 MM 200X4880"), 0.976, places=3)
        self.assertIsNone(precios._m2_unidad("Revestimiento sin medidas"))


class PrecioNormalTiendasTests(TestCase):
    def test_easy_toma_el_precio_normal_cuando_la_oferta_es_el_precio_del_producto(self):
        html = '"prices":{"normalPrice":6490,"currency":"CLP","offerPrice":5192},"otro":{"normalPrice":999,"currency":"CLP","offerPrice":null}'
        self.assertEqual(scraper._normal_easy(html, Decimal(5192)), Decimal(6490))
        self.assertIsNone(scraper._normal_easy(html, Decimal(1000)))                    # una oferta de otro producto no se usa
        self.assertIsNone(scraper._normal_easy('"normalPrice":21990,"currency":"CLP","offerPrice":null', Decimal(21990)))

    def test_sodimac_toma_el_precio_tachado_y_mct_y_ferrelan_su_precio_normal(self):
        datos = {"props": {"pageProps": {"productData": {"variants": [{"prices": [
            {"type": "eventPrice", "crossed": False, "price": ["2.490"]}, {"type": "normalPrice", "crossed": True, "price": ["3.990"]}]}]}}}}
        html = f'<script id="__NEXT_DATA__" type="application/json">{json.dumps(datos)}</script>'
        self.assertEqual(scraper._normal_sodimac(html), Decimal(3990))
        mct = '<h1>OSB</h1><div class="precio-ficha"><span class="precioNormal">$35.000</span><span class="precioOfertaFicha">$28.907</span></div>'
        self.assertEqual(scraper.parsear_mct(mct, "https://mct.cl/ficha/1/x")["precio_normal"], Decimal(35000))
        meta = ('<meta property="og:title" content="Monomando"><meta property="product:price:amount" content="12500.0">'
                '<meta property="product:original_price:amount" content="19790.0">')
        self.assertEqual(scraper.parsear_meta(meta)["precio_normal"], Decimal(19790))
        sin = '<meta property="og:title" content="X"><meta property="product:price:amount" content="12500.0"><meta property="product:original_price:amount" content="12500.0">'
        self.assertNotIn("precio_normal", scraper.parsear_meta(sin))                     # sin descuento no hay precio normal

    def test_easy_prefiere_el_precio_tachado_del_json_ld(self):
        ld = {"@type": "Product", "name": "Puerta", "sku": "14019", "offers": {"@type": "Offer", "price": 91490, "priceSpecification": [
            {"price": 91490, "priceType": "https://schema.org/SalePrice"}, {"price": 121990, "priceType": "https://schema.org/StrikethroughPrice"}]}}
        # otro producto de la página con la misma oferta y otro precio normal: no debe usarse
        html = f'<script type="application/ld+json">{json.dumps(ld)}</script>"normalPrice":99999,"currency":"CLP","offerPrice":91490'
        self.assertEqual(scraper._normal_easy(html, Decimal(91490)), Decimal(121990))

    def _sodimac(self, variantes, ofertas_ld):
        ld = {"@type": "Product", "name": "Teja", "sku": "2", "offers": [{"@type": "Offer", "price": p} for p in ofertas_ld]}
        datos = {"props": {"pageProps": {"productData": {"variants": variantes}}}}
        return (f'<script type="application/ld+json">{json.dumps(ld)}</script>'
                f'<script id="__NEXT_DATA__" type="application/json">{json.dumps(datos)}</script>')

    def test_sodimac_lee_el_precio_internet_sin_tarjeta_cmr_y_de_su_variante(self):
        precios_ = [{"type": "cmrPrice", "crossed": False, "price": ["32.990"]}, {"type": "internetPrice", "crossed": False, "price": ["40.990"]},
                    {"type": "normalPrice", "crossed": True, "price": ["45.990"]}]
        otra = {"id": "1", "prices": [{"type": "internetPrice", "crossed": False, "price": ["1.000"]}]}
        # el JSON-LD trae primero el precio CMR: igual se toma el de internet, y el de la variante con el SKU de la ficha
        html = self._sodimac([otra, {"id": "2", "prices": precios_}], ["32990", "40990"])
        with mock.patch.object(scraper, "descargar", return_value=html):
            r = scraper.extraer("https://www.sodimac.cl/sodimac-cl/articulo/2/teja/2")
        self.assertEqual((r["precio"], r["precio_normal"], r["sku"]), (Decimal(40990), Decimal(45990), "2"))

    def test_sodimac_sin_datos_del_producto_usa_el_json_ld(self):
        html = '<script type="application/ld+json">{"@type": "Product", "name": "OSB", "sku": "7", "offers": {"price": "13790"}}</script>'
        with mock.patch.object(scraper, "descargar", return_value=html):
            r = scraper.extraer("https://www.sodimac.cl/sodimac-cl/articulo/7/osb/7")
        self.assertEqual((r["precio"], r.get("precio_normal")), (Decimal(13790), None))


class StockTiendasTests(TestCase):
    """Lectura del stock en cada tienda y su efecto en la disponibilidad para cotizar."""

    def setUp(self):
        self.prov = Proveedor.objects.create(rut_empresa="EASY-WEB", razon_social="Easy")

    def _item(self, **kw):
        base = dict(categoria="TABIQUERIA", nombre="Pino 2x3", unidad_medida="UN", proveedor=self.prov,
                    fuente_url="https://www.easy.cl/pino-1/p", verificado=True, precio_lista=9000, precio_base_unitario=9000)
        return CatalogoTipo.objects.create(**{**base, **kw})

    def _sync(self, **lectura):
        return precios.actualizar_precios_mercado(extractor=lambda u: {"nombre": "Pino", "sku": "", **lectura}, pausa=0)

    def test_mct_se_pide_con_la_sucursal_de_la_empresa(self):
        ok = mock.Mock(status_code=200, text="<html/>", headers={})
        with mock.patch("core.servicios.scraper.requests.get", return_value=ok) as g:
            scraper.descargar("https://mct.cl/ficha/1/x")
            scraper.descargar("https://www.easy.cl/x/p")
        self.assertEqual(g.call_args_list[0].kwargs["cookies"], {"sucursal": scraper.MCT_SUCURSAL})
        self.assertIsNone(g.call_args_list[1].kwargs["cookies"])  # la cookie de MCT no va a otras tiendas

    def test_mct_lee_el_stock_de_la_ficha_y_el_producto_que_la_sucursal_no_vende(self):
        ficha = ('<span class="nombreTiendaActiva">MCT LOS ANGELES</span><div class="infoProducto"><div id="stockFicha">'
                 '<span class="{}">x</span></div><h1>Pino</h1><div class="precio-ficha"><span class="precioOfertaFicha">$7.122</span></div></div>'
                 '<div class="grilla"><span class="sinStock">AGOTADO</span></div>')  # sugeridos agotados: no cuentan
        self.assertFalse(scraper.parsear_mct(ficha.format("conStock"), "https://mct.cl/ficha/9/x")["sin_stock"])
        self.assertTrue(scraper.parsear_mct(ficha.format("sinStock"), "https://mct.cl/ficha/9/x")["sin_stock"])
        no_vende = '<title>Pino terraza | MCT</title><span class="nombreTiendaActiva">MCT LOS ANGELES</span>'
        self.assertEqual(scraper.parsear_mct(no_vende, "https://mct.cl/ficha/9/x"),
                         {"nombre": "Pino terraza", "sku": "9", "precio": None, "sin_stock": True})
        with self.assertRaises(scraper.ErrorExtraccion):  # otra página sin precio sigue siendo error, no «sin stock»
            scraper.parsear_mct("<html><h1>Pino</h1></html>", "https://mct.cl/ficha/9/x")

    def test_json_ld_y_metadatos_informan_agotado(self):
        ld = '<script type="application/ld+json">{{"@type": "Product", "name": "OSB", "sku": "7", "offers": {}}}</script>'
        agotado = ld.format('{"price": "13790", "availability": "https://schema.org/OutOfStock"}')
        self.assertEqual((scraper.parsear_json_ld(agotado)["precio"], scraper.parsear_json_ld(agotado)["sin_stock"]), (Decimal(13790), True))
        sin_precio = ld.format('{"price": "0", "availability": "http://schema.org/OutOfStock"}')
        self.assertEqual(scraper.parsear_json_ld(sin_precio), {"nombre": "OSB", "sku": "7", "sin_stock": True, "precio": None})
        self.assertFalse(scraper.parsear_json_ld(ld.format('{"price": "13790", "availability": "https://schema.org/InStock"}'))["sin_stock"])
        meta = '<meta property="og:title" content="OSB"><meta property="product:price:amount" content="13190.0">{}'
        self.assertTrue(scraper.parsear_meta(meta.format('<meta property="product:availability" content="oos">'))["sin_stock"])
        self.assertFalse(scraper.parsear_meta(meta.format('<meta property="product:availability" content="instock">'))["sin_stock"])

    def test_sodimac_agotado(self):
        ld = {"@type": "Product", "name": "OSB", "sku": "2", "offers": [{"price": "43990", "availability": "https://schema.org/InStock"}]}
        datos = {"props": {"pageProps": {"productData": {"isOutOfStock": True, "variants": [
            {"id": "2", "prices": [{"type": "internetPrice", "crossed": False, "price": ["43.990"]}]}]}}}}
        html = (f'<script type="application/ld+json">{json.dumps(ld)}</script>'
                f'<script id="__NEXT_DATA__" type="application/json">{json.dumps(datos)}</script>')
        with mock.patch.object(scraper, "descargar", return_value=html):
            r = scraper.extraer("https://www.sodimac.cl/sodimac-cl/articulo/2/osb/2")
        self.assertEqual((r["precio"], r["sin_stock"]), (Decimal(43990), True))

    def test_agotado_se_desactiva_y_al_volver_el_stock_se_reactiva(self):
        it = self._item()
        r = self._sync(precio=Decimal(9500), sin_stock=True)
        it.refresh_from_db()
        self.assertEqual((it.activo, it.sin_stock, it.precio_lista), (False, True, Decimal("9500.00")))
        self.assertEqual((r["actualizados"], r["sin_stock"]), (1, 1))
        self._sync(precio=Decimal(9500), sin_stock=False)
        it.refresh_from_db()
        self.assertEqual((it.activo, it.sin_stock), (True, False))

    def test_agotado_sin_precio_conserva_el_ultimo_precio(self):
        it = self._item(precio_normal=9900)
        self._sync(precio=None, sin_stock=True)
        it.refresh_from_db()
        self.assertEqual((it.activo, it.sin_stock, it.precio_lista, it.precio_normal), (False, True, Decimal("9000.00"), Decimal("9900.00")))

    def test_no_pisa_lo_que_la_empresa_decidio_a_mano(self):
        apagado = self._item(nombre="Apagado", activo=False)
        forzado = self._item(nombre="Forzado", fuente_url="https://www.easy.cl/pino-2/p", sin_stock=True)  # reactivado a mano
        precios.actualizar_precios_mercado(
            extractor=lambda u: {"nombre": "Pino", "sku": "", "precio": Decimal(9000), "sin_stock": "pino-2" in u}, pausa=0)
        apagado.refresh_from_db(); forzado.refresh_from_db()
        self.assertEqual((apagado.activo, apagado.sin_stock), (False, False))  # con stock no se reactiva lo apagado a mano
        self.assertEqual((forzado.activo, forzado.sin_stock), (True, True))    # sigue agotado: se respeta la reactivación

    def test_material_nuevo_agotado_y_sin_precio_no_se_puede_agregar(self):
        it = CatalogoTipo(categoria="TABIQUERIA", fuente_url="https://mct.cl/ficha/9/x", proveedor=self.prov)
        with self.assertRaisesMessage(ValueError, "agotado y sin precio"):
            precios.completar_desde_ficha(it, extractor=lambda u: {"nombre": "Pino", "sku": "9", "precio": None, "sin_stock": True})


class InsumosApiTests(TestCase):
    def setUp(self):
        self.u = Usuario.objects.create(rut="1-9", nombre_completo="T", email="t@t.cl")
        self.h = {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(self.u)}"}
        self.prov = Proveedor.objects.create(rut_empresa="SODIMAC-WEB", razon_social="Sodimac")
        CatalogoTipo.objects.create(categoria="TECHUMBRE", nombre="Zinc", unidad_medida="UN", proveedor=self.prov,
                                    fuente_url="https://www.sodimac.cl/sodimac-cl/product/1/", precio_lista=10000,
                                    descuento_pct=5, costo_neto=9500, precio_base_unitario=10000)
        CatalogoTipo.objects.create(categoria="INSUMO", nombre="Clavo", unidad_medida="UN", precio_base_unitario=1000)

    def test_listado_filtrado_por_categoria(self):
        todo = self.client.get("/api/insumos/", **self.h).json()
        self.assertEqual(len(todo), 2)
        z = self.client.get("/api/insumos/?categoria=TECHUMBRE", **self.h).json()
        self.assertEqual(len(z), 1)
        self.assertEqual((z[0]["proveedor"], z[0]["precio_lista"], z[0]["descuento_pct"], z[0]["costo_neto"]), ("Sodimac", 10000, 5, 9500))
        self.assertEqual((z[0]["precio_normal"], z[0]["oferta_tienda_pct"]), (None, None))
        CatalogoTipo.objects.filter(nombre="Zinc").update(precio_normal=12500)
        z = self.client.get("/api/insumos/?categoria=TECHUMBRE", **self.h).json()
        self.assertEqual((z[0]["precio_normal"], z[0]["oferta_tienda_pct"]), (12500, 20))  # oferta de la tienda aparte del descuento de la empresa

    def test_requiere_sesion(self):
        self.assertEqual(self.client.get("/api/insumos/").status_code, 401)
        self.assertEqual(self.client.post("/api/insumos/actualizar-precios").status_code, 401)

    def test_actualizar_manual_y_con_llave_del_planificador(self):
        with mock.patch("core.api.materiales.precios.iniciar_actualizacion", return_value=True) as ini:
            self.assertEqual(self.client.post("/api/insumos/actualizar-precios", **self.h).status_code, 202)
            with override_settings(CRON_TOKEN="secreto"):
                self.assertEqual(self.client.post("/api/insumos/actualizar-precios", HTTP_X_CRON_TOKEN="secreto").status_code, 202)
                self.assertEqual(self.client.post("/api/insumos/actualizar-precios", HTTP_X_CRON_TOKEN="otro").status_code, 401)
            self.assertEqual(ini.call_count, 2)
        with override_settings(CRON_TOKEN=""):  # sin llave configurada el planificador no entra
            self.assertEqual(self.client.post("/api/insumos/actualizar-precios", HTTP_X_CRON_TOKEN="").status_code, 401)

    def test_ya_en_curso_responde_409(self):
        with mock.patch("core.api.materiales.precios.iniciar_actualizacion", return_value=False):
            self.assertEqual(self.client.post("/api/insumos/actualizar-precios", **self.h).status_code, 409)

    def test_estado_informa_categorias_sin_cobertura(self):
        e = self.client.get("/api/insumos/actualizar-precios/estado", **self.h).json()
        self.assertIn("estado", e)
        self.assertEqual(len(e["grupos_sin_cobertura"]), 4)  # ninguno está verificado todavía

    def test_alta_por_url_lee_la_ficha_y_la_url_mala_se_rechaza(self):
        ficha = {"nombre": "Cemento 25 kg", "sku": "7", "precio": Decimal(4836), "precio_normal": Decimal(5090)}
        with mock.patch("core.servicios.precios.scraper.extraer", return_value=ficha):
            r = self.client.post("/api/catalogo-tipos/", {"categoria": "BASE_RADIER", "fuente_url": "https://www.sodimac.cl/sodimac-cl/product/7/", "unidad_medida": "SACO"},
                                 content_type="application/json", **self.h)
        self.assertEqual(r.status_code, 200)
        j = r.json()
        self.assertEqual((j["nombre"], j["precio_lista"], j["descuento_pct"], j["costo_neto"]), ("Cemento 25 kg", 4836, 0, 4836))  # lista = precio vigente; el descuento es de la empresa
        with mock.patch("core.servicios.precios.scraper.extraer", side_effect=scraper.ErrorExtraccion("La ficha ya no existe en la tienda (404).")):
            r = self.client.post("/api/catalogo-tipos/", {"categoria": "BASE_RADIER", "fuente_url": "https://www.sodimac.cl/sodimac-cl/product/9/"},
                                 content_type="application/json", **self.h)
        self.assertEqual(r.status_code, 400)
        self.assertIn("404", r.json()["message"])

    def test_editar_sin_enviar_precio_no_lo_pone_en_cero(self):
        it = CatalogoTipo.objects.get(nombre="Clavo")
        r = self.client.put(f"/api/catalogo-tipos/{it.id}", {"categoria": "INSUMO", "nombre": "Clavo 4\"", "unidad_medida": "UN"},
                            content_type="application/json", **self.h)
        it.refresh_from_db()
        self.assertEqual((r.status_code, it.nombre, float(it.precio_base_unitario)), (200, 'Clavo 4"', 1000.0))


class SelectorMaterialesApiTests(TestCase):
    """Datos que necesita el selector de materiales y la pestaña de materiales del proyecto."""

    def setUp(self):
        u = Usuario.objects.create(rut="5-6", nombre_completo="Selector", email="selector@d.cl")
        self.c, self.h = Client(), {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(u)}"}
        self.prov = Proveedor.objects.create(rut_empresa="PROV-S", razon_social="Maderas SpA")

    def test_catalogo_trae_proveedor_y_precio_neto_con_descuento(self):
        CatalogoTipo.objects.create(categoria="TABIQUERIA", nombre="Pino 2x4", unidad_medida="UN", precio_base_unitario=10000, proveedor=self.prov, descuento_pct=10)
        CatalogoTipo.objects.create(categoria="TABIQUERIA", nombre="Pino 2x4 sin convenio", unidad_medida="UN", precio_base_unitario=5000)
        filas = {f["nombre"]: f for f in self.c.get("/api/catalogo-tipos/?activo=true", **self.h).json()}
        self.assertEqual((filas["Pino 2x4"]["proveedor"]["razon_social"], filas["Pino 2x4"]["precio_neto"]), ("Maderas SpA", 9000))
        self.assertEqual((filas["Pino 2x4 sin convenio"]["proveedor"], filas["Pino 2x4 sin convenio"]["precio_neto"]), (None, 5000))

    def test_detalle_del_proyecto_muestra_los_materiales_con_su_proveedor(self):
        item = CatalogoTipo.objects.create(categoria="TABIQUERIA", nombre="Pino 2x4", unidad_medida="UN",
                                           precio_base_unitario=1000, proveedor=self.prov)
        cot = self.c.post("/api/cotizaciones/", {
            "cliente_nombre": "Cliente Materiales", "direccion_terreno": "Calle Dos 2", "superficie_m2": 40, "modo_lista": True,
            "materiales": [{"catalogo_id": item.id, "cantidad": 3}],
        }, content_type="application/json", **self.h).json()
        det = self.c.get(f"/api/cotizaciones/{cot['id']}/", **self.h).json()
        mats = [d for d in det["detalles_insumo"] if d["es_adicional"]]
        self.assertEqual(len(mats), 1)
        self.assertEqual((mats[0]["catalogo_tipo"]["nombre"], mats[0]["catalogo_tipo"]["proveedor"]["razon_social"], float(mats[0]["cantidad_calculada"])),
                         ("Pino 2x4", "Maderas SpA", 3.0))


class DescuentoPorMaterialTests(TestCase):
    def setUp(self):
        cache.clear()
        u = Usuario.objects.create(rut="12345678-9", nombre_completo="A", email="a@d.cl", google_id="g1", activo=True)
        self.h = {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(u)}"}

    def test_el_proveedor_ya_no_tiene_descuento(self):
        r = self.client.post("/api/proveedores/", {"rut_empresa": "76.123.456-0", "razon_social": "Maderas SpA"}, content_type="application/json", **self.h)
        self.assertEqual(r.status_code, 200)
        self.assertNotIn("descuento_pct", r.json())

    def test_el_descuento_lo_escribe_la_empresa_con_o_sin_ficha(self):
        manual = CatalogoTipo.objects.create(categoria="INSUMO", nombre="Clavos", unidad_medida="UN", precio_base_unitario=10000)
        r = self.client.put(f"/api/catalogo-tipos/{manual.id}", {"categoria": "INSUMO", "nombre": "Clavos", "unidad_medida": "UN", "descuento_pct": 20},
                            content_type="application/json", **self.h)
        self.assertEqual((r.status_code, r.json()["descuento_pct"], r.json()["precio_neto"]), (200, 20, 8000))
        fila = next(i for i in self.client.get("/api/insumos/", **self.h).json() if i["id"] == manual.id)
        self.assertEqual((fila["precio_lista"], fila["descuento_pct"], fila["costo_neto"]), (10000, 20, 8000))
        self.assertEqual(self.client.put(f"/api/catalogo-tipos/{manual.id}", {"categoria": "INSUMO", "nombre": "Clavos", "unidad_medida": "UN", "descuento_pct": 150},
                                         content_type="application/json", **self.h).status_code, 422)
        ficha = CatalogoTipo.objects.create(categoria="TABIQUERIA", nombre="Pino", unidad_medida="UN", precio_base_unitario=10000, precio_lista=10000,
                                            costo_neto=9000, descuento_pct=10, fuente_url="https://www.easy.cl/pino-1/p", verificado=True)
        r = self.client.put(f"/api/catalogo-tipos/{ficha.id}", {"categoria": "TABIQUERIA", "nombre": "Pino", "unidad_medida": "UN", "fuente_url": ficha.fuente_url,
                                                                "verificado": True, "descuento_pct": 50}, content_type="application/json", **self.h)
        self.assertEqual((r.json()["descuento_pct"], r.json()["costo_neto"]), (50, 5000))   # el convenio de la empresa manda y rehace el neto

    def test_la_unidad_de_medida_es_obligatoria_y_debe_ser_conocida(self):
        crear = lambda **kw: self.client.post("/api/catalogo-tipos/", {"categoria": "INSUMO", "nombre": "Clavos", "precio_base_unitario": 100, **kw}, content_type="application/json", **self.h)
        self.assertEqual(crear(unidad_medida="").status_code, 422)
        self.assertEqual(crear(unidad_medida="metros mágicos").status_code, 422)
        self.assertEqual(crear(unidad_medida="caja").json()["unidad_medida"], "CAJA")


class FerrelanTests(TestCase):
    def test_lee_la_ficha_jumpseller(self):
        html = ('<meta property="og:title" content="OSB APA Protec Nacional 9.5mm 1.22x2.44 mts"><meta property="og:id" content="8070032">'
                '<meta property="product:price:amount" content="13190.0"><meta property="product:original_price:amount" content="13990.0">')
        r = scraper.parsear_meta(html)
        self.assertEqual((r["sku"], r["precio"]), ("8070032", 13190))
        with self.assertRaises(scraper.ErrorExtraccion):
            scraper.parsear_meta("<head></head>")

    def test_tienda_y_proveedor(self):
        self.assertEqual(scraper.tienda_de("https://www.ferrelan.cl/osb-apa-protec-nacional-95mm-122x244-mts"), "ferrelan")
        with self.assertRaises(scraper.ErrorExtraccion):
            scraper.tienda_de("https://www.ferrelan.cl.malo.com/x")
        self.assertEqual(precios.proveedor_de("https://www.ferrelan.cl/x").razon_social, "Ferrelan")

    def test_alta_de_material_por_url_asigna_a_ferrelan(self):
        u = Usuario.objects.create(rut="3-3", nombre_completo="F", email="f@d.cl")
        h = {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(u)}"}
        ficha = {"nombre": "Terciado Ranurado Clásico 9mm", "sku": "123", "precio": Decimal(15790)}
        with mock.patch("core.servicios.precios.scraper.extraer", return_value=ficha):
            r = Client().post("/api/catalogo-tipos/", {"categoria": "TABIQUERIA", "fuente_url": "https://www.ferrelan.cl/terciado-ranurado-clasico-9mm-1"},
                              content_type="application/json", **h)
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual((r.json()["proveedor"]["razon_social"], r.json()["precio_lista"]), ("Ferrelan", 15790))


class OtroProveedorTests(TestCase):
    """Fichas de proveedores que no son Easy, Sodimac, MCT ni Ferrelan: se leen solas si el sitio es público."""
    PUBLICA = [(2, 1, 6, "", ("200.1.2.3", 443))]
    INTERNA = [(2, 1, 6, "", ("10.0.0.5", 443))]

    def test_solo_se_piden_sitios_publicos(self):
        with mock.patch("core.servicios.scraper.socket.getaddrinfo", return_value=self.PUBLICA):
            self.assertEqual(scraper.url_segura("http://maderas.cl/p/1"), "https://maderas.cl/p/1")
        with mock.patch("core.servicios.scraper.socket.getaddrinfo", return_value=self.INTERNA):
            with self.assertRaises(scraper.ErrorExtraccion):
                scraper.url_segura("https://intranet.maderas.cl/p/1")
        for interna in ("https://127.0.0.1/x", "https://169.254.169.254/latest/meta-data/", "https://[::1]/x"):
            with self.assertRaises(scraper.ErrorExtraccion):
                scraper.url_segura(interna)

    def test_no_sigue_una_redireccion_a_otro_sitio(self):
        salto = mock.Mock(status_code=302, headers={"Location": "https://otro-sitio.cl/x"})
        with mock.patch("core.servicios.scraper.socket.getaddrinfo", return_value=self.PUBLICA), \
                mock.patch("core.servicios.scraper.requests.get", return_value=salto) as g:
            with self.assertRaises(scraper.ErrorExtraccion):
                scraper.descargar("https://maderas.cl/p/1", pausa=lambda s: None)
        self.assertTrue(all(c.args[0] == "https://maderas.cl/p/1" for c in g.call_args_list))

    def test_lectura_generica_con_json_ld_o_metadatos(self):
        ld = '<script type="application/ld+json">{"@type":"Product","name":"Pino 2x4","sku":"9","offers":{"price":"3990"}}</script>'
        meta = '<meta property="og:title" content="OSB 11 mm"><meta property="product:price:amount" content="15.490">'
        with mock.patch("core.servicios.scraper.descargar", return_value=ld):
            self.assertEqual(scraper.extraer("https://maderas.cl/p/1")["precio"], 3990)
        with mock.patch("core.servicios.scraper.descargar", return_value=meta):
            self.assertEqual(scraper.extraer("https://maderas.cl/p/2")["precio"], 15490)
        with mock.patch("core.servicios.scraper.descargar", return_value="<h1>Sin precio</h1>"):
            with self.assertRaises(scraper.ErrorExtraccion):
                scraper.extraer("https://maderas.cl/p/3")

    def test_alta_exige_elegir_el_proveedor_y_lee_la_ficha(self):
        u = Usuario.objects.create(rut="4-4", nombre_completo="G", email="g@d.cl")
        h = {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(u)}"}
        prov = Proveedor.objects.create(rut_empresa="76.123.456-0", razon_social="Maderas del Sur")
        datos = {"categoria": "TABIQUERIA", "fuente_url": "https://maderas.cl/p/1", "unidad_medida": "UN"}
        ficha = {"nombre": "Pino 2x4", "sku": "9", "precio": Decimal(3990)}
        with mock.patch("core.servicios.precios.scraper.extraer", return_value=ficha) as leer:
            r = Client().post("/api/catalogo-tipos/", datos, content_type="application/json", **h)
            self.assertEqual(r.status_code, 400)
            self.assertIn("No se reconoció el proveedor", r.json()["message"])
            leer.assert_not_called()  # sin proveedor ni siquiera se pide la página
            r = Client().post("/api/catalogo-tipos/", {**datos, "proveedor_id": prov.id}, content_type="application/json", **h)
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual((r.json()["proveedor"]["razon_social"], r.json()["precio_lista"]), ("Maderas del Sur", 3990))


    def test_detecta_el_proveedor_por_el_sitio_de_la_ficha(self):
        from core.servicios.precios import detectar_proveedor
        sur = Proveedor.objects.create(rut_empresa="76.123.456-0", razon_social="Maderas del Sur SpA")
        fierro = Proveedor.objects.create(rut_empresa="77.1-1", razon_social="Comercial XY", email="ventas@fierros.cl")
        self.assertEqual(detectar_proveedor("https://www.maderasdelsur.cl/p/1"), sur)  # por el nombre
        self.assertEqual(detectar_proveedor("https://tienda.fierros.cl/p/2"), fierro)  # por el correo
        otro = Proveedor.objects.create(rut_empresa="78.1-1", razon_social="Distribuidora Z")
        CatalogoTipo.objects.create(categoria="INSUMO", nombre="Clavo", unidad_medida="UN", proveedor=otro,
                                    fuente_url="https://www.clavosya.cl/p/9")
        self.assertEqual(detectar_proveedor("https://clavosya.cl/p/10"), otro)  # por otro material del mismo sitio
        self.assertIsNone(detectar_proveedor("https://desconocida.cl/p/1"))
        sur.activo = False
        sur.save()
        self.assertIsNone(detectar_proveedor("https://maderasdelsur.cl/p/1"))  # los inactivos no cuentan


class CargarMaterialesTests(TestCase):
    def test_carga_es_repetible_y_crea_proveedor(self):
        archivo = Path(__file__).parent.parent / "fixtures" / "materiales_ejemplo.json"
        call_command("cargar_materiales", str(archivo))
        call_command("cargar_materiales", str(archivo))
        self.assertEqual(CatalogoTipo.objects.filter(categoria="INSUMO").count(), 2)
        self.assertEqual(Proveedor.objects.filter(razon_social="Homecenter").count(), 1)

    def test_presupuesto_de_referencia_carga_las_categorias_nuevas(self):
        archivo = Path(__file__).parent.parent / "fixtures" / "materiales_presupuesto.json"
        call_command("cargar_materiales", str(archivo))
        call_command("cargar_materiales", str(archivo))  # repetible
        cats = set(CatalogoTipo.objects.values_list("categoria", flat=True))
        self.assertTrue({"RADIER_CASA", "TABIQUES", "ESTRUCTURA_TECHO", "FORRO_EXTERIOR", "ALEROS", "FORRO_INTERIOR",
                         "VENTANAS_PUERTAS", "SERVICIOS"} <= cats)
        self.assertEqual(CatalogoTipo.objects.filter(categoria="RADIER_CASA", nombre="Hormigón").get().precio_base_unitario, 1012000)


class MapeoCatalogoTests(TestCase):
    def test_desactiva_relleno_cubre_categorias_y_es_idempotente(self):
        CatalogoTipo.objects.create(categoria="BASE_TERRENO", nombre="Relleno", unidad_medida="M2", precio_base_unitario=28500)
        r = mapear()
        self.assertEqual(r["desactivados"], 1)
        self.assertFalse(CatalogoTipo.objects.get(nombre="Relleno").activo)
        self.assertEqual(mapear(), {"desactivados": 0, "reclasificados": 0, "creados": 0})
        # cada categoría obligatoria queda con al menos un producto con ficha, verificado y activo
        for cat in precios.GRUPOS_OBLIGATORIOS:
            self.assertTrue(CatalogoTipo.objects.filter(categoria=cat, activo=True, verificado=True).exclude(fuente_url="").exists(), cat)
        self.assertFalse(CatalogoTipo.objects.filter(nombre__icontains="naranjo", activo=True).exists())  # sin verificar -> inactivo


class MapeoPresupuestoTests(TestCase):
    def test_las_fichas_del_presupuesto_son_de_tiendas_conocidas_y_no_se_repiten(self):
        categorias = {"RADIER_CASA", "TABIQUES", "ESTRUCTURA_TECHO", "FORRO_EXTERIOR", "ALEROS", "FORRO_INTERIOR", "VENTANAS_PUERTAS"}
        for cat, url, nombre, etapa, ok in MAPEO_PRESUPUESTO:
            self.assertIn(cat, categorias)
            scraper.tienda_de(url)  # lanza si no es Easy, Sodimac, MCT o Ferrelan
        pares = [(c, u) for c, u, *_ in MAPEO_PRESUPUESTO]
        self.assertEqual(len(pares), len(set(pares)))

    def test_mapear_agrega_los_materiales_y_es_repetible_sin_mover_los_insumos(self):
        mapear()
        total = CatalogoTipo.objects.count()
        self.assertEqual(total, len(MAPEO) + len(MAPEO_PRESUPUESTO))
        self.assertEqual(mapear()["creados"], 0)                       # repetirlo no crea ni mueve nada
        self.assertEqual(CatalogoTipo.objects.count(), total)
        self.assertTrue(CatalogoTipo.objects.filter(categoria="INSUMO", fuente_url__contains="296449").exists())  # sigue como insumo
        self.assertTrue(CatalogoTipo.objects.filter(categoria="TABIQUES", fuente_url__contains="296449").exists())
        self.assertFalse(CatalogoTipo.objects.filter(categoria="VENTANAS_PUERTAS", fuente_url="").exists())
