'use strict';
/**
 * Base de conocimiento del asistente: la usan el bot de reglas (respuestas directas) y Gemini (contexto del sistema).
 * Cada tema dice en qué áreas aplica, qué permiso exige (como el menú), dónde está en pantalla (data-tour del front)
 * a qué ruta llevar y su guía del Centro de ayuda (task: el mismo id del tutorial "Hazlo conmigo" del front). Para enseñar algo nuevo al asistente basta con agregar un tema aquí.
 */

/** @typedef {{ id: string, areas: string[], permission?: string|string[], keywords: string[], title: string, answer: string, target?: string, route?: string, task?: string }} Topic */

/** @type {Topic[]} */
const TOPICS = [
  // ---------------- Portal de residentes ----------------
  {
    id: 'portal_pagos', task: 'ver-saldo', areas: ['portal'], permission: 'invoices.view',
    keywords: ['pago', 'pagar', 'saldo', 'debo', 'deuda', 'factura', 'cuota', 'administracion', 'estado de cuenta', 'recibo', 'mora'],
    title: 'Pagos y estado de cuenta',
    answer: 'En "Pagos" ves tu estado de cuenta: facturas pendientes, lo que ya pagaste y tu saldo. Si quieres, te digo tu saldo ahora mismo.',
    target: 'nav:/portal/pagos', route: '/portal/pagos',
  },
  {
    id: 'portal_reservas', task: 'reservar', areas: ['portal'], permission: 'reservations.view',
    keywords: ['reserva', 'reservar', 'salon', 'salón', 'bbq', 'piscina', 'cancha', 'zona comun', 'zonas comunes', 'gimnasio', 'disponible', 'disponibilidad'],
    title: 'Reservar zonas comunes',
    answer: 'En "Reservas" eliges la zona común, el día y la hora disponibles. También puedo revisar la disponibilidad y hacer la reserva por ti si me lo autorizas.',
    target: 'nav:/portal/reservas', route: '/portal/reservas',
  },
  {
    id: 'portal_visitas', task: 'autorizar-visita', areas: ['portal'], permission: 'visitors.view',
    keywords: ['visita', 'visitante', 'invitado', 'autorizar', 'qr', 'codigo', 'domicilio', 'porteria', 'entrada', 'ingreso'],
    title: 'Autorizar visitas',
    answer: 'En "Visitantes" registras a tu visita y le compartes el código QR; en portería lo escanean y entra sin llamadas. Si me das el nombre y documento del visitante, puedo autorizarlo por ti.',
    target: 'nav:/portal/visitantes', route: '/portal/visitantes',
  },
  {
    id: 'portal_pqrs', task: 'crear-pqrs', areas: ['portal'], permission: 'pqrs.view',
    keywords: ['pqrs', 'queja', 'reclamo', 'peticion', 'petición', 'sugerencia', 'daño', 'dano', 'ruido', 'problema', 'reportar'],
    title: 'Peticiones, quejas y reclamos',
    answer: 'En "PQRS" escribes a la administración y sigues la respuesta. Cuéntame qué pasó y puedo radicar la PQRS por ti.',
    target: 'nav:/portal/pqrs', route: '/portal/pqrs',
  },
  {
    id: 'portal_comunicados', areas: ['portal'], permission: 'announcements.view',
    keywords: ['comunicado', 'aviso', 'noticia', 'circular', 'anuncio'],
    title: 'Comunicados',
    answer: 'Los avisos de la administración están en "Comunicados".',
    target: 'nav:/portal/comunicados', route: '/portal/comunicados',
  },
  {
    id: 'portal_asambleas', areas: ['portal'], permission: 'assemblies.view',
    keywords: ['asamblea', 'votacion', 'votación', 'votar', 'quorum', 'poder'],
    title: 'Asambleas',
    answer: 'En "Asambleas" ves las convocatorias, registras tu asistencia y votas en vivo.',
    target: 'nav:/portal/asambleas', route: '/portal/asambleas',
  },
  {
    id: 'portal_vivienda', areas: ['portal'],
    keywords: ['mi vivienda', 'apartamento', 'apto', 'casa', 'inmueble', 'parqueadero', 'mascota', 'vehiculo'],
    title: 'Mi vivienda',
    answer: 'En "Mi vivienda" ves los datos de tu inmueble: residentes, vehículos y parqueaderos.',
    target: 'nav:/portal/mi-vivienda', route: '/portal/mi-vivienda',
  },
  {
    id: 'portal_documentos', areas: ['portal'], permission: 'documents.view',
    keywords: ['documento', 'reglamento', 'manual', 'acta', 'archivo', 'pdf'],
    title: 'Documentos',
    answer: 'El reglamento, las actas y demás documentos del conjunto están en "Documentos".',
    target: 'nav:/portal/documentos', route: '/portal/documentos',
  },

  // ---------------- Administración ----------------
  {
    id: 'admin_inicio', areas: ['admin'],
    keywords: ['empezar', 'comenzar', 'configurar', 'primeros pasos', 'por donde', 'como inicio', 'arrancar'],
    title: 'Primeros pasos',
    answer: 'Para arrancar: 1) crea torres e inmuebles en Propiedades, 2) registra propietarios y residentes en Personas, 3) define cuotas en Conceptos y tarifas, 4) genera la facturación en Facturas y 5) invita a tu equipo en Usuarios.',
    target: 'nav:/admin/propiedades', route: '/admin/propiedades',
  },
  {
    id: 'admin_propiedades', task: 'crear-inmuebles', areas: ['admin'], permission: 'units.view',
    keywords: ['torre', 'inmueble', 'apartamento', 'unidad', 'propiedad', 'piso', 'bloque', 'casa', 'coeficiente'],
    title: 'Torres e inmuebles',
    answer: 'En "Propiedades" creas torres, pisos e inmuebles (también en lote) con su coeficiente.',
    target: 'nav:/admin/propiedades', route: '/admin/propiedades',
  },
  {
    id: 'admin_personas', task: 'registrar-personas', areas: ['admin'], permission: 'persons.view',
    keywords: ['residente', 'propietario', 'persona', 'inquilino', 'arrendatario', 'habitante', 'censo'],
    title: 'Propietarios y residentes',
    answer: 'En "Personas" registras propietarios y residentes y los asignas a su inmueble; con su correo pueden entrar al portal.',
    target: 'nav:/admin/personas', route: '/admin/personas',
  },
  {
    id: 'admin_tarifas', task: 'configurar-cobros', areas: ['admin'], permission: 'invoices.view',
    keywords: ['tarifa', 'concepto', 'cuota', 'valor de administracion', 'extraordinaria', 'cobro'],
    title: 'Conceptos y tarifas',
    answer: 'En "Conceptos y tarifas" defines qué se cobra (administración, parqueadero, extraordinarias) y cuánto paga cada inmueble.',
    target: 'nav:/admin/finanzas/conceptos', route: '/admin/finanzas/conceptos',
  },
  {
    id: 'admin_facturas', task: 'facturar', areas: ['admin'], permission: 'invoices.view',
    keywords: ['factura', 'facturar', 'facturacion', 'facturación', 'cuenta de cobro', 'generar'],
    title: 'Facturación',
    answer: 'En "Facturas" generas la facturación del mes para todos los inmuebles y la envías.',
    target: 'nav:/admin/finanzas/facturas', route: '/admin/finanzas/facturas',
  },
  {
    id: 'admin_pagos', task: 'registrar-pago', areas: ['admin'], permission: 'payments.view',
    keywords: ['pago', 'abono', 'recaudo', 'consignacion', 'consignación', 'registrar pago'],
    title: 'Pagos',
    answer: 'En "Pagos" registras los pagos de los residentes y se aplican a sus facturas.',
    target: 'nav:/admin/finanzas/pagos', route: '/admin/finanzas/pagos',
  },
  {
    id: 'admin_cartera', areas: ['admin'], permission: 'invoices.create',
    keywords: ['cartera', 'mora', 'deudor', 'moroso', 'deben', 'intereses'],
    title: 'Cartera',
    answer: 'En "Cartera" ves quién debe, cuánto y desde cuándo, con intereses de mora.',
    target: 'nav:/admin/finanzas/cartera', route: '/admin/finanzas/cartera',
  },
  {
    id: 'admin_gastos', areas: ['admin'], permission: 'expenses.view',
    keywords: ['gasto', 'egreso', 'proveedor', 'cuenta por pagar', 'comprobante'],
    title: 'Gastos',
    answer: 'En "Gastos" registras cuentas por pagar y comprobantes de egreso.',
    target: 'nav:/admin/finanzas/gastos', route: '/admin/finanzas/gastos',
  },
  {
    id: 'admin_porteria', areas: ['admin'], permission: ['visitors.view', 'access.view'],
    keywords: ['porteria', 'portería', 'visita', 'visitante', 'acceso', 'portero', 'vigilante'],
    title: 'Portería',
    answer: 'En "Portería" ves las visitas, ingresos y salidas y las alertas. El portero trabaja desde su propia pantalla.',
    target: 'nav:/admin/porteria', route: '/admin/porteria',
  },
  {
    id: 'admin_zonas', areas: ['admin'], permission: ['common_areas.view', 'reservations.view'],
    keywords: ['zona comun', 'zonas comunes', 'reserva', 'salon', 'piscina', 'bbq', 'horario'],
    title: 'Zonas comunes y reservas',
    answer: 'En "Zonas comunes" configuras cada zona con horarios y tarifas y apruebas las reservas.',
    target: 'nav:/admin/zonas-comunes', route: '/admin/zonas-comunes',
  },
  {
    id: 'admin_comunicados', task: 'enviar-comunicado', areas: ['admin'], permission: 'announcements.view',
    keywords: ['comunicado', 'aviso', 'circular', 'enviar mensaje', 'notificar', 'correo masivo'],
    title: 'Comunicados',
    answer: 'En "Comunicados" envías avisos a todo el conjunto, a una torre o a un grupo, por app y correo.',
    target: 'nav:/admin/comunicados', route: '/admin/comunicados',
  },
  {
    id: 'admin_pqrs', task: 'atender-pqrs', areas: ['admin'], permission: 'pqrs.view',
    keywords: ['pqrs', 'queja', 'reclamo', 'peticion', 'sugerencia'],
    title: 'PQRS',
    answer: 'En "PQRS" atiendes las solicitudes de los residentes: asignas responsable, respondes y cierras.',
    target: 'nav:/admin/pqrs', route: '/admin/pqrs',
  },
  {
    id: 'admin_mantenimiento', areas: ['admin'], permission: 'maintenance.view',
    keywords: ['mantenimiento', 'orden de trabajo', 'reparacion', 'reparación', 'activo', 'ascensor', 'equipo'],
    title: 'Mantenimiento',
    answer: 'En "Mantenimiento" llevas los activos, planes preventivos y órdenes de trabajo.',
    target: 'nav:/admin/mantenimiento', route: '/admin/mantenimiento',
  },
  {
    id: 'admin_asambleas', areas: ['admin'], permission: 'assemblies.view',
    keywords: ['asamblea', 'votacion', 'votación', 'quorum', 'quórum', 'consejo'],
    title: 'Asambleas',
    answer: 'En "Asambleas" convocas, controlas el quórum por coeficiente y votas en vivo.',
    target: 'nav:/admin/asambleas', route: '/admin/asambleas',
  },
  {
    id: 'admin_documentos', areas: ['admin'], permission: 'documents.view',
    keywords: ['documento', 'reglamento', 'acta', 'archivo'],
    title: 'Documentos',
    answer: 'En "Documentos" subes el reglamento, actas y demás archivos, y decides quién los ve.',
    target: 'nav:/admin/documentos', route: '/admin/documentos',
  },
  {
    id: 'admin_usuarios', task: 'invitar-equipo', areas: ['admin'], permission: 'users.view',
    keywords: ['usuario', 'invitar', 'contador', 'acceso', 'rol', 'permiso', 'equipo'],
    title: 'Usuarios y roles',
    answer: 'En "Usuarios" invitas a tu equipo (contador, portero, consejo) y en "Roles y permisos" defines qué puede hacer cada uno.',
    target: 'nav:/admin/personas/usuarios', route: '/admin/personas/usuarios',
  },
  {
    id: 'admin_rrhh', areas: ['admin'], permission: 'employees.view',
    keywords: ['empleado', 'nomina', 'nómina', 'turno', 'asistencia', 'vacaciones', 'rrhh', 'talento humano'],
    title: 'Recursos humanos',
    answer: 'En "Recursos humanos" llevas empleados, turnos, asistencia, permisos, tareas y nómina.',
    target: 'nav:/admin/rrhh/empleados', route: '/admin/rrhh/empleados',
  },

  // ---------------- Portería ----------------
  {
    id: 'gate_qr', areas: ['gate'], permission: 'visitors.check_in',
    keywords: ['qr', 'escanear', 'codigo', 'código', 'camara', 'cámara'],
    title: 'Escanear QR',
    answer: 'En "Escanear QR" apuntas la cámara al código del visitante y registras su ingreso.',
    target: 'nav:/gate/escaner', route: '/gate/escaner',
  },
  {
    id: 'gate_registrar', areas: ['gate'], permission: 'visitors.create',
    keywords: ['registrar', 'nueva visita', 'sin qr', 'visitante', 'domicilio', 'entrega'],
    title: 'Registrar visita',
    answer: 'En "Registrar visita" anotas los datos del visitante sin código y el inmueble al que va.',
    target: 'nav:/gate/visitas/nuevo', route: '/gate/visitas/nuevo',
  },
  {
    id: 'gate_dentro', areas: ['gate'], permission: 'visitors.check_in',
    keywords: ['dentro', 'salida', 'salio', 'salió', 'quien esta', 'quién está'],
    title: 'Quién está dentro',
    answer: 'En "Dentro ahora" ves los visitantes que siguen en el conjunto y marcas su salida.',
    target: 'nav:/gate/dentro', route: '/gate/dentro',
  },
  {
    id: 'gate_alertas', areas: ['gate'], permission: 'access.view',
    keywords: ['alerta', 'emergencia', 'aviso', 'incidente'],
    title: 'Alertas',
    answer: 'En "Alertas" están los avisos que requieren atención en portería.',
    target: 'nav:/gate/alertas', route: '/gate/alertas',
  },

  // ---------------- Común ----------------
  {
    id: 'notificaciones', areas: ['admin', 'portal'],
    keywords: ['notificacion', 'notificación', 'campana', 'alertas', 'avisos nuevos'],
    title: 'Notificaciones',
    answer: 'La campana de arriba muestra tus notificaciones nuevas.',
    target: 'notifications',
  },
  {
    id: 'guia', areas: ['admin', 'portal', 'gate'],
    keywords: ['guia', 'guía', 'tutorial', 'como funciona', 'cómo funciona', 'ayuda', 'enseñame', 'recorrido'],
    title: 'Guía de uso',
    answer: 'Puedo mostrarte el recorrido guiado de la aplicación. También puedes repetirlo cuando quieras con el botón (?) de arriba.',
    target: 'help',
  },
  {
    id: 'ayuda_admin', areas: ['admin'], task: 'primeros-pasos',
    keywords: ['instructivo', 'manual', 'centro de ayuda', 'paso a paso', 'por donde empiezo', 'por dónde empiezo', 'empezar', 'comenzar', 'primeros pasos'],
    title: 'Centro de ayuda',
    answer: 'En el Centro de ayuda tienes guías con imágenes de cada tarea y el orden recomendado para empezar. Te sugiero arrancar por "Tus primeros pasos".',
    target: 'nav:/admin/ayuda', route: '/admin/ayuda',
  },
  {
    id: 'ayuda_portal', areas: ['portal'], task: 'bienvenida-portal',
    keywords: ['instructivo', 'manual', 'centro de ayuda', 'paso a paso', 'por donde empiezo', 'por dónde empiezo', 'empezar', 'comenzar'],
    title: 'Centro de ayuda',
    answer: 'En el Centro de ayuda tienes guías con imágenes para pagar, reservar, autorizar visitas y más.',
    target: 'nav:/portal/ayuda', route: '/portal/ayuda',
  },
  {
    id: 'contrasena', areas: ['admin', 'portal', 'gate'],
    keywords: ['contraseña', 'contrasena', 'clave', 'password', 'perfil', 'cerrar sesion', 'cerrar sesión'],
    title: 'Tu cuenta',
    answer: 'Tu perfil, el cambio de contraseña y el cierre de sesión están en el menú de tu usuario, arriba a la derecha.',
  },
];

/** ¿El usuario puede ver el tema? (mismo criterio que el menú: con varios permisos basta uno). */
const allowed = (topic, ctx) => {
  if (!topic.permission || ctx.isPlatformAdmin) return true;
  const req = Array.isArray(topic.permission) ? topic.permission : [topic.permission];
  return req.some((p) => ctx.permissions.has(p));
};

const topicsFor = (area, ctx) => TOPICS.filter((t) => t.areas.includes(area) && allowed(t, ctx));

module.exports = { TOPICS, topicsFor };
