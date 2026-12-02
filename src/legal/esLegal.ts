import type { LegalDocSet } from './types';

export const ES_LEGAL_DOCS: LegalDocSet = {
  agreement: {
    key: 'agreement',
    title: 'Acuerdo de usuario de Xiaoyu Schedule',
    updatedAt: '3 de diciembre de 2026',
    effectiveAt: '3 de diciembre de 2026',
    entity: 'Chongqing Peiyulin Technology Co., Ltd.',
    summary:
      'Bienvenido a Xiaoyu Schedule (en adelante "la Aplicación" o "el Servicio", que abarca Web, App y Miniprograma). Antes de comenzar a usarla, lee detenidamente y comprende en su totalidad este Acuerdo de usuario, en especial las cláusulas de exención de responsabilidad y ley aplicable. Esta versión es una traducción del original en chino simplificado solo con fines de referencia; en caso de discrepancia, prevalecerá la versión en chino simplificado.',
    sections: [
      {
        heading: '1. Alcance y naturaleza del servicio',
        paragraphs: [
          '1. La Aplicación es una herramienta de gestión de horarios universitarios y productividad proporcionada por Chongqing Peiyulin Technology Co., Ltd., disponible en Web, App y Miniprograma.',
          '2. Las funciones principales incluyen: gestión local del horario sin conexión, consulta y sincronización opcionales mediante proxy sin estado con el portal académico de tu universidad (datos básicos de matrícula, horario y consultas bajo demanda de calificaciones, exámenes, certificaciones externas, libros, avance docente, plan de estudios, alertas académicas y aulas libres), multicuenta, "Espacio en pareja", "Gestor de turnos" (QR de franjas libres y exportación local a Excel), personalización estética y widgets/recordatorios locales en Android.',
          '3. La Aplicación es una herramienta de terceros independiente y no representa ningún sistema oficial universitario. La exactitud y disponibilidad de los resultados académicos dependen del portal de tu centro; ante cualquier diferencia, prevalecen los avisos oficiales de tu universidad.',
        ],
      },
      {
        heading: '2. Modos de cuenta y seguridad',
        paragraphs: [
          '1. Cuenta local sin conexión: puedes crear una cuenta local sin iniciar sesión en ningún portal universitario para usar la edición del horario, el planificador de turnos y la personalización visual.',
          '2. Acceso al portal académico: si decides sincronizar con tu universidad, debes emplear tu propio número de matrícula, contraseña y código de verificación legítimos. No debes suplantar a terceros ni acceder sin permiso a datos ajenos.',
          '3. La Aplicación no exige vincular número telefónico ni registrar una cuenta propia en la nube, y tampoco ofrece servicios de pago, redes sociales comerciales, publicidad o comercio electrónico.',
          '4. Custodia de accesos y archivos: protege adecuadamente tu dispositivo, los códigos QR compartidos y los archivos Excel exportados. Cualquier divulgación derivada de extravío, préstamo del dispositivo o difusión propia corre bajo tu responsabilidad.',
        ],
      },
      {
        heading: '3. Normas de conducta',
        paragraphs: [
          '1. Al utilizar la Aplicación y sus interfaces asociadas, te comprometes a cumplir la ley y abstenerte de:',
        ],
        bullets: [
          {
            text: 'Realizar scraping automatizado masivo, peticiones concurrentes abusivas, evasión de límites de frecuencia o controles de acceso, ataques de inyección o cualquier acto que comprometa la estabilidad mediante nuestras API, el canal de retransmisión del Miniprograma o los portales universitarios;',
          },
          {
            text: 'Interferir, lanzar ataques de denegación de servicio o realizar exploraciones no autorizadas sobre los servicios en línea, servidores de retransmisión u otros usuarios;',
          },
          {
            text: 'Difundir, crear o compartir contenido ilícito, infractor, fraudulento o contrario al orden público.',
          },
        ],
      },
      {
        heading: '4. Contenido local y titularidad de datos',
        paragraphs: [
          '1. Tus clases personalizadas, fechas de semestre, nombres visibles, fondos de pantalla, marcas de agua, turnos y archivos exportados permanecen almacenados localmente en tu dispositivo o se exportan/comparten por decisión propia. Chongqing Peiyulin Technology Co., Ltd. no reclama titularidad alguna sobre dicho contenido ni lo utilizará con fines promocionales.',
          '2. Para conocer los límites de tratamiento de datos personales, consulta la Política de privacidad de Xiaoyu Schedule.',
          '3. Debido a la arquitectura centrada en el almacenamiento local, no guardamos copias en bases de datos en la nube. Al usar "Borrar caché", eliminar los datos del navegador, desinstalar o cambiar de dispositivo, las cuentas locales, clases añadidas e historiales de turnos pueden borrarse de forma permanente; exporta tus datos importantes con antelación.',
        ],
      },
      {
        heading: '5. Propiedad intelectual y código abierto',
        paragraphs: [
          '1. El código fuente disponible en los repositorios públicos se rige por sus licencias de código abierto declaradas (como Apache-2.0 y MIT, detalladas en "Perfil → Acerca de → Agradecimientos Open Source"). Tus derechos de estudio, modificación y redistribución se ajustan a dichas licencias.',
          '2. Las marcas, derechos de autor y activos no abiertos correspondientes a "Xiaoyu Schedule" (小雨课程表), "PYLinTech" (沛雨霖科技), iconos, sitios oficiales e interfaces pertenecen a Chongqing Peiyulin Technology Co., Ltd. Queda prohibido usarlos sin autorización escrita para suplantación o publicidad engañosa.',
        ],
      },
      {
        heading: '6. Exención de responsabilidad y cambios en el servicio',
        paragraphs: [
          '1. Si alguna función deja de estar disponible temporalmente por mantenimiento del portal universitario, cambios de estructura, bloqueos, fallos de red del campus o restricciones de WeChat, navegadores o sistemas operativos, no asumimos responsabilidad indemnizatoria, aunque procuraremos solucionarlo razonablemente.',
          '2. Los recordatorios y widgets de Android dependen de permisos del sistema, alarmas exactas y políticas de ahorro de batería. No respondemos por retrasos o avisos omitidos a causa del sistema o zona horaria; no dependas exclusivamente de la Aplicación para exámenes o citas críticas.',
          '3. Quedamos exentos dentro del marco legal ante casos de fuerza mayor como desastres naturales, conflictos, cortes eléctricos o fallos generales de telecomunicaciones.',
          '4. Conforme a la normativa vigente, nos reservamos el derecho de ajustar o discontinuar funciones en línea no esenciales según necesidades técnicas u operativas.',
        ],
      },
      {
        heading: '7. Actualizaciones, ley aplicable, idioma y contacto',
        paragraphs: [
          '1. Cualquier actualización se publicará en la Aplicación con su fecha de entrada en vigor. El uso continuado implica tu aceptación.',
          '2. Este Acuerdo se rige por las leyes de China continental. Ante cualquier disputa, las partes intentarán primero una solución amistosa; de no lograrse, será competente el tribunal del lugar de registro de Chongqing Peiyulin Technology Co., Ltd.',
          '3. Esta versión en español es una traducción del original en chino simplificado solo con fines de referencia. En caso de cualquier discrepancia o duda interpretativa, prevalecerá estrictamente la versión en chino simplificado.',
          '4. Para consultas o sugerencias, contáctanos mediante la cuenta oficial de servicio en WeChat "沛雨霖科技" (PYLinTech) o en https://www.pylin.cn/xykcb.',
        ],
      },
    ],
    footer: '© 2025–2026 Chongqing Peiyulin Technology Co., Ltd. (PYLinTech)',
  },
  privacy: {
    key: 'privacy',
    title: 'Política de privacidad de Xiaoyu Schedule',
    updatedAt: '3 de diciembre de 2026',
    effectiveAt: '3 de diciembre de 2026',
    entity: 'Chongqing Peiyulin Technology Co., Ltd.',
    summary:
      'Xiaoyu Schedule ("la Aplicación") es desarrollada y operada por Chongqing Peiyulin Technology Co., Ltd. Siguiendo los principios de prioridad local y mínima necesidad, no guardamos tus credenciales ni registros académicos en ninguna base de datos en la nube. Esta Política explica el tratamiento de datos y permisos en Web, App y Miniprograma. Esta traducción al español es solo de referencia; en caso de discrepancia, prevalecerá la versión en chino simplificado.',
    sections: [
      {
        heading: '1. Recopilación de datos y modo sin conexión',
        paragraphs: ['1. Modo local sin conexión (sin cuenta universitaria)'],
        bullets: [
          {
            text: 'Puedes crear una cuenta local sin proporcionar matrícula, contraseña ni datos personales para gestionar manualmente tus asignaturas, semestres, apariencia y turnos. En este modo, toda la información permanece únicamente en tu dispositivo y nunca se envía a nuestro servidor proxy.',
          },
        ],
      },
      {
        heading: '2. Inicio de sesión académico y consultas bajo demanda (proxy sin estado)',
        paragraphs: [
          '1. Al activar la sincronización académica, la Aplicación recoge la universidad elegida, matrícula, contraseña del portal y código captcha cuando sea necesario.',
          '2. Transmisión cifrada y proxy sin estado: antes del envío, el cliente obtiene la clave pública RSA del servidor y cifra localmente tus credenciales mediante RSA-OAEP. Nuestro servidor reenvía de forma sin estado tus consultas al portal universitario durante esa petición o interacción breve y no almacena contraseñas en texto plano, tokens duraderos, horarios ni calificaciones en base de datos.',
          '3. Datos obtenidos bajo demanda según tus acciones:',
        ],
        bullets: [
          {
            lead: 'Datos de inicio de sesión y perfil: ',
            text: 'nombre, matrícula, facultad, especialidad, grupo y lista de semestres disponibles;',
          },
          {
            lead: 'Horario académico: ',
            text: 'nombres de asignaturas, profesores, aulas, semanas, bloques y horarios;',
          },
          {
            lead: 'Consultas académicas ampliadas (solo al abrir cada función): ',
            text: 'calificaciones y promedio, exámenes, certificaciones externas, libros, avance docente, plan de estudios, alertas académicas y aulas libres;',
          },
          {
            lead: 'Caché de infraestructura pública: ',
            text: 'los catálogos públicos escolares sin datos personales (campus, edificios y listado de aulas) pueden cachearse brevemente en memoria para agilizar las búsquedas.',
          },
        ],
      },
      {
        heading: '3. Tratamiento de funciones locales',
        bullets: [
          {
            lead: 'Multicuenta y "Espacio en pareja": ',
            text: 'los perfiles y vinculaciones permanecen únicamente en el almacenamiento local del dispositivo y nunca se suben a la nube.',
          },
          {
            lead: '"Gestor de turnos" y QR de franjas libres: ',
            text: 'el cálculo de turnos y la exportación a Excel se realizan en tu dispositivo. El QR solo codifica la disponibilidad horaria de las semanas elegidas y tu nombre visible, sin incluir asignaturas, aulas, matrícula ni contraseña.',
          },
          {
            lead: 'Fondos, clases personalizadas y marcas de agua: ',
            text: 'se conservan únicamente en el almacenamiento local de tu dispositivo.',
          },
        ],
      },
      {
        heading: '4. Permisos del sistema por plataforma y canal de retransmisión',
        paragraphs: [
          'Cada plataforma solicita permisos únicamente cuando utilizas la función correspondiente; denegarlos nunca impide consultar el horario local:',
        ],
        bullets: [
          {
            lead: 'Aplicación Android: ',
            items: [
              '① Notificaciones (POST_NOTIFICATIONS): solo para enviar recordatorios locales de clase o resúmenes diarios si los activas;',
              '② Alarmas exactas y reinicio (SCHEDULE_EXACT_ALARM / RECEIVE_BOOT_COMPLETED): solo para reprogramar recordatorios locales tras reiniciar o cambiar la hora, nunca para publicidad ni procesos parásitos;',
              '③ Instalación de actualizaciones (REQUEST_INSTALL_PACKAGES): solo tras tu confirmación y una vez verificadas la firma APK y la versión;',
              '④ Escritura en almacenamiento externo (WRITE_EXTERNAL_STORAGE, solo Android 9 e inferiores): para guardar archivos Excel exportados (Android 10+ usa el selector del sistema / MediaStore sin este permiso);',
              '⑤ Selector de archivos/imágenes y cámara opcional: solo al elegir fondos, escanear o importar QR de turnos o guardar exportaciones.',
            ],
            note: 'Los widgets leen únicamente instantáneas privadas locales; nunca solicitan permisos de calendario, ubicación, contactos ni micrófono.',
          },
          {
            lead: 'Miniprograma de WeChat y retransmisión cifrada: ',
            items: [
              '① Álbum de fotos: solo al pulsar para guardar pósters o imágenes QR;',
              '② Selector de archivos/imágenes y vista previa de documentos: para elegir fondos, importar QR de turnos o abrir archivos Excel exportados;',
              '③ Retransmisión cifrada de extremo a extremo bajo demanda (XiaoyuRepeater): ante las limitaciones de la vista web de WeChat, solo se abre un canal WebSocket temporal cuando seleccionas archivos/imágenes o exportas; los datos viajan cifrados extremo a extremo con AES-GCM, se reenvían solo en memoria sin descifrado ni escritura en disco y se destruyen automáticamente.',
            ],
          },
          {
            lead: 'Web / Cliente de escritorio: ',
            text: 'utilizan localStorage, IndexedDB y caché sin conexión para preferencias, horarios, fuentes sin conexión y fondos; solo piden selector de archivos o cámara ante acción explícita.',
          },
        ],
      },
      {
        heading: '5. SDK de terceros, enlaces externos y excepciones legales',
        paragraphs: [
          '1. Sin SDK de seguimiento ni push comercial: ninguna edición integra SDK comerciales de notificaciones (Tencent, Xiaomi, Huawei, Honor, OPPO, VIVO, Meizu, Google FCM), publicidad o analítica de comportamiento.',
          '2. Enlaces externos: los sitios externos abiertos desde "Acerca de" se rigen por sus propias políticas de privacidad.',
          '3. De acuerdo con la ley, la información estrictamente necesaria puede tratarse sin consentimiento previo por seguridad nacional o pública, investigaciones judiciales, emergencias vitales, datos ya hechos públicos o mantenimiento seguro y estable del servicio.',
        ],
      },
      {
        heading: '6. Conservación, eliminación y seguridad',
        paragraphs: [
          '1. Plazo local: tus horarios, ajustes, fondos y turnos permanecen en tu dispositivo hasta que los elimines. Las cachés públicas en memoria y canales de retransmisión se purgan automáticamente.',
          '2. Medidas de seguridad: tráfico cifrado con HTTPS / TLS, credenciales académicas cifradas con RSA-OAEP, AES-GCM de extremo a extremo en WeChat, validación estricta de origen en el puente Android, bloqueo de contenido mixto en producción y verificación de firma/hash APK.',
          '3. Eliminación total: elimina cuentas en "Perfil → Cuentas", borra categorías en "Perfil → Borrar caché", pulsa "Revocar consentimiento" en esta vista o desinstala/borra los datos de la aplicación.',
        ],
      },
      {
        heading: '7. Tus derechos y protección de menores',
        paragraphs: [
          '1. Acceso, corrección y retirada de permisos: edita tus datos directamente en la app y revoca permisos en cualquier momento desde los ajustes del sistema o WeChat sin perder las funciones locales.',
          '2. Compartición y divulgación: jamás vendemos ni alquilamos tus datos. Solo reenviamos consultas a tu universidad bajo petición tuya o por requerimiento legal imperativo.',
          '3. Menores: orientada a estudiantes universitarios y adultos. Los menores de 14 años no deben usar el acceso universitario; quienes tengan entre 14 y 18 años requieren autorización de su tutor.',
        ],
      },
      {
        heading: '8. Cambios, versión prevaleciente y contacto',
        paragraphs: [
          '1. Publicaremos cualquier actualización de esta Política con sus fechas de actualización y entrada en vigor en la Aplicación.',
          '2. Esta versión en español es una traducción del original en chino simplificado solo con fines de referencia. En caso de discrepancia, prevalecerá la versión en chino simplificado.',
          '3. Para dudas o quejas, contáctanos en la cuenta de servicio oficial de WeChat "沛雨霖科技" (PYLinTech) o en https://www.pylin.cn/xykcb (respuesta en 15 días hábiles).',
        ],
      },
    ],
    footer: '© 2025–2026 Chongqing Peiyulin Technology Co., Ltd. (PYLinTech)',
  },
};
