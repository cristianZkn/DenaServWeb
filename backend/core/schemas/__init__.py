"""Schemas de la API (qué datos entran y salen de cada ruta, y cómo se validan). Un archivo por tema, igual que core/api.

Se reexportan aquí para importarlos como `from core.schemas import CotizacionSchema`."""
from .comun import ConfirmarSchema, ContactoMixin, MessageSchema
from .cotizaciones import (CalculoInSchema, CambioCotizacionSchema, CotizacionDetalladaSchema, CotizacionEditSchema, CotizacionesPaginaSchema,
                           CotizacionEstadoUpdateSchema, CotizacionInSchema, CotizacionPublicaSchema, CotizacionSchema,
                           DetalleCotizacionInsumoInSchema, DetalleCotizacionInsumoSchema, ManoObraInSchema, MaterialAdicionalInSchema,
                           NivelacionInSchema, TrasladoInSchema)
from .materiales import (UNIDADES, CatalogoTipoInSchema, CatalogoTipoSchema, InsumoSchema, ProveedorInSchema, ProveedorSchema, TarifaInSchema,
                         TarifaSchema)
from .obras import (BitacoraFotosInSchema, BitacoraInSchema, BitacoraSchema, ContratoInSchema, GananciasSchema, ObraEjecucionInSchema,
                    ObraEjecucionSchema)
from .pagos import (ComprobanteInSchema, HitoPagoPublicoSchema, HitoPagoSchema, HitoPagoUpdateSchema, RegistroPagoInSchema,
                    RegistroPagoSchema)
from .paneles import EstadisticasSchema, ProgresoObraSchema, TrimestreSchema
from .portafolio import (ETIQUETAS_PORTAFOLIO, CasaCatalogoInSchema, CasaCatalogoSchema, CasaCatalogoUpdateSchema, PortafolioProyectoInSchema,
                         PortafolioProyectoSchema, PortafolioProyectoUpdateSchema)
from .usuarios import (AuditoriaSchema, GoogleAuthInSchema, PermisoSchema, SesionSchema, TokenSchema, UsuarioInSchema,
                       UsuarioSchema)
