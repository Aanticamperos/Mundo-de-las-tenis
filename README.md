# Mundo de las Tenis

Tienda estática con carrito y cierre de pedido por WhatsApp.

## Administrar productos con Excel

1. Abre `catalogo.csv` usando Excel.
2. Cada fila es un producto. Conserva los nombres de las columnas.
3. Para las tallas usa el separador `|`: `38|39|40|41`.
4. En `imagen` pega una URL pública de la foto, o una ruta como `imagenes/mi-tenis.jpg` si subes la foto a una carpeta `imagenes` junto a la web.
5. Guarda como **CSV UTF-8 (delimitado por comas)** y reemplaza el archivo `catalogo.csv`.
6. Recarga la tienda: el catálogo nuevo aparecerá automáticamente.

## Abrir la tienda

Para que el navegador lea el catálogo, ábrela con un servidor local (por ejemplo, la extensión **Live Server** de VS Code) y entra en `index.html`. También puedes publicar esta carpeta en Netlify, Vercel o GitHub Pages.

El número de WhatsApp está configurado como `321 743 0829` y el Instagram como `@mundodelastenis` en `app.js` e `index.html`.

## Páginas legales

La tienda incluye estas rutas estáticas:

- `/politica-de-privacidad/`
- `/terminos-y-condiciones/`
- `/eliminacion-de-datos/`

Antes de publicarlas como versión jurídica definitiva, completa en `legal-config.js` los campos `legalResponsibleName` y `contactEmail` con la razón social o nombre completo del responsable del tratamiento y el correo para consultas de protección de datos. No se agregaron esos datos porque no estaban presentes en el proyecto. El WhatsApp comercial ya confirmado está centralizado en ese mismo archivo.

Al publicar en GitHub Pages, Netlify, Vercel u otro hosting estático, conserva las carpetas de estas rutas y sus archivos `index.html`; así funcionarán tanto desde el footer como al abrir cada URL directamente.

## Administrar precios y descuentos por zapatilla

La tienda incluye el apartado privado `/gestion-descuentos/` protegido con token de GitHub para ajustar el precio base o activar descuentos por referencia sin modificar la estructura de `catalogo.csv`:

1. Entra a `/gestion-descuentos/` e ingresa un **Fine-grained personal access token** de GitHub con permiso **Contents: Read and write** sobre `Aanticamperos/Mundo-de-las-tenis`.
2. Busca la zapatilla y ajusta su **Precio normal**, el **% de descuento** o el **Precio con descuento**.
3. Pulsa **Vista previa** para comprobar cómo queda en la tienda.
4. Pulsa **Publicar en la tienda** para actualizar `descuentos.json` directamente en GitHub (o descárgalo manualmente si lo prefieres).

## Despliegue en Vercel y pagos con Bold

La tienda incluye un checkout tipo Shopify en `/checkout/`, comprobante en `/respuesta/` y funciones serverless seguras en `/api/bold/`.

### 1. Variables de entorno en Vercel
En **Vercel → Project Settings → Environment Variables** configura los valores de tu archivo `.env.example` (sin subir llaves reales al repositorio):

- `BOLD_API_KEY` — Tu **Llave de identidad** de Bold.
- `BOLD_SECRET_KEY` — Tu **Llave secreta** de Bold (solo en el servidor; firma el botón con `SHA-256` y valida webhooks con `HMAC-SHA256`).
- `SITE_URL` — `https://mundodelastenis.online`
- `SHIPPING_FLAT_COP` — Costo fijo de envío en COP (`0` si es gratis o se coordina aparte).
- `ORDER_NOTIFICATION_WEBHOOK_URL` *(opcional)* — URL HTTPS (por ejemplo de n8n) para recibir alertas cuando Bold confirme `SALE_APPROVED`.

### 2. Webhook en Bold
En el panel de **Bold → Integraciones → Webhooks** configura:
- **URL del webhook (POST):** `https://mundodelastenis.online/api/bold/webhook`

### 3. Seguridad integrada
- Los precios, tallas, subtotal y total **siempre se recalculan en el servidor** desde `catalogo.csv` + `descuentos.json`.
- Firma de integridad **`SHA256(orderId + amount + currency + secretKey)`** calculada en el servidor para impedir manipulación de montos.
- El webhook `/api/bold/webhook` verifica `x-bold-signature` (`HMAC-SHA256` en Base64 del raw body con `timingSafeEqual`).
- Cabeceras de seguridad (`HSTS`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`) en `vercel.json`.


