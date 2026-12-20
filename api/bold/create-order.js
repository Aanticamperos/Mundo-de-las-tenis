const crypto = require('crypto');
const {
  MAX_CART_ITEMS,
  MAX_ITEM_QTY,
  loadCatalogMap,
  sanitizeText,
  isValidEmail,
  sanitizeDigits,
  getSiteUrl,
  isAllowedOrigin,
  generateInvoiceId,
  getShippingFlatCop,
  readJsonBody
} = require('./_shared');

const ALLOWED_DOC_TYPES = new Set(['CC', 'CE', 'NIT', 'PP', 'TI']);

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Método no permitido' });
  }

  if (!isAllowedOrigin(req)) {
    return res.status(403).json({ error: 'Origen no autorizado' });
  }

  const apiKey = String(process.env.BOLD_API_KEY || '').trim();
  const secretKey = String(process.env.BOLD_SECRET_KEY || '').trim();

  if (!apiKey || !secretKey) {
    return res.status(503).json({
      error: 'La pasarela de pagos Bold aún no tiene configuradas sus llaves en Vercel (BOLD_API_KEY / BOLD_SECRET_KEY).',
      code: 'BOLD_NOT_CONFIGURED'
    });
  }

  const body = readJsonBody(req);
  if (!body || typeof body !== 'object') {
    return res.status(400).json({ error: 'Cuerpo JSON inválido' });
  }

  const rawItems = Array.isArray(body.items) ? body.items : [];
  if (rawItems.length < 1 || rawItems.length > MAX_CART_ITEMS) {
    return res.status(400).json({ error: 'El carrito debe contener entre 1 y 20 referencias.' });
  }

  const rawCustomer = body.customer && typeof body.customer === 'object' ? body.customer : {};
  const fullName = sanitizeText(rawCustomer.fullName, 100);
  const docType = sanitizeText(rawCustomer.docType, 5).toUpperCase();
  const docNumber = sanitizeDigits(rawCustomer.docNumber, 15);
  const email = sanitizeText(rawCustomer.email, 120).toLowerCase();
  const phone = sanitizeDigits(rawCustomer.phone, 15);
  const department = sanitizeText(rawCustomer.department, 60);
  const city = sanitizeText(rawCustomer.city, 60);
  const address = sanitizeText(rawCustomer.address, 140);
  const notes = sanitizeText(rawCustomer.notes, 200);

  if (fullName.length < 3) {
    return res.status(400).json({ error: 'Ingresa tu nombre completo.' });
  }
  if (!ALLOWED_DOC_TYPES.has(docType)) {
    return res.status(400).json({ error: 'Tipo de documento inválido.' });
  }
  if (docNumber.length < 5 || docNumber.length > 15) {
    return res.status(400).json({ error: 'Número de documento inválido.' });
  }
  if (!isValidEmail(email)) {
    return res.status(400).json({ error: 'Ingresa un correo electrónico válido.' });
  }
  if (phone.length < 7 || phone.length > 15) {
    return res.status(400).json({ error: 'Ingresa un número de WhatsApp o celular válido.' });
  }
  if (department.length < 2 || city.length < 2 || address.length < 5) {
    return res.status(400).json({ error: 'Completa departamento, ciudad y dirección de entrega.' });
  }

  let catalog;
  try {
    catalog = loadCatalogMap();
  } catch (err) {
    console.error('Error loading catalog on server:', err.message);
    return res.status(500).json({ error: 'No se pudo cargar el catálogo en el servidor.' });
  }

  const MAX_ORDER_TOTAL_COP = 20000000;
  const mergedMap = new Map();

  for (const entry of rawItems) {
    if (!entry || typeof entry !== 'object') {
      return res.status(400).json({ error: 'Formato de producto inválido en el carrito.' });
    }
    const id = sanitizeText(entry.id, 120);
    const size = sanitizeText(entry.size, 10);
    const qty = Number(entry.quantity);

    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_ITEM_QTY) {
      return res.status(400).json({ error: `Cantidad inválida para la referencia ${id || 'seleccionada'}.` });
    }

    const dedupeKey = `${id}__${size}`;
    const nextQty = (mergedMap.get(dedupeKey)?.quantity || 0) + qty;
    if (nextQty > MAX_ITEM_QTY) {
      return res.status(400).json({ error: `La cantidad máxima por referencia y talla es ${MAX_ITEM_QTY}.` });
    }
    mergedMap.set(dedupeKey, { id, size, quantity: nextQty });
  }

  const verifiedItems = [];
  let subtotalCop = 0;

  for (const entry of mergedMap.values()) {
    const { id, size, quantity: qty } = entry;
    const product = catalog.get(id);
    if (!product) {
      return res.status(400).json({ error: `Una de las referencias del carrito ya no existe en el catálogo (${id}).` });
    }

    if (product.sizes.length > 0 && !product.sizes.includes(size)) {
      return res.status(400).json({ error: `La talla ${size} no está disponible para ${product.nombre}.` });
    }

    const lineTotal = product.priceCop * qty;
    subtotalCop += lineTotal;
    verifiedItems.push({
      id: product.id,
      nombre: product.nombre,
      size,
      quantity: qty,
      unitPriceCop: product.priceCop,
      lineTotalCop: lineTotal
    });
  }

  if (subtotalCop <= 0 || subtotalCop > MAX_ORDER_TOTAL_COP) {
    return res.status(400).json({ error: 'El total del pedido no es válido.' });
  }

  const shippingCop = getShippingFlatCop();
  const totalCop = subtotalCop + shippingCop;
  const orderId = generateInvoiceId();
  const currency = 'COP';
  const amount = String(totalCop);
  const siteUrl = getSiteUrl(req);

  // Official Bold integrity signature: SHA256(orderId + amount + currency + secretKey)
  const integritySignature = crypto
    .createHash('sha256')
    .update(`${orderId}${amount}${currency}${secretKey}`, 'utf8')
    .digest('hex');

  const descriptionText = verifiedItems
    .map((item) => `${item.quantity}x ${item.nombre} T${item.size}`)
    .join(', ')
    .slice(0, 100);

  return res.status(200).json({
    orderId,
    order: {
      items: verifiedItems,
      subtotalCop,
      shippingCop,
      totalCop,
      currency
    },
    boldConfig: {
      orderId,
      currency,
      amount,
      apiKey,
      integritySignature,
      description: descriptionText || 'Pedido Mundo de las Tenis',
      redirectionUrl: `${siteUrl}/respuesta/`,
      customerData: JSON.stringify({
        email,
        fullName,
        phone: phone.startsWith('57') ? phone.slice(2) : phone,
        dialCode: '+57',
        documentNumber: docNumber,
        documentType: docType
      }),
      billingAddress: JSON.stringify({
        address,
        city,
        state: department,
        country: 'CO'
      }),
      extraData1: sanitizeText(`${city}, ${department} - ${address}`, 120),
      extraData2: sanitizeText(notes || 'Sin notas', 120)
    }
  });
};
