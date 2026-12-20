const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MAX_CART_ITEMS = 20;
const MAX_ITEM_QTY = 10;

function parseCSV(text) {
  const rows = [];
  let current = [];
  let value = '';
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const next = text[i + 1];
    if (c === '"' && quoted && next === '"') {
      value += '"';
      i++;
    } else if (c === '"') {
      quoted = !quoted;
    } else if (c === ',' && !quoted) {
      current.push(value);
      value = '';
    } else if ((c === '\n' || c === '\r') && !quoted) {
      if (c === '\r' && next === '\n') i++;
      current.push(value);
      if (current.some((v) => v.trim())) rows.push(current);
      current = [];
      value = '';
    } else {
      value += c;
    }
  }

  if (value || current.length) {
    current.push(value);
    rows.push(current);
  }

  const [headers = [], ...data] = rows;
  return data.map((row) =>
    Object.fromEntries(headers.map((h, idx) => [h.trim().replace(/^\uFEFF/, ''), (row[idx] || '').trim()]))
  );
}

function priceNumber(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
  }
  const digits = String(value || '').replace(/[^\d]/g, '');
  if (!digits) return 0;
  const num = Number(digits);
  return Number.isFinite(num) && num > 0 ? Math.round(num) : 0;
}

function loadCatalogMap() {
  const root = process.cwd();
  const csvPath = path.join(root, 'catalogo.csv');
  const discountsPath = path.join(root, 'descuentos.json');

  const csvText = fs.readFileSync(csvPath, 'utf8');
  const rows = parseCSV(csvText);

  let discounts = {};
  if (fs.existsSync(discountsPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(discountsPath, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        discounts = parsed;
      }
    } catch {
      discounts = {};
    }
  }

  const map = new Map();
  for (const row of rows) {
    if (!row.id || !row.nombre) continue;
    const basePrice = priceNumber(row.precio);
    const override = discounts[row.id];
    const overridePrice =
      override && typeof override === 'object'
        ? priceNumber(override.precio ?? override.precioDescuento)
        : 0;
    const finalPrice = overridePrice > 0 ? overridePrice : basePrice;
    const sizes = String(row.tallas || '')
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean);

    if (finalPrice <= 0) continue;

    map.set(row.id, {
      id: row.id,
      nombre: row.nombre.trim(),
      categoria: (row.categoria || '').trim(),
      priceCop: finalPrice,
      sizes
    });
  }

  return map;
}

function sanitizeText(value, maxLen = 120) {
  return String(value || '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 120;
}

function sanitizeDigits(value, maxLen = 20) {
  return String(value || '').replace(/\D/g, '').slice(0, maxLen);
}

function getSiteUrl(req) {
  const configured = String(process.env.SITE_URL || '').trim().replace(/\/+$/, '');
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured;
  }
  const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'mundodelastenis.online')
    .split(',')[0]
    .trim();
  const safeProto = proto === 'http' ? 'http' : 'https';
  return `${safeProto}://${host}`;
}

function isAllowedOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // Same-origin navigations or server-to-server requests
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  const configured = String(process.env.SITE_URL || '').trim();
  try {
    const originHost = new URL(origin).host;
    if (host && originHost === host) return true;
    if (configured && originHost === new URL(configured).host) return true;
  } catch {
    return false;
  }
  return false;
}

function safeEqualHex(a, b) {
  const cleanA = String(a || '').trim().toLowerCase();
  const cleanB = String(b || '').trim().toLowerCase();
  if (!cleanA || !cleanB || cleanA.length !== cleanB.length) return false;
  if (!/^[a-f0-9]+$/.test(cleanA) || !/^[a-f0-9]+$/.test(cleanB)) return false;
  return crypto.timingSafeEqual(Buffer.from(cleanA, 'hex'), Buffer.from(cleanB, 'hex'));
}

function generateInvoiceId() {
  const now = new Date();
  const datePart = now.toISOString().slice(0, 10).replace(/-/g, '');
  const randPart = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `MDT-${datePart}-${randPart}`;
}

function getShippingFlatCop() {
  const raw = Number(process.env.SHIPPING_FLAT_COP || '0');
  if (!Number.isFinite(raw) || raw < 0) return 0;
  return Math.round(raw);
}

function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string' && req.body.trim()) {
    try {
      return JSON.parse(req.body);
    } catch {
      return null;
    }
  }
  return null;
}

function parseFormOrJsonBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body;
  }
  const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body || '').trim();
  if (!raw) return {};

  const contentType = String(req.headers['content-type'] || '').toLowerCase();
  if (contentType.includes('application/json') || raw.startsWith('{')) {
    try {
      return JSON.parse(raw);
    } catch {
      return {};
    }
  }
  return Object.fromEntries(new URLSearchParams(raw).entries());
}

module.exports = {
  MAX_CART_ITEMS,
  MAX_ITEM_QTY,
  loadCatalogMap,
  sanitizeText,
  isValidEmail,
  sanitizeDigits,
  getSiteUrl,
  isAllowedOrigin,
  safeEqualHex,
  generateInvoiceId,
  getShippingFlatCop,
  readJsonBody,
  parseFormOrJsonBody
};
