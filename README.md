# Inventario Multialmacén de Distribuciones Dyno

Aplicación web para gestionar las existencias de Distribuciones Dyno S.C.R.L.
El catálogo de productos es compartido y cada almacén lleva su propio saldo.
El sistema permite empezar con los almacenes O10, G9 e I7 y dar de alta más
sucursales a medida que la empresa las necesite.

## Operación de almacén

- Registrar entradas, salidas y transferencias entre sucursales.
- Consultar el historial de movimientos y el Kardex valorizado por promedio ponderado.
- Configurar el stock mínimo por producto y almacén y consultar alertas de reposición.
- Solicitar ajustes de inventario para que el gerente los revise y apruebe o rechace.
- Generar reportes de inventario en PDF y Excel.

Proyecto de Fin de Carrera de Ingeniería de Sistemas, Universidad Católica de Santa María.

## Tecnología

| Capa | Herramienta |
| --- | --- |
| Presentación | Astro 7 + React 19 + Tailwind CSS 4 |
| Estado | nanostores |
| Datos y autenticación | Supabase (PostgreSQL + Auth + RLS) |
| Reportes | jsPDF + jspdf-autotable, read-excel-file / write-excel-file |
| Calidad | ESLint + eslint-plugin-sonarjs, Vitest, GitHub Actions |

## Estructura

```
src/
  components/        Pantallas (Dashboard, Productos, Movimientos, Kardex, Ajustes, Reportes, Sucursales)
  components/modals/ Ventanas de registro (producto, movimiento, transferencia, ajuste)
  components/ui/     Elementos reutilizables
  hooks/             Hooks de React
  stores/            Estado: autenticación, inventario, sucursales, ajustes, configuración
  lib/               Reglas del inventario (funciones puras), permisos, reportes, cliente Supabase
  lib/__tests__/     Pruebas unitarias (Vitest)
db/schema.sql        Modelo de datos, funciones, triggers y políticas RLS
db/seed_inicial.sql  Sucursales y categorías iniciales
db/__tests__/        Pruebas del modelo de datos sobre PostgreSQL (PGlite)
.github/workflows/   Integración continua
```

## Puesta en marcha

Requiere Node.js 22.23.4 o superior.

1. En Supabase, ejecutar `db/schema.sql`, `db/seed_inicial.sql` y las migraciones de `db/migrations/` en orden numérico en el SQL Editor.
2. En **Authentication → Providers → Email**, desactivar *Allow new users to sign up*.
3. Crear los usuarios en **Authentication → Users** y registrar su perfil
   (rol `GERENTE` o `ENCARGADO` con su sucursal) en la tabla `perfiles`.
4. Copiar `.env.example` como `.env`. En `PUBLIC_SUPABASE_URL`, colocar la URL
   del proyecto. En `PUBLIC_SUPABASE_ANON_KEY`, colocar la clave pública
   de Supabase (publishable o anon).
5. Instalar y ejecutar la aplicación.

```bash
npm ci
npm run dev
```

Para habilitar la recuperación de contraseña en desarrollo, agrega
`http://localhost:3000/restablecer-contrasena/` en
**Authentication → URL Configuration → Redirect URLs** de Supabase. Usa la
misma dirección y puerto con los que abres la aplicación en el navegador.

Para una base anterior, identifica primero las migraciones ya aplicadas. La migración
[`db/migrations/001_permisos_de_inventario.sql`](db/migrations/001_permisos_de_inventario.sql)
actualiza los permisos conservando los datos; las migraciones comerciales se detallan más abajo.

## Comandos

| Comando | Qué hace |
| --- | --- |
| `npm run dev` | Servidor de desarrollo en el puerto 3000 |
| `npm run lint` | Análisis estático (ESLint + reglas de SonarQube) |
| `npm run typecheck` | Verificación de tipos con `astro check` |
| `npm test` | Pruebas unitarias y del esquema de base de datos |
| `npm run test:coverage` | Pruebas con cobertura (mínimo 60 % en `src/lib`) |
| `npm run build` | Compilación del sitio estático en `dist/` |

## Roles

| Acción | Encargado | Gerente |
| --- | --- | --- |
| Registrar entradas, salidas y transferencias | Su sucursal | Todas |
| Solicitar ajustes | Sí | Sí |
| Aprobar o rechazar ajustes | No | Sí |
| Registrar y editar productos | Sí | Sí |
| Gestionar sucursales | No | Sí |
| Consultar Kardex y reportes | Sí | Sí |


## Compras y ventas con comprobante

La versión actual registra compras y ventas con una boleta o factura existente. No emite comprobantes electrónicos ni procesa pagos.

- Un formulario reúne almacén, tipo, serie, número, fecha, proveedor o cliente, productos, cantidades, costo o precio y total digitado.
- Es obligatorio adjuntar PDF, JPG o PNG no vacío de hasta 10 MB. El sistema comprueba el archivo permitido, pero no lee ni autentica su contenido.
- Registrar operación guarda cabecera, líneas y movimientos conjuntamente en PostgreSQL. La carga del archivo en Storage es una operación separada.
- El comprobante no puede duplicarse por emisor, tipo, serie y número. La migración 008 permite reintentar una solicitud idéntica sin generar otro movimiento; rechaza reutilizarla con datos diferentes.
- La compra incrementa el stock; la venta lo descuenta al costo promedio del Kardex, que es distinto del precio de venta.
- La venta muestra el saldo del almacén y bloquea el exceso. La base vuelve a comprobarlo al guardar, incluso si otra sesión consumió las existencias.
- El total calculado no se muestra durante el ingreso. Al confirmar se compara con el total digitado, con tolerancia de S/ 0.01. Una diferencia permite Corregir o Registrar para revisión.
- El control Para revisar señala diferencia de total, monto superior al umbral o salida superior al 80 % del saldo previo o que lo agota. Exactamente 80 % no activa esa regla.
- Solo el gerente marca Verificado u Observado desde los historiales de Compras y Ventas, con autor, fecha y nota. La revisión no modifica el stock ni revierte movimientos. No hay integración con SUNAT.
- El Kardex y el historial enlazan el comprobante y permiten descargar su respaldo privado según los permisos.

El detalle conserva la atención parcial de documentos anteriores. Una recepción o despacho posterior solo registra la cantidad pendiente y mantiene los controles documentales y de stock.

### Instalación y actualización de datos

Para una instalación nueva, ejecutar esquema, semilla y migraciones 001 a 008 en orden. Para una base existente, respaldar base y archivos, identificar las migraciones ya aplicadas y ensayar solo las faltantes sobre una copia. No volver a ejecutar esquema ni semilla sobre una base en uso.

Las migraciones 002 a 008 incorporan comprobantes, archivos privados, revisión, privilegios, registro unificado, adjunto obligatorio y reintentos idénticos. Los movimientos históricos no reciben comprobantes inventados. La interfaz anterior de entradas y salidas libres no es compatible con las reglas nuevas.

La actualización del repositorio no ejecuta estas migraciones ni cambia la base o las variables de Vercel. La preparación y recuperación se describen en [guía de paso a la base original](docs/REVISION_Y_PASO_A_BASE_ORIGINAL.md), cuyo corte histórico es el 19/11/2026.

### Ejecución local

Copiar `.env.example` a `.env.development.local`, completar la URL y clave pública del proyecto autorizado y agregar `PUBLIC_APP_ENV=pruebas` para identificar los ensayos. Las credenciales y archivos de entorno reales no se incluyen en Git. Nunca colocar claves administrativas en variables `PUBLIC_`.

Ejecutar `npm ci` y `npm run dev`, o usar `INICIAR-DYNO.cmd` después de preparar el archivo de entorno. La aplicación local necesita Internet para conectarse a Supabase; no es una copia sin conexión. Para recuperar contraseña, autorizar en Supabase la dirección y puerto utilizados.

### Verificación

Ejecutar `npm run lint`, `npm run typecheck`, `npm test` y `npm run build`. La suite incluye cálculos, permisos, totales, alertas, auditoría, paginación y reglas SQL de comprobantes mediante PGlite. Storage se simula en estas pruebas; la autenticidad del adjunto y el comportamiento del servicio real requieren controles distintos.

El bucket `comprobantes` es privado. Un fallo después de cargar un archivo puede dejar un objeto sin documento: su limpieza corresponde al administrador, tras descartar referencias válidas. No se modifican ni borran movimientos para cuadrar diferencias; se conserva el historial y se sigue el procedimiento autorizado.

Los documentos de `docs/` conservan los cortes y ensayos de desarrollo de noviembre; sus estados y recuentos históricos no sustituyen una comprobación actual de producción.
