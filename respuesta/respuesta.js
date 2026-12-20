(() => {
  const WHATSAPP = '573217430829';

  function $(selector) {
    return document.querySelector(selector);
  }

  function peso(value) {
    const num = Number(value);
    if (!Number.isFinite(num) || num <= 0) return '—';
    return '$ ' + Math.round(num).toLocaleString('es-CO');
  }

  function setStatus(kind, badgeText, title, subtitle) {
    const badge = $('#statusBadge');
    badge.className = `rs-badge ${kind}`;
    badge.textContent = badgeText;
    $('#statusTitle').textContent = title;
    $('#statusSubtitle').textContent = subtitle;
  }

  function updateWhatsappLink(info) {
    const lines = [
      '¡Hola, Mundo de las Tenis! 👟',
      'Acabo de realizar un pago en línea con ePayco:',
      info.invoice ? `• Pedido: ${info.invoice}` : '',
      info.refPayco ? `• Ref. ePayco: ${info.refPayco}` : '',
      info.response ? `• Estado: ${info.response}` : '',
      info.amount ? `• Valor: ${peso(info.amount)}` : ''
    ].filter(Boolean);

    $('#waConfirmBtn').href = `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(lines.join('\n'))}`;
  }

  async function init() {
    const params = new URLSearchParams(window.location.search);
    const rawRef = (params.get('ref_payco') || '').trim();

    // Strict allowlist to avoid path traversal / SSRF
    if (!rawRef || !/^[a-zA-Z0-9_-]{4,64}$/.test(rawRef)) {
      setStatus(
        'rs-badge-warn',
        'Sin referencia',
        'No encontramos una referencia de pago',
        'Si acabas de pagar, revisa tu correo electrónico o escríbenos por WhatsApp con tu comprobante.'
      );
      return;
    }

    try {
      const res = await fetch(`https://secure.epayco.co/validation/v1/reference/${encodeURIComponent(rawRef)}`);
      if (!res.ok) throw new Error('No se pudo consultar la referencia.');
      const json = await res.json();
      const tx = json && json.data ? json.data : null;
      if (!tx) throw new Error('La transacción no devolvió datos.');

      const cod = Number(tx.x_cod_response);
      const responseText = String(tx.x_response || 'Desconocido');
      const invoice = String(tx.x_id_invoice || sessionStorage.getItem('mdt-last-invoice') || '—');
      const bank = String(tx.x_bank_name || tx.x_franchise || 'ePayco');
      const reason = String(tx.x_response_reason_text || '').trim();
      const amount = tx.x_amount;
      const date = String(tx.x_transaction_date || '—');

      $('#detailsBox').hidden = false;
      $('#detInvoice').textContent = invoice;
      $('#detRef').textContent = String(tx.x_ref_payco || rawRef);
      $('#detResponse').textContent = reason && cod !== 1 ? `${responseText} (${reason})` : responseText;
      $('#detBank').textContent = bank;
      $('#detAmount').textContent = peso(amount);
      $('#detDate').textContent = date;

      updateWhatsappLink({
        invoice,
        refPayco: tx.x_ref_payco || rawRef,
        response: responseText,
        amount
      });

      if (cod === 1) {
        // Clear cart only on approved payment
        try {
          localStorage.removeItem('mdt-cart');
        } catch {
          // ignore
        }
        setStatus(
          'rs-badge-ok',
          'PAGO APROBADO',
          '¡Gracias por tu compra!',
          'Tu pago fue aprobado. Te recomendamos enviarnos el resumen por WhatsApp para agilizar el despacho.'
        );
      } else if (cod === 3) {
        setStatus(
          'rs-badge-warn',
          'PAGO PENDIENTE',
          'Tu pago está en validación',
          'ePayco todavía está confirmando la transacción (ej. PSE o efectivo). Te avisaremos en cuanto se apruebe.'
        );
      } else {
        setStatus(
          'rs-badge-err',
          'PAGO NO APROBADO',
          'La transacción no se completó',
          'Tu carrito sigue guardado por si deseas intentar nuevamente o finalizar por WhatsApp.'
        );
      }
    } catch {
      setStatus(
        'rs-badge-warn',
        'VERIFICACIÓN PENDIENTE',
        'No pudimos consultar el estado ahora',
        'Tu referencia fue recibida. Escríbenos por WhatsApp con tu número de referencia para verificarlo de inmediato.'
      );
      updateWhatsappLink({ refPayco: rawRef });
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
