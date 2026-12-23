"""Tablas de la base de datos."""
import uuid
from datetime import date, timedelta

from django.db import models
from django.utils import timezone

from .dominio.reglas import DIAS_VIGENCIA_COTIZACION


class Usuario(models.Model):
    """Persona que entra al panel (con su cuenta de Google)."""
    rut = models.CharField(max_length=12, unique=True)
    nombre_completo = models.CharField(max_length=150)
    email = models.EmailField(max_length=150, unique=True)
    google_id = models.CharField(max_length=255, null=True, blank=True)
    activo = models.BooleanField(default=True)
    # Admin: todo.
    rol = models.CharField(max_length=10, choices=[('ADMIN', 'Admin'), ('OPERADOR', 'Operador')], default='ADMIN')

    class Meta:
        db_table = 'usuario'
        constraints = [models.CheckConstraint(condition=models.Q(rol__in=['ADMIN', 'OPERADOR']), name='ck_usuario_rol')]
        verbose_name = 'Usuario'
        verbose_name_plural = 'Usuarios'

    def __str__(self):
        return f"{self.nombre_completo} ({self.email})"


class Proveedor(models.Model):
    """Empresa que vende materiales."""
    rut_empresa = models.CharField(max_length=12, unique=True)
    razon_social = models.CharField(max_length=150)
    contacto_nombre = models.CharField(max_length=100, null=True, blank=True)
    telefono = models.CharField(max_length=20, null=True, blank=True)
    email = models.EmailField(max_length=150, null=True, blank=True)
    activo = models.BooleanField(default=True)

    class Meta:
        db_table = 'proveedor'
        verbose_name = 'Proveedor'
        verbose_name_plural = 'Proveedores'

    def __str__(self):
        return self.razon_social


class CatalogoTipo(models.Model):
    """Material o ítem del catálogo (revestimientos, bases, insumos…), con su precio y de dónde se lee."""
    categoria = models.CharField(max_length=50)  # Ej: 'REVESTIMIENTO', 'BASE_TERRENO', 'TABIQUERIA'
    nombre = models.CharField(max_length=150)
    descripcion = models.TextField(null=True, blank=True)
    unidad_medida = models.CharField(max_length=20)
    precio_base_unitario = models.DecimalField(max_digits=18, decimal_places=2, default=0.00)
    proveedor = models.ForeignKey(
        Proveedor,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='catalogos'
    )
    # Solo insumos: etapa constructiva ('ETAPA_1'/'ETAPA_2') y cantidad por m² de casa.
    # Fuente de precio: URL exacta de la ficha del producto en la tienda (mapeo 1 a 1, sin buscadores).
    fuente_url = models.CharField(max_length=500, blank=True, default='')
    precio_actualizado_en = models.DateTimeField(null=True, blank=True)
    # >0: la tienda vende por unidad (plancha/tira) y precio_base_unitario se expresa por m² = precio unidad / m2_por_unidad.
    m2_por_unidad = models.DecimalField(max_digits=10, decimal_places=4, default=0)
    # Registro de la última lectura de la ficha: precio de lista = lo que cobra hoy la tienda (con su oferta, si hay;
    # por unidad de venta) y precio_normal = su precio tachado cuando tiene oferta (null = sin oferta).
    precio_lista = models.DecimalField(max_digits=18, decimal_places=2, null=True, blank=True)
    precio_normal = models.DecimalField(max_digits=18, decimal_places=2, null=True, blank=True)
    descuento_pct = models.DecimalField(max_digits=5, decimal_places=2, default=0)
    costo_neto = models.DecimalField(max_digits=18, decimal_places=2, null=True, blank=True)
    sku = models.CharField(max_length=80, blank=True, default='')            # código del producto en la tienda
    nombre_tienda = models.CharField(max_length=250, blank=True, default='')  # nombre que muestra la ficha
    verificado = models.BooleanField(default=False)  # alguien confirmó que la ficha es el producto que se necesita
    ultimo_error = models.CharField(max_length=300, blank=True, default='')  # por qué falló la última lectura
    etapa_obra = models.CharField(max_length=50, blank=True, default='')
    rendimiento_m2 = models.DecimalField(max_digits=10, decimal_places=4, default=0)
    # Mano de obra por m² instalado que se paga a cada trabajador por este material (0 = no paga mano de obra aparte).
    mano_obra_m2 = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    activo = models.BooleanField(default=True)
    # La lectura lo desactivó por estar agotado; se reactiva solo cuando vuelve a tener stock.
    sin_stock = models.BooleanField(default=False)

    class Meta:
        db_table = 'catalogo_tipo'
        constraints = [
            models.CheckConstraint(condition=models.Q(precio_base_unitario__gte=0), name='ck_catalogo_precio_no_negativo'),
            models.CheckConstraint(condition=models.Q(descuento_pct__gte=0, descuento_pct__lte=100), name='ck_catalogo_descuento_0_100'),
        ]
        indexes = [models.Index(fields=['categoria', 'activo'], name='ix_catalogo_categoria_activo')]
        verbose_name = 'Catálogo Tipo'
        verbose_name_plural = 'Catálogos Tipos'

    def __str__(self):
        return f"[{self.categoria}] {self.nombre}"


class Cotizacion(models.Model):
    """Presupuesto de una casa o radier para un cliente."""
    codigo_cotizacion = models.CharField(max_length=50, unique=True)
    # Llave aleatoria de la ficha pública del cliente (el folio es visible y adivinable, esta no).
    token_publico = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    cliente_nombre = models.CharField(max_length=150)
    cliente_telefono = models.CharField(max_length=20, null=True, blank=True)
    cliente_rut = models.CharField(max_length=12, null=True, blank=True)
    direccion_terreno = models.CharField(max_length=255)
    superficie_m2 = models.DecimalField(max_digits=10, decimal_places=2)
    distancia_flete_km = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)
    base_terreno = models.ForeignKey(
        CatalogoTipo,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='cotizaciones_base'
    )
    revestimiento = models.ForeignKey(
        CatalogoTipo,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='cotizaciones_revestimiento'
    )
    costo_materiales = models.DecimalField(max_digits=18, decimal_places=2, default=0.00)
    costo_mano_obra = models.DecimalField(max_digits=18, decimal_places=2, default=0.00)
    costo_flete = models.DecimalField(max_digits=18, decimal_places=2, default=0.00)
    costo_total = models.DecimalField(max_digits=18, decimal_places=2, default=0.00)
    estado = models.CharField(max_length=50, default='BORRADOR')  # 'BORRADOR', 'ACEPTADA', 'FINALIZADA'
    tipo_proyecto = models.CharField(max_length=20, default='CASA')  # 'CASA' | 'SOLO_RADIER'
    # Parámetros con los que se calculó el precio (permiten reajustarlo después de emitida la cotización).
    ganancia_m2 = models.DecimalField(max_digits=12, decimal_places=2, default=30000)
    m2_vigas_vista = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    radier_m2 = models.DecimalField(max_digits=12, decimal_places=2, default=37500)
    ajuste_monto = models.DecimalField(max_digits=18, decimal_places=2, default=0)  # ajuste manual al total (+/-)
    # IVA (%) vigente al emitirla: desglosa neto e IVA del total; cambiar la tarifa no altera las ya emitidas.
    iva_pct = models.DecimalField(max_digits=5, decimal_places=2, default=19)
    # Relleno de estabilizado: se define tras la visita al terreno ('' = aún sin visita).
    nivelacion_modalidad = models.CharField(max_length=10, blank=True, default='')  # 'CLIENTE' | 'EMPRESA'
    nivelacion_m3 = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    costo_nivelacion = models.DecimalField(max_digits=18, decimal_places=2, default=0)
    costo_arriendos = models.DecimalField(max_digits=18, decimal_places=2, default=0)  # equipos arrendados (ver ArriendoCotizacion)
    # True = el valor sale de la lista (materiales + maestros) y no de tarifas por m²; las cotizaciones antiguas son False.
    modo_lista = models.BooleanField(default=False)
    # Cotizaciones nuevas: mano de obra por tarifa por m² x trabajadores y traslado por combustible (ver
    # calculo._por_tarifas).
    modo_tarifas = models.BooleanField(default=False)
    n_trabajadores = models.PositiveSmallIntegerField(default=0)
    dias_obra = models.PositiveSmallIntegerField(default=0)  # días de construcción, sin los 4 de fabricación del radier
    lleva_radier = models.BooleanField(default=False)  # la casa lleva radier o base: suma 4 días y su mano de obra
    tarifa_radier_m2 = models.DecimalField(max_digits=12, decimal_places=2, default=35000)  # 35.000 o 38.000 por trabajador
    precio_litro = models.DecimalField(max_digits=10, decimal_places=2, default=1650)  # precio de la bencina
    # Tarifas del cálculo que se cambiaron solo en esta cotización ({clave: valor}, ver calculo.TARIFAS_POR_COTIZACION).
    tarifas_personalizadas = models.JSONField(default=dict, blank=True)
    fecha_creacion = models.DateTimeField(default=timezone.now)
    # Una cotización sin primer pago se elimina sola al vencer (ver core/servicios/vigencia.py).
    vence_el = models.DateTimeField(null=True, blank=True, db_index=True)
    usuario = models.ForeignKey(
        Usuario,
        on_delete=models.PROTECT,
        related_name='cotizaciones'
    )

    def save(self, *args, **kwargs):
        # Al crearla le fija la fecha de vencimiento.
        if self._state.adding and self.vence_el is None:
            self.vence_el = self.fecha_creacion + timedelta(days=DIAS_VIGENCIA_COTIZACION)
        super().save(*args, **kwargs)

    def contrato_notarial_existe(self):
        return ContratoNotarial.objects.filter(cotizacion_id=self.pk).exists()

    class Meta:
        db_table = 'cotizacion'
        constraints = [
            models.CheckConstraint(condition=models.Q(superficie_m2__gt=0), name='ck_cotizacion_superficie_positiva'),
            models.CheckConstraint(condition=models.Q(distancia_flete_km__gte=0), name='ck_cotizacion_distancia_no_negativa'),
            models.CheckConstraint(condition=models.Q(costo_total__gte=0, costo_materiales__gte=0, costo_mano_obra__gte=0, costo_flete__gte=0, costo_nivelacion__gte=0, costo_arriendos__gte=0),
                                   name='ck_cotizacion_costos_no_negativos'),
            models.CheckConstraint(condition=models.Q(estado__in=['BORRADOR', 'ACEPTADA', 'FINALIZADA']), name='ck_cotizacion_estado'),
            models.CheckConstraint(condition=models.Q(tipo_proyecto__in=['CASA', 'SOLO_RADIER']), name='ck_cotizacion_tipo'),
        ]
        # Los listados y el dashboard filtran por estado y por fecha de creación.
        indexes = [models.Index(fields=['estado', 'fecha_creacion'], name='ix_cotizacion_estado_fecha')]
        verbose_name = 'Cotización'
        verbose_name_plural = 'Cotizaciones'

    def __str__(self):
        return f"{self.codigo_cotizacion} - {self.cliente_nombre}"


class DetalleCotizacionInsumo(models.Model):
    """Material de una cotización con su cantidad y costo."""
    cotizacion = models.ForeignKey(
        Cotizacion,
        on_delete=models.CASCADE,
        related_name='detalles_insumo'
    )
    catalogo_tipo = models.ForeignKey(
        CatalogoTipo,
        on_delete=models.PROTECT,
        related_name='detalles_cotizacion'
    )
    etapa_obra = models.CharField(max_length=50)
    cantidad_calculada = models.DecimalField(max_digits=10, decimal_places=2)
    subtotal_costo = models.DecimalField(max_digits=18, decimal_places=2)
    # True = material que se agregó a mano a la cotización (suma al valor); False = desglose automático para compras.
    es_adicional = models.BooleanField(default=False)
    # Mano de obra por m² instalado que se cobró en ESTA cotización por este material (0 = sin instalación).
    mano_obra_m2 = models.DecimalField(max_digits=12, decimal_places=2, default=0)

    class Meta:
        db_table = 'detalle_cotizacion_insumo'
        constraints = [models.CheckConstraint(condition=models.Q(cantidad_calculada__gte=0), name='ck_detalle_cantidad_no_negativa')]
        verbose_name = 'Detalle Cotización Insumo'
        verbose_name_plural = 'Detalles Cotización Insumo'

    def __str__(self):
        return f"{self.cotizacion.codigo_cotizacion} - {self.catalogo_tipo.nombre} ({self.etapa_obra})"


class ManoObraLinea(models.Model):
    """Trabajadores de la obra: una línea por cada monto distinto que se paga."""
    cotizacion = models.ForeignKey(Cotizacion, on_delete=models.CASCADE, related_name='mano_obra')
    cantidad = models.PositiveSmallIntegerField(default=1)  # trabajadores que cobran este mismo monto
    cobro = models.DecimalField(max_digits=18, decimal_places=2)  # lo que cobra cada uno por toda la obra

    class Meta:
        db_table = 'mano_obra_linea'
        ordering = ['id']


class HitoPago(models.Model):
    """Cuota del cronograma de pagos (anticipo, avance, entrega)."""
    cotizacion = models.ForeignKey(
        Cotizacion,
        on_delete=models.CASCADE,
        related_name='hitos_pago'
    )
    fase = models.CharField(max_length=50)  # Ej: 'ANTICIPO_40', 'AVANCE_30'
    porcentaje = models.DecimalField(max_digits=5, decimal_places=2)
    monto_pago = models.DecimalField(max_digits=18, decimal_places=2)
    estado = models.CharField(max_length=50, default='PENDIENTE')  # 'PENDIENTE', 'ABONADO' (pago parcial), 'PAGADO'
    monto_abonado = models.DecimalField(max_digits=18, decimal_places=2, default=0)  # lo recibido hasta ahora
    fecha_pago = models.DateField(null=True, blank=True)
    comprobante_ref = models.CharField(max_length=255, null=True, blank=True)

    class Meta:
        db_table = 'hito_pago'
        constraints = [
            models.CheckConstraint(condition=models.Q(porcentaje__gte=0, porcentaje__lte=100), name='ck_hito_porcentaje_0_100'),
            models.CheckConstraint(condition=models.Q(monto_pago__gte=0, monto_abonado__gte=0), name='ck_hito_montos_no_negativos'),
            models.CheckConstraint(condition=models.Q(estado__in=['PENDIENTE', 'ABONADO', 'PAGADO']), name='ck_hito_estado'),
        ]
        ordering = ['id']  # orden fijo del cronograma: anticipo, avance, entrega (sin esto, la base los devuelve en cualquier orden)
        verbose_name = 'Hito de Pago'
        verbose_name_plural = 'Hitos de Pago'

    @property
    def monto_pendiente(self):
        return max(self.monto_pago - self.monto_abonado, 0)

    def __str__(self):
        return f"{self.cotizacion.codigo_cotizacion} - {self.fase} ({self.estado})"


class ObraEjecucion(models.Model):
    """Avance real de la obra una vez que el proyecto pasa a ejecución."""
    cotizacion = models.ForeignKey(
        Cotizacion,
        on_delete=models.CASCADE,
        related_name='obras_ejecucion'
    )
    porcentaje_avance_real = models.DecimalField(max_digits=5, decimal_places=2, default=0.00)
    fecha_ultima_actualizacion = models.DateField(null=True, blank=True)
    observaciones = models.TextField(null=True, blank=True)

    class Meta:
        db_table = 'obra_ejecucion'
        constraints = [models.CheckConstraint(condition=models.Q(porcentaje_avance_real__gte=0, porcentaje_avance_real__lte=100), name='ck_obra_avance_0_100')]
        verbose_name = 'Obra en Ejecución'
        verbose_name_plural = 'Obras en Ejecución'

    def __str__(self):
        return f"Obra {self.cotizacion.codigo_cotizacion} - Avance: {self.porcentaje_avance_real}%"


class PortafolioProyecto(models.Model):
    """Obra que se muestra en el portafolio de la página pública."""
    titulo = models.CharField(max_length=150)
    descripcion = models.TextField(null=True, blank=True)
    ubicacion_comuna = models.CharField(max_length=100, null=True, blank=True)
    imagen_url = models.CharField(max_length=500, null=True, blank=True)
    publicado = models.BooleanField(default=True)
    # Viñeta que se muestra sobre las fotos en la página pública ('' = sin viñeta).
    etiqueta = models.CharField(max_length=20, blank=True, default='')  # NUEVO | DESTACADO | ENTREGADO | EN_CONSTRUCCION
    cotizacion = models.ForeignKey(
        Cotizacion,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='proyectos_portafolio'
    )

    class Meta:
        db_table = 'portafolio_proyecto'
        verbose_name = 'Proyecto de Portafolio'
        verbose_name_plural = 'Proyectos de Portafolio'

    def __str__(self):
        return self.titulo


class PortafolioImagen(models.Model):
    """Foto de una obra del portafolio."""
    proyecto = models.ForeignKey(PortafolioProyecto, on_delete=models.CASCADE, related_name='imagenes')
    contenido = models.BinaryField()
    tipo_mime = models.CharField(max_length=30, default='image/jpeg')
    orden = models.PositiveSmallIntegerField(default=0)

    class Meta:
        db_table = 'portafolio_imagen'
        ordering = ['orden', 'id']


class CasaCatalogo(models.Model):
    """Casa prediseñada del catálogo público (se edita desde el panel, en Portafolio)."""
    nombre = models.CharField(max_length=100)
    etiqueta = models.CharField(max_length=30, blank=True, default='')  # viñeta libre sobre la imagen: «Más consultado»…
    m2 = models.PositiveIntegerField(default=0)
    dormitorios = models.PositiveSmallIntegerField(default=0)
    banos = models.PositiveSmallIntegerField(default=0)
    resumen = models.TextField(max_length=600, blank=True, default='')
    ideal = models.CharField(max_length=200, blank=True, default='')
    incluye = models.TextField(blank=True, default='')  # una característica por línea
    personalizado = models.BooleanField(default=False)  # tarjeta «a medida» (sin m² ni dormitorios)
    publicado = models.BooleanField(default=True)
    orden = models.PositiveSmallIntegerField(default=0)

    class Meta:
        db_table = 'casa_catalogo'
        ordering = ['orden', 'id']

    def __str__(self):
        return self.nombre


class CasaCatalogoImagen(models.Model):
    """Foto de una casa del catálogo."""
    casa = models.ForeignKey(CasaCatalogo, on_delete=models.CASCADE, related_name='imagenes')
    contenido = models.BinaryField()
    tipo_mime = models.CharField(max_length=30, default='image/jpeg')
    orden = models.PositiveSmallIntegerField(default=0)

    class Meta:
        db_table = 'casa_catalogo_imagen'
        ordering = ['orden', 'id']


class BitacoraAvance(models.Model):
    """Registro de avance de la obra: % alcanzado, comentario y fotos opcionales."""
    cotizacion = models.ForeignKey(Cotizacion, on_delete=models.CASCADE, related_name='bitacoras')
    porcentaje = models.DecimalField(max_digits=5, decimal_places=2)
    comentario = models.TextField(max_length=1000)
    fecha = models.DateTimeField(default=timezone.now)
    usuario = models.ForeignKey(Usuario, on_delete=models.SET_NULL, null=True, blank=True, related_name='bitacoras')

    class Meta:
        db_table = 'bitacora_avance'
        constraints = [models.CheckConstraint(condition=models.Q(porcentaje__gte=0, porcentaje__lte=100), name='ck_bitacora_porcentaje_0_100')]
        ordering = ['-fecha', '-id']


class BitacoraFoto(models.Model):
    """Foto de un registro de la bitácora."""
    bitacora = models.ForeignKey(BitacoraAvance, on_delete=models.CASCADE, related_name='fotos')
    contenido = models.BinaryField()
    tipo_mime = models.CharField(max_length=30, default='image/jpeg')

    class Meta:
        db_table = 'bitacora_foto'
        ordering = ['id']


# Formas de pago que acepta el libro de pagos
METODOS_PAGO = [
    ("EFECTIVO", "Efectivo"), ("TRANSFERENCIA", "Transferencia"), ("CHEQUE", "Cheque"),
    ("DEBITO", "Tarjeta de débito"), ("CREDITO", "Tarjeta de crédito"), ("OTRO", "Otro"),
]


class DetalleRegistro(models.Model):
    """Libro de pagos: cada abono a un hito es una fila."""
    hito = models.ForeignKey(HitoPago, on_delete=models.CASCADE, related_name='registros')
    monto = models.DecimalField(max_digits=18, decimal_places=2)
    metodo = models.CharField(max_length=20, choices=METODOS_PAGO, default='OTRO')
    fecha = models.DateField(default=date.today)
    nota = models.CharField(max_length=200, blank=True, default='')
    comprobante = models.BinaryField(null=True, blank=True)  # imagen o PDF del comprobante (opcional)
    comprobante_mime = models.CharField(max_length=30, blank=True, default='')
    comprobante_nombre = models.CharField(max_length=150, blank=True, default='')
    usuario = models.ForeignKey(Usuario, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    fecha_registro = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = 'detalle_registros'
        constraints = [models.CheckConstraint(condition=models.Q(monto__gt=0), name='ck_registro_monto_positivo')]
        indexes = [models.Index(fields=['fecha'], name='ix_registro_fecha')]
        ordering = ['fecha', 'id']


class PrecioCombustible(models.Model):
    """Último precio del combustible leído de la CNE (93, 95, 97, DIESEL)."""
    tipo = models.CharField(max_length=10, unique=True)
    precio = models.DecimalField(max_digits=10, decimal_places=2)  # $ por litro
    zona = models.CharField(max_length=50, blank=True, default='')
    fuente = models.CharField(max_length=100, blank=True, default='')
    manual = models.BooleanField(default=False)  # fijado por la empresa: la consulta a la CNE no lo reemplaza
    actualizado_en = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = 'precio_combustible'


class TrasladoCotizacion(models.Model):
    """Traslado de una cotización (maestros, materiales, flete…) con su combustible, días y el precio del litro al
    cotizar, que queda fijo aunque el combustible cambie después."""
    cotizacion = models.ForeignKey(Cotizacion, on_delete=models.CASCADE, related_name='traslados')
    tipo = models.CharField(max_length=10)  # MAESTROS | MATERIALES | FLETE | CAMION | CEMENTO
    combustible = models.CharField(max_length=10)  # 93 | 95 | 97 | DIESEL ('' en CAMION)
    dias = models.PositiveIntegerField(default=0)
    precio_litro = models.DecimalField(max_digits=10, decimal_places=2)

    class Meta:
        db_table = 'traslado_cotizacion'
        constraints = [models.UniqueConstraint(fields=['cotizacion', 'tipo'], name='un_traslado_por_tipo')]
        ordering = ['id']


class TipoArriendo(models.Model):
    """Equipo que se arrienda para las obras (compactadora, andamios…) con su valor por día por defecto."""
    nombre = models.CharField(max_length=80, unique=True)
    precio_dia = models.DecimalField(max_digits=12, decimal_places=2)
    activo = models.BooleanField(default=True)  # se desactiva en vez de borrarse: las cotizaciones guardadas lo nombran

    class Meta:
        db_table = 'tipo_arriendo'
        ordering = ['nombre']
        constraints = [models.CheckConstraint(condition=models.Q(precio_dia__gte=0), name='ck_tipo_arriendo_precio_no_negativo')]


class ArriendoCotizacion(models.Model):
    """Arriendo de una cotización con el valor por día con que se cotizó (queda fijo aunque cambie el del tipo)."""
    cotizacion = models.ForeignKey(Cotizacion, on_delete=models.CASCADE, related_name='arriendos')
    tipo = models.ForeignKey(TipoArriendo, on_delete=models.PROTECT, related_name='+')
    cantidad = models.PositiveIntegerField(default=1)
    dias = models.PositiveIntegerField(default=1)
    precio_dia = models.DecimalField(max_digits=12, decimal_places=2)

    class Meta:
        db_table = 'arriendo_cotizacion'
        ordering = ['id']
        constraints = [models.CheckConstraint(condition=models.Q(precio_dia__gte=0), name='ck_arriendo_precio_no_negativo')]


class Tarifa(models.Model):
    """Tarifa del cálculo que la empresa cambió desde la web."""
    clave = models.CharField(max_length=50, unique=True)
    valor = models.DecimalField(max_digits=14, decimal_places=2)
    actualizado_en = models.DateTimeField(default=timezone.now)
    usuario = models.ForeignKey(Usuario, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')

    class Meta:
        db_table = 'tarifa'
        constraints = [models.CheckConstraint(condition=models.Q(valor__gte=0), name='ck_tarifa_valor_no_negativo')]


class PermisoOperador(models.Model):
    """Permiso del rol Operador que el Admin activa o desactiva (lista y valores por defecto en core/seguridad/permisos.py)."""
    clave = models.CharField(max_length=50, unique=True)
    permitido = models.BooleanField()
    actualizado_en = models.DateTimeField(default=timezone.now)
    usuario = models.ForeignKey(Usuario, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')

    class Meta:
        db_table = 'permiso_operador'

    def __str__(self):
        return f"{self.clave}: {'sí' if self.permitido else 'no'}"


class ContratoNotarial(models.Model):
    """PDF del contrato notarial del proyecto (opcional)."""
    cotizacion = models.OneToOneField(Cotizacion, on_delete=models.CASCADE, related_name='contrato_notarial')
    nombre_archivo = models.CharField(max_length=150, default='contrato.pdf')
    contenido = models.BinaryField()
    fecha_subida = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = 'contrato_notarial'


class CambioCotizacion(models.Model):
    """Historial de reajustes del total de una cotización."""
    cotizacion = models.ForeignKey(Cotizacion, on_delete=models.CASCADE, related_name='cambios')
    usuario = models.ForeignKey(Usuario, on_delete=models.PROTECT, related_name='cambios_cotizacion')
    fecha = models.DateTimeField(default=timezone.now)
    total_anterior = models.DecimalField(max_digits=18, decimal_places=2)
    total_nuevo = models.DecimalField(max_digits=18, decimal_places=2)
    motivo = models.CharField(max_length=255, blank=True, default='')

    class Meta:
        db_table = 'cambio_cotizacion'
        ordering = ['-fecha']


class RegistroAuditoria(models.Model):
    """Quién creó, modificó o eliminó qué y cuándo."""
    usuario = models.ForeignKey(Usuario, on_delete=models.SET_NULL, null=True, related_name='auditoria')
    usuario_nombre = models.CharField(max_length=150)  # copia: el registro se entiende aunque el usuario se elimine
    accion = models.CharField(max_length=10, choices=[
        ('CREAR', 'Crear'), ('MODIFICAR', 'Modificar'), ('ELIMINAR', 'Eliminar'), ('EXPORTAR', 'Exportar'),
        ('INGRESO', 'Inicio de sesión'), ('RECHAZO', 'Ingreso rechazado'), ('ACTUALIZAR', 'Actualización de precios'),
    ])
    entidad = models.CharField(max_length=60)
    entidad_id = models.PositiveIntegerField()
    detalle = models.CharField(max_length=255, blank=True, default='')
    fecha = models.DateTimeField(default=timezone.now, db_index=True)

    class Meta:
        db_table = 'registro_auditoria'
        ordering = ['-fecha', '-id']
        indexes = [models.Index(fields=['entidad', 'entidad_id'])]
