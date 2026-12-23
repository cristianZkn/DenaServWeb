"""Inicio de sesión, usuarios, roles, auditoría y protecciones de seguridad."""
from datetime import datetime, timedelta, timezone as tz
from unittest import mock

import jwt
from django.conf import settings
from django.core.cache import cache
from django.test import Client, override_settings, TestCase

from ..api import create_jwt_token
from ..models import CatalogoTipo, Cotizacion, HitoPago, ObraEjecucion, PortafolioProyecto, Proveedor, RegistroAuditoria, Usuario
from ..servicios import precios


class ApiBasicaTests(TestCase):
    def setUp(self):
        cache.clear()  # los límites de peticiones se cuentan en la caché
        self.client = Client()
        self.usuario = Usuario.objects.create(
            rut="12345678-9",
            nombre_completo="Admin Test",
            email="admin@denaserv.cl",
            google_id="google_12345",
            activo=True
        )
        self.proveedor = Proveedor.objects.create(
            rut_empresa="76123456-7",
            razon_social="Maderas Sur",
            email="ventas@maderas.cl",
            activo=True
        )
        self.base = CatalogoTipo.objects.create(
            categoria="BASE_TERRENO",
            nombre="Radier Hormigón H20",
            unidad_medida="M2",
            precio_base_unitario=25000.00,
            proveedor=self.proveedor,
            activo=True
        )
        self.revest = CatalogoTipo.objects.create(
            categoria="REVESTIMIENTO",
            nombre="Smart Panel 11.1mm",
            unidad_medida="M2",
            precio_base_unitario=28000.00,
            proveedor=self.proveedor,
            activo=True
        )

    @override_settings(DEBUG=True, GOOGLE_CLIENT_ID="")
    def test_google_auth_endpoint(self):
        res = self.client.post(
            "/api/auth/google",
            {"email": "admin@denaserv.cl", "nombre_completo": "Admin Test"},
            content_type="application/json"
        )
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertIn("token", data)
        self.assertEqual(data["usuario"]["email"], "admin@denaserv.cl")

    def _auth(self):
        return {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(self.usuario)}"}

    def test_catalogo_requiere_auth(self):
        self.assertEqual(self.client.get("/api/catalogo-tipos/").status_code, 401)

    @override_settings(DEBUG=True, GOOGLE_CLIENT_ID="")
    def test_login_solo_correos_registrados(self):
        res = self.client.post("/api/auth/google", {"email": "intruso@x.cl"}, content_type="application/json")
        self.assertEqual(res.status_code, 403)

    @override_settings(DEBUG=False, GOOGLE_CLIENT_ID="")
    def test_login_simulado_deshabilitado_en_produccion(self):
        res = self.client.post("/api/auth/google", {"email": "admin@denaserv.cl"}, content_type="application/json")
        self.assertEqual(res.status_code, 401)

    @override_settings(GOOGLE_CLIENT_ID="cid")
    def test_token_google_falso_rechazado(self):
        res = self.client.post("/api/auth/google", {"credential": "basura"}, content_type="application/json")
        self.assertEqual(res.status_code, 401)

    def test_catalogo_tipo_filter(self):
        res = self.client.get("/api/catalogo-tipos/?categoria=REVESTIMIENTO", **self._auth())
        self.assertEqual(res.status_code, 200)
        items = res.json()
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["nombre"], "Smart Panel 11.1mm")

    def test_cotizacion_and_hitos_creation(self):
        # Primero login para obtener token
        with override_settings(DEBUG=True, GOOGLE_CLIENT_ID=""):
          login_res = self.client.post(
            "/api/auth/google",
            {"email": "admin@denaserv.cl"},
            content_type="application/json"
        )
        token = login_res.json()["token"]
        auth_header = f"Bearer {token}"

        payload = {
            "cliente_nombre": "Juan Pérez",
            "cliente_telefono": "+56911223344",
            "direccion_terreno": "Camino El Olivar 45, Casablanca",
            "superficie_m2": 60.0,
            "distancia_flete_km": 30.0,
            "base_terreno_id": self.base.id,
            "revestimiento_id": self.revest.id,
            "costo_materiales": 5000000.0,
            "costo_mano_obra": 3000000.0,
            "costo_flete": 500000.0,
            "costo_total": 8500000.0,
            "estado": "BORRADOR"
        }

        res = self.client.post(
            "/api/cotizaciones/",
            payload,
            content_type="application/json",
            HTTP_AUTHORIZATION=auth_header
        )
        self.assertEqual(res.status_code, 200)
        cot_data = res.json()
        self.assertEqual(cot_data["cliente_nombre"], "Juan Pérez")
        self.assertEqual(cot_data["direccion_terreno"], "Camino El Olivar 45, Casablanca")

        # Verificar que se crearon los 3 hitos de pago
        hitos = HitoPago.objects.filter(cotizacion_id=cot_data["id"]).order_by("id")
        self.assertEqual(hitos.count(), 3)
        self.assertEqual(hitos[0].fase, "ANTICIPO_40")
        self.assertEqual(hitos[0].estado, "PENDIENTE")
        self.assertEqual(float(hitos[0].porcentaje), 40.0)

        # Verificar que se creó el registro de obra
        obra = ObraEjecucion.objects.filter(cotizacion_id=cot_data["id"]).first()
        self.assertIsNotNone(obra)
        self.assertEqual(float(obra.porcentaje_avance_real), 0.0)

        # Actualizar hito a PAGADO
        hito_id = hitos[0].id
        res_hito = self.client.patch(
            f"/api/hitos-pago/{hito_id}/",
            {"estado": "PAGADO"},
            content_type="application/json",
            HTTP_AUTHORIZATION=auth_header
        )
        self.assertEqual(res_hito.status_code, 200)
        hitos[0].refresh_from_db()
        self.assertEqual(hitos[0].estado, "PAGADO")
        self.assertIsNotNone(hitos[0].fecha_pago)


class UsuariosAutorizadosTests(TestCase):
    def setUp(self):
        self.u = Usuario.objects.create(rut="11.111.111-1", nombre_completo="Admin", email="admin@x.cl")
        self.h = {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(self.u)}"}
        self.nuevo = {"rut": "12.345.678-5", "nombre_completo": "Nuevo Usuario", "email": "Nuevo@X.cl"}

    def _post(self, d):
        return self.client.post("/api/usuarios/", d, content_type="application/json", **self.h)

    def test_crear_normaliza_y_permite_login(self):
        r = self._post(self.nuevo)
        self.assertEqual((r.status_code, r.json()["email"]), (200, "nuevo@x.cl"))
        self.assertEqual(Usuario.objects.get(email="nuevo@x.cl").rut, "12.345.678-5")

    def test_rechaza_run_invalido_y_duplicados(self):
        self.assertEqual(self._post({**self.nuevo, "rut": "12.345.678-9"}).status_code, 422)
        self._post(self.nuevo)
        self.assertEqual(self._post(self.nuevo).status_code, 400)

    def test_no_puede_desactivar_ni_eliminar_su_propio_acceso(self):
        r = self.client.put(f"/api/usuarios/{self.u.id}", {"rut": self.u.rut, "nombre_completo": "Admin", "email": self.u.email, "activo": False},
                            content_type="application/json", **self.h)
        self.assertEqual(r.status_code, 400)
        self.assertEqual(self.client.delete(f"/api/usuarios/{self.u.id}", **self.h).status_code, 400)


class SeguridadTests(TestCase):
    def setUp(self):
        cache.clear()
        self.u = Usuario.objects.create(rut="7-7", nombre_completo="Seg", email="seg@d.cl")
        self.h = {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(self.u)}"}

    def login(self, **extra):
        return self.client.post("/api/auth/google", {"email": "intruso@x.cl"}, content_type="application/json", **extra)

    def test_el_inicio_de_sesion_se_limita_por_ip(self):
        for _ in range(10):
            self.login()
        self.assertEqual(self.login().status_code, 429)                       # a la 11.ª en un minuto
        self.assertNotEqual(self.login(REMOTE_ADDR="10.9.9.9").status_code, 429)  # otra IP no se ve afectada

    def test_la_ip_informada_por_el_proxy_solo_vale_con_la_clave(self):
        with override_settings(PROXY_SECRET="clave-compartida"):
            for _ in range(10):
                self.login(HTTP_X_CLIENT_IP="1.1.1.1", HTTP_X_PROXY_SECRET="clave-compartida")
            self.assertEqual(self.login(HTTP_X_CLIENT_IP="1.1.1.1", HTTP_X_PROXY_SECRET="clave-compartida").status_code, 429)
            self.assertNotEqual(self.login(HTTP_X_CLIENT_IP="2.2.2.2", HTTP_X_PROXY_SECRET="clave-compartida").status_code, 429)   # otra IP real
            # sin la clave el encabezado se ignora: no se puede fingir otra IP ni cargar el límite a una ajena
            self.assertNotEqual(self.login(HTTP_X_CLIENT_IP="1.1.1.1", HTTP_X_PROXY_SECRET="mala").status_code, 429)

    def test_los_errores_internos_no_se_filtran(self):
        with mock.patch("core.api.proveedores.Proveedor.objects.create", side_effect=Exception('relation "proveedor" does not exist: SELECT * FROM x')):
            r = self.client.post("/api/proveedores/", {"rut_empresa": "76123456-0", "razon_social": "Maderas SpA"},
                                 content_type="application/json", **self.h)
        self.assertEqual(r.status_code, 400)
        self.assertNotIn("SELECT", r.json()["message"])
        self.assertNotIn("relation", r.json()["message"])

    def test_token_vencido_o_sin_expiracion_se_rechaza(self):
        vencido = jwt.encode({"user_id": self.u.id, "exp": datetime.now(tz.utc) - timedelta(minutes=1)}, settings.SECRET_KEY, algorithm="HS256")
        sin_exp = jwt.encode({"user_id": self.u.id}, settings.SECRET_KEY, algorithm="HS256")
        for token in (vencido, sin_exp):
            self.assertEqual(self.client.get("/api/auth/me", HTTP_AUTHORIZATION=f"Bearer {token}").status_code, 401)
        self.assertEqual(self.client.get("/api/auth/me", **self.h).status_code, 200)

    def test_la_documentacion_de_la_api_exige_sesion(self):
        self.assertEqual(self.client.get("/api/openapi.json").status_code, 401)

    def test_los_datos_se_pasan_como_parametros_no_como_sql(self):
        r = self.client.get("/api/catalogo-tipos/?categoria=' OR '1'='1&activo=true", **self.h)
        self.assertEqual((r.status_code, r.json()), (200, []))
        r = self.client.post("/api/proveedores/", {"rut_empresa": "76123456-0", "razon_social": "x'); DROP TABLE proveedor;--"},
                             content_type="application/json", **self.h)
        self.assertEqual(r.status_code, 200)
        self.assertTrue(Proveedor.objects.filter(razon_social__startswith="x'); DROP").exists())

    def test_imagen_de_portafolio_solo_acepta_http(self):
        r = self.client.post("/api/portafolio/", {"titulo": "Casa uno", "imagen_url": "javascript:alert(1)"},
                             content_type="application/json", **self.h)
        self.assertEqual(r.status_code, 422)


class LimiteDeRutaTests(TestCase):
    def test_el_limite_de_una_ruta_no_cuenta_las_demas_peticiones_del_usuario(self):
        cache.clear()
        u = Usuario.objects.create(rut="12345678-9", nombre_completo="A", email="a@d.cl", google_id="g1", activo=True)
        h = {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(u)}"}
        for _ in range(9):
            self.assertEqual(self.client.get("/api/cotizaciones/", **h).status_code, 200)
        with mock.patch("core.servicios.combustibles.actualizar", return_value=[]):
            codigos = [self.client.post("/api/combustibles/actualizar/", **h).status_code for _ in range(7)]
        self.assertEqual(codigos, [200] * 6 + [429])   # «6/m» cuenta solo sus propias llamadas


class RolesYAuditoriaTests(TestCase):
    def setUp(self):
        self.admin = Usuario.objects.create(rut="11111111-1", nombre_completo="Ana Admin", email="admin@d.cl", rol="ADMIN")
        self.oper = Usuario.objects.create(rut="22222222-2", nombre_completo="Omar Operador", email="oper@d.cl", rol="OPERADOR")
        self.ha = {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(self.admin)}"}
        self.ho = {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(self.oper)}"}
        self.c = Client()

    def enviar(self, metodo, ruta, cuerpo=None, h=None):
        return getattr(self.c, metodo)(ruta, cuerpo, content_type="application/json", **(h or self.ho)) if cuerpo is not None \
            else getattr(self.c, metodo)(ruta, **(h or self.ho))

    @override_settings(DEBUG=True, GOOGLE_CLIENT_ID="")
    def test_ingresos_y_rechazos_quedan_en_la_auditoria(self):
        self.assertEqual(self.c.post("/api/auth/google", {"email": "intruso@x.cl"}, content_type="application/json").status_code, 403)
        self.assertEqual(self.c.post("/api/auth/google", {"email": "oper@d.cl"}, content_type="application/json").status_code, 200)
        rechazo = RegistroAuditoria.objects.get(accion="RECHAZO")
        self.assertEqual((rechazo.usuario, rechazo.usuario_nombre, rechazo.entidad), (None, "intruso@x.cl", "Sesion"))
        self.assertIn("Correo no autorizado.", rechazo.detalle)
        ingreso = RegistroAuditoria.objects.get(accion="INGRESO")
        self.assertEqual((ingreso.usuario, ingreso.entidad_id), (self.oper, self.oper.id))

    def test_cambio_de_rol_y_acceso_guarda_antes_y_despues(self):
        datos = {"rut": self.oper.rut, "nombre_completo": self.oper.nombre_completo, "email": self.oper.email,
                 "activo": False, "rol": "ADMIN"}
        self.assertEqual(self.enviar("put", f"/api/usuarios/{self.oper.id}", datos, self.ha).status_code, 200)
        reg = RegistroAuditoria.objects.get(entidad="Usuario", accion="MODIFICAR")
        self.assertIn("Rol: OPERADOR → ADMIN", reg.detalle)
        self.assertIn("Acceso: activo → inactivo", reg.detalle)
        # guardar sin cambios no deja un registro vacío
        self.assertEqual(self.enviar("put", f"/api/usuarios/{self.oper.id}", datos, self.ha).status_code, 200)
        self.assertEqual(RegistroAuditoria.objects.filter(entidad="Usuario").count(), 1)

    def test_sincronizacion_de_precios_queda_registrada(self):
        resultado = {"revisados": 3, "actualizados": 1, "sin_cambio": 2, "errores": [], "a_revisar": []}
        precios.ejecutar_actualizacion(tarea=lambda: resultado, usuario=self.oper)  # lo que corre el hilo
        reg = RegistroAuditoria.objects.get(accion="ACTUALIZAR", usuario=self.oper)
        self.assertEqual(reg.entidad, "Precios")
        self.assertIn("Revisados 3: 1 con precio nuevo", reg.detalle)

    def test_operador_no_gestiona_usuarios_ni_proveedores(self):
        datos = {"rut": "12345678-5", "nombre_completo": "Nuevo Usuario", "email": "n@d.cl"}
        for metodo, ruta, cuerpo in [("get", "/api/usuarios/", None), ("post", "/api/usuarios/", datos),
                                     ("delete", f"/api/usuarios/{self.admin.id}", None),
                                     ("post", "/api/proveedores/", {"rut_empresa": "76.086.428-5", "razon_social": "Prov"}),
                                     ("delete", "/api/proveedores/1", None), ("post", "/api/catalogo-tipos/", {"nombre": "x"}),
                                     ("put", "/api/catalogo-tipos/1", {"nombre": "x"}), ("delete", "/api/portafolio/1/", None)]:
            r = self.enviar(metodo, ruta, cuerpo)
            self.assertEqual(r.status_code, 403, ruta)
            self.assertIn("Operador", r.json()["message"])

    def test_operador_ve_proveedores_y_materiales_y_actualiza_precios(self):
        self.assertEqual(self.enviar("get", "/api/proveedores/").status_code, 200)
        self.assertEqual(self.enviar("get", "/api/insumos/").status_code, 200)

    def test_admin_si_gestiona_usuarios(self):
        r = self.enviar("post", "/api/usuarios/", {"rut": "12345678-5", "nombre_completo": "Nuevo Usuario", "email": "n@d.cl"}, self.ha)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["rol"], "OPERADOR")  # sin indicar rol, el nuevo usuario es Operador

    def test_rol_invalido_y_no_quitarse_admin(self):
        base = {"rut": "11111111-1", "nombre_completo": "Ana Admin", "email": "admin@d.cl"}
        self.assertEqual(self.enviar("put", f"/api/usuarios/{self.admin.id}", {**base, "rol": "JEFE"}, self.ha).status_code, 422)
        r = self.enviar("put", f"/api/usuarios/{self.admin.id}", {**base, "rol": "OPERADOR"}, self.ha)
        self.assertEqual(r.status_code, 400)

    def test_operador_solo_oculta_proyectos_del_portafolio(self):
        p = PortafolioProyecto.objects.create(titulo="Casa Uno", descripcion="d", ubicacion_comuna="Los Ángeles", publicado=True)
        r = self.enviar("patch", f"/api/portafolio/{p.id}/", {"titulo": "Otro título"})
        self.assertEqual(r.status_code, 403)
        r = self.enviar("patch", f"/api/portafolio/{p.id}/", {"publicado": False})
        self.assertEqual(r.status_code, 200)
        self.assertFalse(PortafolioProyecto.objects.get(id=p.id).publicado)

    def test_auditoria_registra_quien_hizo_cada_cambio(self):
        self.enviar("post", "/api/proveedores/", {"rut_empresa": "76.086.428-5", "razon_social": "Proveedor Uno"}, self.ha)
        reg = RegistroAuditoria.objects.get(entidad="Proveedor", accion="CREAR")
        self.assertEqual((reg.usuario_id, reg.usuario_nombre), (self.admin.id, "Ana Admin"))
        Proveedor.objects.get().delete()                                        # fuera de una petición: no se registra
        self.assertFalse(RegistroAuditoria.objects.filter(accion="ELIMINAR").exists())

    def test_auditoria_solo_para_admin(self):
        self.assertEqual(self.enviar("get", "/api/auditoria/").status_code, 403)
        self.assertEqual(self.enviar("get", "/api/auditoria/?entidad=Proveedor", h=self.ha).status_code, 200)

    def test_swagger_solo_para_admin(self):
        self.assertEqual(self.c.get("/api/docs").status_code, 401)
        self.assertEqual(self.c.get("/api/openapi.json", **self.ho).status_code, 403)
        self.assertEqual(self.c.get("/api/openapi.json", **self.ha).status_code, 200)


class FichaPublicaPrivacidadTests(TestCase):
    def test_la_ficha_publica_no_expone_notas_ni_empleados_ni_comprobantes(self):
        cache.clear()
        u = Usuario.objects.create(rut="12345678-9", nombre_completo="Empleada Secreta", email="e@d.cl", google_id="g1", activo=True)
        h = {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(u)}"}
        cot = Cotizacion.objects.create(codigo_cotizacion="COT-PUB", cliente_nombre="Ana", direccion_terreno="Calle 1234", superficie_m2=50, costo_total=1000, usuario=u)
        hito = HitoPago.objects.create(cotizacion=cot, fase="ANTICIPO_40", porcentaje=40, monto_pago=400)
        r = self.client.post(f"/api/hitos-pago/{hito.id}/registros/", {"monto": 100, "metodo": "TRANSFERENCIA", "nota": "NOTA-INTERNA", "comprobante_nombre": "COMPROBANTE-SECRETO.pdf"},
                             content_type="application/json", **h)
        self.assertEqual(r.status_code, 200)
        pub = self.client.get(f"/api/cotizaciones/public/{cot.token_publico}")
        self.assertEqual(pub.status_code, 200)
        cuerpo = pub.content.decode()
        for secreto in ("NOTA-INTERNA", "Empleada Secreta", "COMPROBANTE-SECRETO", "registros", "comprobante_ref"):
            self.assertNotIn(secreto, cuerpo)
        hito_pub = pub.json()["hitos_pago"][0]
        self.assertEqual((hito_pub["fase"], hito_pub["monto_abonado"], hito_pub["estado"]), ("ANTICIPO_40", 100, "ABONADO"))   # lo que el cliente sí necesita
        interno = self.client.get(f"/api/cotizaciones/{cot.id}/", **h).json()["hitos_pago"][0]
        self.assertEqual(interno["registros"][0]["nota"], "NOTA-INTERNA")   # el panel interno sigue viéndolo todo


@override_settings(SECURE_SSL_REDIRECT=True, SECURE_REDIRECT_EXEMPT=[r"^api/$"])
class RedireccionHttpsTests(TestCase):
    """Producción: http se redirige a https, salvo el chequeo de salud de Render (llega sin la cabecera del proxy)."""

    def test_http_redirige_y_https_no(self):
        r = Client().get("/api/portafolio/")
        self.assertEqual(r.status_code, 301)
        self.assertTrue(r["Location"].startswith("https://"))
        self.assertEqual(Client().get("/api/portafolio/", HTTP_X_FORWARDED_PROTO="https").status_code, 200)

    def test_chequeo_de_salud_no_se_redirige(self):
        self.assertEqual(Client().get("/api/").status_code, 200)


class AuditoriaPorFechaTests(TestCase):
    def test_filtra_por_dias_completos_en_hora_de_chile(self):
        admin = Usuario.objects.create(rut="5-5", nombre_completo="Admin", email="admin5@d.cl", rol="ADMIN")
        h = {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(admin)}"}
        for detalle, fecha in (("antes", datetime(2026, 12, 10, 2, 30, tzinfo=tz.utc)),     # 9-12 a las 23:30 en Chile (UTC-3 en verano)
                               ("dia", datetime(2026, 12, 10, 4, 30, tzinfo=tz.utc)),       # 10-12 a las 01:30 en Chile
                               ("despues", datetime(2026, 12, 11, 3, 30, tzinfo=tz.utc))):  # 11-12 a las 00:30 en Chile
            r = RegistroAuditoria.objects.create(usuario_nombre="X", accion="CREAR", entidad="Proveedor", entidad_id=1, detalle=detalle)
            RegistroAuditoria.objects.filter(id=r.id).update(fecha=fecha)
        dia = self.client.get("/api/auditoria/?fecha_desde=2026-12-10&fecha_hasta=2026-12-10", **h).json()
        self.assertEqual([f["detalle"] for f in dia], ["dia"])
        desde = self.client.get("/api/auditoria/?fecha_desde=2026-12-10", **h).json()
        self.assertEqual({f["detalle"] for f in desde}, {"dia", "despues"})
