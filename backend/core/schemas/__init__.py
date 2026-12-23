"""Schemas de la API (qué datos entran y salen de cada ruta, y cómo se validan)."""
from .comun import ConfirmarSchema, ContactoMixin, MessageSchema
from .cotizaciones import (ArriendoInSchema, CalculoInSchema, CambioCotizacionSchema, CotizacionDetalladaSchema, CotizacionEditSchema, CotizacionesPaginaSchema,
                           CotizacionEstadoUpdateSchema, CotizacionInSchema, CotizacionPublicaSchema, CotizacionSchema,
                           DetalleCotizacionInsumoSchema, ManoObraInSchema, MaterialAdicionalInSchema,
                           NivelacionInSchema, TrasladoInSchema)
from .materiales import (UNIDADES, CatalogoTipoInSchema, CatalogoTipoSchema, InsumoSchema, ProveedorInSchema, ProveedorSchema, TarifaInSchema,
                         TarifaSchema, TipoArriendoInSchema, TipoArriendoSchema)
from .obras import (BitacoraFotosInSchema, BitacoraInSchema, BitacoraSchema, ContratoInSchema, GananciasSchema, ObraEjecucionSchema)
from .pagos import (ComprobanteInSchema, HitoPagoPublicoSchema, HitoPagoSchema, HitoPagoUpdateSchema, RegistroPagoInSchema,
                    RegistroPagoSchema)
from .paneles import EstadisticasSchema, ProgresoObraSchema, TrimestreSchema
from .portafolio import (ETIQUETAS_PORTAFOLIO, CasaCatalogoInSchema, CasaCatalogoSchema, CasaCatalogoUpdateSchema, PortafolioProyectoInSchema,
                         PortafolioProyectoSchema, PortafolioProyectoUpdateSchema)
from .usuarios import (AuditoriaSchema, GoogleAuthInSchema, PermisoSchema, SesionSchema, TokenSchema, UsuarioInSchema,
                       UsuarioSchema)
