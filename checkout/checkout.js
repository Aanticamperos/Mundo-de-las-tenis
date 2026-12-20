(() => {
  const WHATSAPP = '573217430829';

  function $(selector) {
    return document.querySelector(selector);
  }

  function priceNumber(value) {
    const digits = String(value || '').replace(/[^\d]/g, '');
    const num = Number(digits);
    return Number.isFinite(num) && num > 0 ? Math.round(num) : 0;
  }

  function peso(value) {
    return '$ ' + Math.round(Number(value) || 0).toLocaleString('es-CO');
  }

  function readCart() {
    try {
      const parsed = JSON.parse(localStorage.getItem('mdt-cart') || '[]');
      return Array.isArray(parsed) ? parsed.filter((i) => i && i.id && i.quantity > 0) : [];
    } catch {
      return [];
    }
  }

  function safeImageSrc(raw) {
    const src = String(raw || '').trim();
    if (!src) return '../favicon.svg';
    if (/^https?:\/\//i.test(src) || src.startsWith('/')) return src;
    if (src.startsWith('../') || src.startsWith('./')) return src;
    return '../' + src.replace(/^\/+/, '');
  }

  function showError(message) {
    const el = $('#checkoutError');
    if (!el) return;
    el.textContent = message;
    el.hidden = false;
  }

  function clearError() {
    const el = $('#checkoutError');
    if (!el) return;
    el.textContent = '';
    el.hidden = true;
  }

  function renderSummary(cart, serverOrder = null) {
    const container = $('#summaryItems');
    container.textContent = '';

    const items = serverOrder ? serverOrder.items : cart;
    let totalQty = 0;
    let subtotal = 0;

    items.forEach((item) => {
      const qty = Math.max(1, Number(item.quantity) || 1);
      totalQty += qty;
      const unitPrice = serverOrder ? item.unitPriceCop : priceNumber(item.precio);
      const lineTotal = serverOrder ? item.lineTotalCop : unitPrice * qty;
      subtotal += lineTotal;

      const row = document.createElement('div');
      row.className = 'co-item';

      const img = document.createElement('img');
      const localMatch = cart.find((c) => c.id === item.id && String(c.size) === String(item.size));
      img.src = safeImageSrc(localMatch ? localMatch.imagen : item.imagen);
      img.alt = String(item.nombre || 'Zapatillas');
      img.addEventListener('error', () => {
        img.src = '../favicon.svg';
      });

      const info = document.createElement('div');
      const name = document.createElement('div');
      name.className = 'co-item-name';
      name.textContent = `${qty}x ${item.nombre || item.id}`;

      const meta = document.createElement('div');
      meta.className = 'co-item-meta';
      meta.textContent = `Talla EUR ${item.size}${localMatch && localMatch.colorway ? ` · ${localMatch.colorway}` : ''}`;

      info.appendChild(name);
      info.appendChild(meta);

      const priceEl = document.createElement('div');
      priceEl.className = 'co-item-price';
      priceEl.textContent = peso(lineTotal);

      row.appendChild(img);
      row.appendChild(info);
      row.appendChild(priceEl);
      container.appendChild(row);
    });

    $('#summaryCount').textContent = totalQty === 1 ? '1 par' : `${totalQty} pares`;
    const displaySubtotal = serverOrder ? serverOrder.subtotalCop : subtotal;
    const displayShipping = serverOrder ? serverOrder.shippingCop : null;
    const displayTotal = serverOrder ? serverOrder.totalCop : subtotal;

    $('#summarySubtotal').textContent = peso(displaySubtotal);
    $('#summaryShipping').textContent =
      displayShipping === null ? 'Calculado al pagar' : displayShipping === 0 ? 'Gratis / por confirmar' : peso(displayShipping);
    $('#summaryTotal').textContent = peso(displayTotal);
  }

  function buildWhatsappFallbackUrl(cart, customer) {
    const lines = cart.map(
      (i) => `• ${i.quantity}x ${i.nombre} — Talla EUR ${i.size} — ${i.precio}\n   Ref: ${i.id}`
    );
    const total = cart.reduce((s, i) => s + priceNumber(i.precio) * (Number(i.quantity) || 1), 0);
    const text = [
      '¡Hola, Mundo de las Tenis! 👟',
      '',
      'Quiero finalizar este pedido:',
      lines.join('\n\n'),
      '',
      `Subtotal: ${peso(total)}`,
      customer.fullName ? `Nombre: ${customer.fullName}` : '',
      customer.docNumber ? `Documento: ${customer.docType} ${customer.docNumber}` : '',
      customer.phone ? `Teléfono: ${customer.phone}` : '',
      customer.city || customer.department ? `Ciudad: ${customer.city}, ${customer.department}` : '',
      customer.address ? `Dirección: ${customer.address}` : '',
      customer.notes ? `Notas: ${customer.notes}` : ''
    ]
      .filter(Boolean)
      .join('\n');

    return `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(text)}`;
  }

  function getCustomerFromForm() {
    return {
      fullName: $('#fullName').value.trim(),
      docType: $('#docType').value.trim(),
      docNumber: $('#docNumber').value.trim(),
      email: $('#email').value.trim(),
      phone: $('#phone').value.trim(),
      department: $('#department').value.trim(),
      city: $('#city').value.trim(),
      address: $('#address').value.trim(),
      notes: $('#notes').value.trim()
    };
  }

  function init() {
    const cart = readCart();
    if (!cart.length) {
      $('#emptyCartState').hidden = false;
      $('#checkoutLayout').hidden = true;
      return;
    }

    $('#emptyCartState').hidden = true;
    $('#checkoutLayout').hidden = false;
    renderSummary(cart);

    const form = $('#checkoutForm');
    const payBtn = $('#payNowBtn');
    const waBtn = $('#fallbackWhatsappBtn');

    waBtn.addEventListener('click', () => {
      const url = buildWhatsappFallbackUrl(cart, getCustomerFromForm());
      window.open(url, '_blank', 'noopener');
    });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      clearError();

      const customer = getCustomerFromForm();
      if (!customer.fullName || !customer.docNumber || !customer.email || !customer.phone || !customer.department || !customer.city || !customer.address) {
        showError('Por favor completa todos los campos marcados con * antes de continuar.');
        return;
      }

      payBtn.disabled = true;
      const originalLabel = payBtn.textContent;
      payBtn.textContent = 'Validando pedido en el servidor...';

      try {
        const res = await fetch('/api/epayco/create-order', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            items: cart.map((item) => ({
              id: item.id,
              size: String(item.size),
              quantity: Number(item.quantity) || 1
            })),
            customer
          })
        });

        const payload = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(payload.error || 'No se pudo preparar la orden de pago.');
        }

        // Update summary with authoritative server totals
        if (payload.order) {
          renderSummary(cart, payload.order);
        }

        // Save pending invoice reference so response page can show context
        try {
          sessionStorage.setItem('mdt-last-invoice', payload.invoice || '');
        } catch {
          // ignore storage errors
        }

        if (!window.ePayco || !window.ePayco.checkout) {
          throw new Error('No se pudo cargar la librería de ePayco. Recarga la página o intenta finalizar por WhatsApp.');
        }

        const handler = window.ePayco.checkout.configure({
          key: payload.publicKey,
          test: Boolean(payload.test)
        });

        handler.open(payload.checkoutData);
      } catch (err) {
        showError(err.message || 'Ocurrió un error al iniciar el pago con ePayco.');
      } finally {
        payBtn.disabled = false;
        payBtn.textContent = originalLabel;
      }
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
