# Ensayo de comprobantes con sustento y revisión

## Preparación

Este flujo se ensaya primero en una copia de pruebas de Supabase. El servidor local usa la URL configurada en .env: localhost no significa base aislada. No cambiar la base publicada para visualizar pantallas. No se aplicaron migraciones remotas durante este trabajo.

Respaldar y conciliar el inventario antes de actualizar. Sobre la copia, verificar 001 y ejecutar una sola vez 002, 003, 004 y 005 en ese orden. Configurar el proyecto local con las credenciales públicas de la copia y reiniciar el servidor. No ejecutar nuevamente schema.sql sobre una base existente. Para una instalación vacía: schema.sql, seed_inicial.sql y migraciones en orden. Verificar también autenticación y perfiles de pruebas.

Requeridos: gerente activo, encargado activo con almacén asignado, producto activo con unidad conocida y comprobante de muestra con cantidades legibles. Foto JPG/PNG para papel o PDF para documento electrónico, máximo 10 MB. Un documento de prueba debe identificarse como tal; los ejemplos no tienen validez fiscal. No se necesita un documento auténtico para los ensayos automatizados.

## Caso A: documento de 6 cajas y recepción física de 5

1. Como encargado, abrir Movimientos > Recepción / despacho > Nueva entrada: registrar comprobante.
2. Transcribir tipo, serie, número, fecha, emisor y proveedor. El encargado solo debe disponer de su almacén. Seleccionar el producto y 6 cajas documentadas a S/ 20. Adjuntar el sustento y confirmar la transcripción.
3. Guardar: aún no se cambia el stock. Se abre el detalle para continuar.
4. Registrar 5 como cantidad recibida. Comprobar el saldo anterior + 5 en almacén y Kardex. El detalle debe mostrar documentado 6, recibido 5 y pendiente 1. Se conservan fecha del documento y fecha del movimiento por separado.
5. Intentar recibir 2 adicionales: debe bloquearse, sin otro movimiento.
6. Como gerente, buscar por fecha de registro en Movimientos y por código del producto o serie-número. Abrir el comprobante y descargar la copia para compararla.
7. Guardar OBSERVADO con comentario: documento por 6, recibidas 5; consultar entrega pendiente. Verificar usuario, fecha y copia de cantidades 6/5. El stock no cambia por la revisión.
8. Recibir la caja restante como encargado. La observación antigua conserva las cantidades 6/5; el documento muestra 6/6 y avisa que hay nuevos movimientos por revisar.
9. Actualizar como gerente y guardar nueva conformidad con explicación de cómo se aclaró la diferencia. Deben mantenerse ambas revisiones.

Si el proveedor confirma que nunca llegará la diferencia o hay un error de transcripción, no inventar una recepción para completar. Mantener la observación y tramitar el sustento de corrección. Devoluciones, notas de crédito y edición correctiva de comprobantes ya atendidos quedan pendientes de diseño.

## Caso B: venta y despacho

Registrar una venta con el comprobante electrónico o foto, cantidad 2 y precio S/ 35. Despachar 1 desde el almacén autorizado. Debe bajar el stock en 1, quedar 1 pendiente y conservarse el precio de venta en el documento; el costo del Kardex se calcula por promedio, no se reemplaza por S/ 35. Probar también un despacho sin stock: debe bloquearse. El registro no cobra ni emite comprobantes fiscales.

## Controles y evidencias

- Documento duplicado por emisor, tipo, serie y número normalizados: rechazar.
- Archivo ilegible: observar y solicitar aclaración; no asumir lectura automática.
- Sin archivo o sin confirmación de transcripción: impedir el alta.
- Encargado intenta otra sucursal o guardar revisión: rechazar también en la base.
- Gerente revisa con una pantalla anterior a una nueva recepción: bloquear hasta actualizar.
- Reintentar la misma operación o revisión: no duplicar.
- Dos sesiones reciben el último saldo pendiente a la vez: ensayar en Supabase real y comprobar que nunca se excede. Esta concurrencia no se acredita con las pruebas locales seriales.
- Archivo privado: comprobar descarga autorizada, acceso anónimo bloqueado y archivos sin sobrescritura.
- Registros históricos y saldos originales: conservar y conciliar.

Capturar formulario del sustento, recepción 5/6, movimiento vinculado, Kardex, revisión observada, recepción final y segunda revisión. Cada captura debe identificarse por caso y resultado, sin tratar estas instrucciones como evidencia de ejecución.

## Alcance comprobado localmente

Pruebas del modelo con PGlite y tablas de Storage simuladas; revisión visual con datos ficticios, sin enviar archivos ni confirmar operaciones contra Supabase. La carga/descarga del servicio real, concurrencia de sesiones y aceptación de la empresa siguen pendientes.


## Preparación del proyecto aislado (18/11/2026)

Proyecto `dyno-pruebas`: esquema, semilla y migraciones 001–005 instalados. Catálogo de ensayo preparado con los códigos DN00287, DN00280 y DN00283; no se han cargado clientes ni el comprobante real. Configuración local separada mediante .env.development.local; .env y Vercel siguen conservando el proyecto anterior. Pendiente crear cuentas con contraseña bajo control del usuario y asignar perfiles, preparar stock de ensayo y realizar la prueba de archivo.

El PDF enviado corresponde a una venta emitida por Dyno, boleta BB01-0000615, de 23/06/2026. Contiene tres líneas de una caja, precios de venta S/ 240, S/ 220 y S/ 90, total S/ 550. Son precios de venta por caja, no costos de compra. El nombre del cliente, su documento y el RUC del emisor están ocultos visualmente: no transcribir el texto subyacente como si fuera visible. Para el ensayo se deben definir datos ficticios o pedir los datos que el usuario decida proporcionar; no certificar autenticidad ni validación fiscal a partir del texto impreso.


Cuenta de gerente de pruebas creada y perfil GERENTE activo verificado: gerente.dyno@example.com. La contraseña permanece bajo control del usuario. Catálogo preparado; aún no se registraron entradas ni ventas. El siguiente paso es entrar en la app local y registrar la compra simulada PR01-1, con tres cajas de cada código y costos ficticios S/ 160, S/ 150 y S/ 60 respectivamente. Su PDF temporal está en tmp/pdfs/compra-simulada-PR01-1.pdf y lleva la indicación SIN VALIDEZ FISCAL. Recibir estas cantidades desde la aplicación antes de ensayar la venta de una caja de cada producto. El documento real de venta no se ha subido todavía.


## Recorrido actual: revisión integrada en el historial

1. Registrar la compra o venta con sus datos y comprobante. Guardar comprobante cierra el formulario y vuelve al historial; no abre recepción ni revisión automáticamente.
2. Abrir Ver / recibir o Ver / despachar y confirmar la cantidad física. Esta confirmación es la que cambia el stock y el Kardex, sin exigir revisión previa del gerente.
3. En el historial, Recepción o Despacho indica el avance físico; Revisión indica Sin revisar, Revisado u Observado. Ambos estados son independientes.
4. Como gerente, filtrar por revisión y fecha de registro en Compras o Ventas. Pulsar el indicador de Revisión del comprobante para abrir su comparación y archivo.
5. Marcar revisado guarda una constancia con comentario estándar, usuario, fecha y copia de cantidades. Dejar observación pide únicamente un comentario. El stock no cambia por ninguna de esas acciones.
6. Confirmar un movimiento posterior debe volver a Sin revisar, conservando todas las revisiones anteriores. El encargado ve el estado pero no puede cambiarlo; el servidor conserva el control por rol.
7. Comprobar que el menú separado Revisiones ya no aparece y que guardar el comprobante no abre otra ventana.

Comprobación visual efectuada en la base de pruebas con los registros existentes PR01-1 y PR02-1: indicadores Observado y Revisado conservados, filtro Observados selecciona PR01-1, comparación accesible desde la columna y mismos filtros disponibles en Ventas. No se modificaron movimientos ni revisiones durante la inspección.
