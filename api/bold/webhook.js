const crypto = require('crypto');
const { safeEqualHex, sanitizeText } = require('./_shared');

// Disable Vercel automatic body parser so we can verify HMAC against exact raw body bytes
module.exports.config = {
  api: {
    bodyParser: false
  }
};

function readRawBody(req, maxBytes = 256 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function isSafeHttpsWebhook(rawUrl) {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

async function notifyOwnerWebhook(webhookUrl, payload) {
  if (!isSafeHttpsWebhook(webhookUrl)) return;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
  } catch (err) {
    console.error('Order notification webhook failed:', err.message);
  } finally {
    clearTimeout(timer);
  }
}

async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Método no permitido' });
  }

  const secretKey = String(process.env.BOLD_SECRET_KEY || '').trim();
  if (!secretKey) {
    console.error('Missing BOLD_SECRET_KEY in environment variables');
    return res.status(503).json({ error: 'Configuración incompleta en el servidor' });
  }

  let rawBuffer;
  try {
    if (Buffer.isBuffer(req.body)) {
      rawBuffer = req.body;
    } else if (typeof req.body === 'string') {
      rawBuffer = Buffer.from(req.body, 'utf8');
    } else if (req.body && typeof req.body === 'object') {
      rawBuffer = Buffer.from(JSON.stringify(req.body), 'utf8');
    } else {
      rawBuffer = await readRawBody(req);
    }
  } catch (err) {
    if (err.message === 'PAYLOAD_TOO_LARGE') {
      return res.status(413).json({ error: 'Payload demasiado grande' });
    }
    return res.status(400).json({ error: 'No se pudo leer el cuerpo de la petición' });
  }

  const incomingSignature = String(req.headers['x-bold-signature'] || '').trim();
  if (!incomingSignature) {
    return res.status(401).json({ error: 'Firma x-bold-signature ausente' });
  }

  // Official Bold webhook verification: HMAC-SHA256(secretKey, base64(rawBody)) in hex
  const base64Body = rawBuffer.toString('base64');
  const expectedSignature = crypto
    .createHmac('sha256', secretKey)
    .update(base64Body, 'utf8')
    .digest('hex');

  if (!safeEqualHex(expectedSignature, incomingSignature)) {
    console.warn('Invalid Bold webhook signature');
    return res.status(401).json({ error: 'Firma digital inválida' });
  }

  let event;
  try {
    event = JSON.parse(rawBuffer.toString('utf8'));
  } catch {
    return res.status(400).json({ error: 'JSON inválido' });
  }

  const eventType = sanitizeText(event.type, 50);
  const eventId = sanitizeText(event.id, 80);
  const data = event.data && typeof event.data === 'object' ? event.data : {};
  const paymentId = sanitizeText(data.payment_id, 80);
  const reference = sanitizeText(data.metadata && data.metadata.reference, 80);
  const paymentMethod = sanitizeText(data.payment_method, 40);
  const amountTotal = data.amount && Number(data.amount.total);
  const currency = sanitizeText(data.amount && data.amount.currency, 10).toUpperCase();

  console.info('Bold webhook verified', {
    eventId,
    eventType,
    paymentId,
    reference,
    amountCop: Number.isFinite(amountTotal) ? amountTotal : 0,
    currency,
    paymentMethod
  });

  // Notify merchant webhook (e.g. n8n) when sale is approved with valid COP amount
  const webhookUrl = String(process.env.ORDER_NOTIFICATION_WEBHOOK_URL || '').trim();
  const hasValidAmount = Number.isFinite(amountTotal) && amountTotal > 0;
  if (webhookUrl && eventType === 'SALE_APPROVED' && hasValidAmount && currency === 'COP') {
    await notifyOwnerWebhook(webhookUrl, {
      event: 'order.paid',
      provider: 'bold',
      store: 'Mundo de las Tenis',
      eventId,
      invoice: reference,
      paymentId,
      amountCop: Math.round(amountTotal),
      currency,
      paymentMethod: paymentMethod || 'Bold',
      eventType
    });
  }

  return res.status(200).json({ received: true });
}

module.exports = handler;
module.exports.config = {
  api: {
    bodyParser: false
  }
};
