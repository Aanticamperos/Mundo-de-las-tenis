const crypto = require('crypto');
const { parseFormOrJsonBody, safeEqualHex, sanitizeText } = require('./_shared');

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

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Método no permitido' });
  }

  const custId = String(process.env.EPAYCO_CUST_ID || '').trim();
  const pKey = String(process.env.EPAYCO_P_KEY || '').trim();
  const isTestMode = String(process.env.EPAYCO_TEST || 'true').trim().toLowerCase() !== 'false';

  if (!custId || !pKey) {
    console.error('Missing EPAYCO_CUST_ID or EPAYCO_P_KEY in environment variables');
    return res.status(503).json({ error: 'Configuración incompleta en el servidor' });
  }

  const data = parseFormOrJsonBody(req);

  const xRefPayco = String(data.x_ref_payco || '').trim();
  const xTransactionId = String(data.x_transaction_id || '').trim();
  const xAmount = String(data.x_amount || '').trim();
  const xCurrencyCode = String(data.x_currency_code || '').trim().toUpperCase();
  const xSignature = String(data.x_signature || '').trim();
  const xResponse = sanitizeText(data.x_response, 40);
  const xCodResponse = sanitizeText(data.x_cod_response, 10);
  const xInvoice = sanitizeText(data.x_id_invoice, 60);
  const xTestRequest = String(data.x_test_request || '').trim().toUpperCase();
  const xFranchise = sanitizeText(data.x_franchise, 40);
  const xReason = sanitizeText(data.x_response_reason_text, 160);
  const xErrorCode = sanitizeText(data.x_errorcode, 40);

  if (!xRefPayco || !xTransactionId || !xAmount || !xCurrencyCode || !xSignature) {
    return res.status(400).json({ error: 'Parámetros de confirmación incompletos' });
  }

  // Official ePayco SHA-256 signature verification
  const rawSignature = `${custId}^${pKey}^${xRefPayco}^${xTransactionId}^${xAmount}^${xCurrencyCode}`;
  const expectedSignature = crypto.createHash('sha256').update(rawSignature, 'utf8').digest('hex');

  if (!safeEqualHex(expectedSignature, xSignature)) {
    console.warn('Invalid ePayco signature', { invoice: xInvoice, ref: xRefPayco });
    return res.status(400).json({ error: 'Firma digital inválida' });
  }

  if (xCurrencyCode !== 'COP') {
    console.warn('Unexpected currency code', { invoice: xInvoice, ref: xRefPayco, currency: xCurrencyCode });
    return res.status(400).json({ error: 'Moneda no permitida' });
  }

  const numericAmount = Number(xAmount);
  if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
    console.warn('Invalid transaction amount', { invoice: xInvoice, ref: xRefPayco });
    return res.status(400).json({ error: 'Monto inválido' });
  }

  const isIncomingTest = xTestRequest === 'TRUE' || xTestRequest === '1';
  if (!isTestMode && isIncomingTest) {
    console.warn('Rejected test transaction in production mode', { invoice: xInvoice, ref: xRefPayco });
    return res.status(400).json({ error: 'Transacción de prueba rechazada en producción' });
  }

  // Structured non-sensitive audit log
  console.info('ePayco confirmation verified', {
    invoice: xInvoice,
    refPayco: xRefPayco,
    transactionId: xTransactionId,
    amountCop: numericAmount,
    response: xResponse,
    code: xCodResponse,
    reason: xReason,
    errorCode: xErrorCode,
    franchise: xFranchise,
    isTest: isIncomingTest
  });

  // Notify merchant webhook (e.g., n8n) when payment is accepted (code 1)
  const webhookUrl = String(process.env.ORDER_NOTIFICATION_WEBHOOK_URL || '').trim();
  if (webhookUrl && (xCodResponse === '1' || xResponse.toLowerCase() === 'aceptada')) {
    await notifyOwnerWebhook(webhookUrl, {
      event: 'order.paid',
      store: 'Mundo de las Tenis',
      invoice: xInvoice,
      refPayco: xRefPayco,
      transactionId: xTransactionId,
      amountCop: numericAmount,
      currency: xCurrencyCode,
      paymentMethod: xFranchise || 'ePayco',
      response: xResponse,
      isTest: isIncomingTest,
      shippingSummary: sanitizeText(data.x_extra1, 200),
      notes: sanitizeText(data.x_extra2, 200),
      itemsMeta: sanitizeText(data.x_extra3, 250),
      customer: {
        name: sanitizeText(data.x_customer_name, 100),
        lastname: sanitizeText(data.x_customer_lastname, 100),
        email: sanitizeText(data.x_customer_email, 120),
        phone: sanitizeText(data.x_customer_movil || data.x_customer_phone, 20),
        city: sanitizeText(data.x_customer_city, 60)
      }
    });
  }

  return res.status(200).json({ received: true });
};
