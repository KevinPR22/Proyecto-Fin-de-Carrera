# Revisión de la versión candidata y paso a la base original

Corte: 19/11/2026. Identificador documental: RC-COMPROBANTES-2026-11-19. Estado: candidata para documentar y ensayar migración; puesta en producción pendiente. El manifiesto version-candidata-2026-11-19.json identifica los archivos de código revisados. No equivale a un commit publicado ni a un acta de conformidad.

## Resultado de la revisión

- 88 pruebas automatizadas aprobadas en 9 archivos, incluidas reglas PostgreSQL mediante PGlite.
- ESLint aprobado; tipos sin errores ni advertencias de diagnóstico, con 6 sugerencias por tipos FormEvent obsoletos.
- Compilación estática aprobada y git diff --check sin errores.
- Cobertura instrumentada de src/lib: líneas 71.88 %, ramas 86.66 %, funciones 76.23 % y sentencias 74.72 %. No es cobertura integral de las pantallas; exportación PDF/Excel requiere su comprobación funcional.
- La búsqueda de SUNAT y de un máximo configurable por línea no encontró referencias en src.
- Desarrollo local confirmado con dyno-pruebas mediante .env.development.local. El proyecto original, .env y Vercel no se actualizaron.

## Correcciones encontradas

1. Reintento ambiguo: la interfaz aceptaba como éxito un identificador ya existente antes de que la base cotejara los datos. Se eliminó ese atajo. La migración 008 conserva el contenido de la solicitud y solo devuelve la operación anterior cuando el usuario y los datos son idénticos. Una solicitud distinta se rechaza, sin otro movimiento. La corrección se aplicó únicamente a dyno-pruebas.
2. Resultado parcial en pantalla: al fallar la carga de documentos se limpiaban las listas, pero podían quedar alertas anteriores. Ahora se limpian también las alertas.
3. Cantidades no finitas: se evita una excepción del comparador de totales ante valores no finitos y se acota el total en el formulario. La base continúa validando números y precisión.
4. Se amplió la regresión: exactamente 80 % no señala salida extraordinaria; una retirada superior sí. Se comprueba que agotar el stock conserva el saldo previo y que una operación sin archivo revierte documento y movimientos.

## Reglas que deben describir los informes

Compras y Ventas usan un formulario por comprobante y guardan documento y movimientos en una transacción. Sin archivo no se permiten nuevas entradas ni salidas comerciales; se admiten PDF/JPG/PNG de hasta 10 MB y el sistema no lee su contenido. Se mantiene identificación única por emisor, tipo, serie y número normalizados.

El total calculado no se muestra durante el ingreso. Al confirmar se compara con el total digitado, con tolerancia de un céntimo. Una diferencia permite corregir o continuar explícitamente para revisión. La base determina la alerta aunque se intente omitir la comprobación de la interfaz.

En ventas se muestra el saldo del almacén elegido. La interfaz bloquea exceso y la base vuelve a comprobar bajo bloqueo. Una salida mayor al 80 % del saldo previo o que lo agota queda para revisión; no existe un máximo configurable por línea. El umbral monetario configurado por gerente sigue siendo un control distinto.

El gerente verifica u observa desde Compras/Ventas y conserva autor, fecha y copia de cantidades. La verificación no autoriza ni bloquea el movimiento y no cambia existencias. Nuevos movimientos vuelven a requerir revisión. No hay menú independiente de revisión ni integración con SUNAT. El contraste con contabilidad y el conteo físico mensual son controles humanos complementarios; RF-10/RF-11 canalizan ajustes autorizados.

## Decisión sobre la base original

Conservar y actualizar la base original mediante migraciones. No reemplazarla por dyno-pruebas ni copiar sobre ella los datos de ensayo: eso mezclaría usuarios, comprobantes ficticios y existencias de demostración con su historial. La base de pruebas seguirá sirviendo para ensayos y nuevas evidencias.

La revisión local permite documentar una versión candidata, pero no demuestra que todo esté libre de errores. Todavía faltan evidencias de restauración completa, concurrencia real y una sesión final con encargado y gerente en la versión candidata. No se ejecutaron cambios sobre el proyecto original durante esta revisión.

## Condiciones para autorizar el cambio

| Paso | Resultado requerido | Estado |
| --- | --- | --- |
| Identificar la versión | Manifiesto de archivos y migraciones 001–008 | Preparado |
| Inventariar la base original | Tablas, funciones, usuarios, catálogo y saldos; identificar migraciones existentes | Pendiente |
| Respaldo | Base y archivos, permisos de recuperación y configuración custodiada sin secretos en informes | Pendiente |
| Restauración aislada | Recuperar el respaldo y cotejar conteos, cantidades y promedios por almacén | Pendiente |
| Ensayo del cambio | Aplicar únicamente migraciones faltantes a la copia restaurada; conciliar saldos antes y después | Pendiente |
| Dos sesiones | Intentar retirar el último saldo simultáneamente y verificar una sola salida válida sin saldo negativo | Pendiente |
| Ambos roles y adjuntos | Encargado de su almacén, gerente verificador y descarga privada; sin acceso anónimo | Pendiente final de esta candidata |
| Corte y publicación | Respaldar, acordar pausa, migrar original y publicar código compatible, comprobar recorrido | Pendiente de comprobaciones previas hasta completar lo anterior |

## Procedimiento de actualización y recuperación

1. Exportar y restaurar primero la base original en una copia aislada. Mantener archivos y referencias; verificar auth/perfiles antes de iniciar sesión.
2. Ejecutar db/verificacion_previa.sql sobre el original en modo consulta para registrar el estado inicial. Esta consulta no aplica migraciones.
3. Confirmar las migraciones ya presentes. No ejecutar schema.sql ni semilla nuevamente sobre la base original. Ensayar las migraciones faltantes 001–008 en orden; la 002 identifica movimientos anteriores como históricos sin inventar documentos.
4. Comparar conteos, saldos y promedios del original con la copia migrada. Justificar cualquier diferencia; no corregirla mediante borrados del historial.
5. Ensayar permisos, archivos, doble sesión y reportes. Los datos viejos sin total o adjunto se conservan como históricos o pendientes de regularización; no se rellenan con datos inventados. Un documento sin adjunto no puede recibir nuevos movimientos con la regla actual.
6. Acordar una ventana de cambio y congelar escrituras. Respaldar otra vez, aplicar las migraciones necesarias y publicar la versión de interfaz compatible. La app anterior de entradas libres no es compatible con las reglas nuevas.
7. Si falla, suspender operaciones y preservar el estado del incidente. Recuperar base y archivos juntos; conciliar movimientos posteriores al corte y reabrir solo con la aprobación del gerente. No confiar únicamente en volver a un despliegue antiguo de Vercel.

## Qué se puede documentar ahora

Práctica 3: alcance, actores internos, casos de compra, venta y revisión; sin actor SUNAT. Modelo de datos: documentos, líneas, revisiones, configuración de control y saldo previo. Práctica 9: nuevas pruebas, capturas y fragmentos por caso, con fecha y versión; no reutilizar resultados de otra versión como si fueran nuevos. Práctica 10: estrategia, migración, recuperación y capacitación; conservar como pendientes el piloto real y la nueva conformidad.

No firmar ni declarar aceptación del incremento usando automáticamente la firma anterior. Separar lo implementado, lo probado localmente, lo ensayado en Supabase y lo aceptado por la empresa.

## Limitaciones conocidas

Las pruebas de PGlite son seriales y Storage se simula en ellas; no acreditan funcionamiento completo del servicio ni dos sesiones concurrentes. La autenticidad de un comprobante no se comprueba automáticamente. Devoluciones, notas de crédito y corrección de documentos ya atendidos no se implementaron. Un archivo cargado antes de un fallo de registro puede quedar huérfano: solo el administrador debe revisar su retirada, después de descartar referencias válidas. El entorno local imprime un aviso de Node obsoleto de Supabase; antes del despliegue debe usarse la versión compatible establecida en README y comprobarla en el entorno de publicación.

