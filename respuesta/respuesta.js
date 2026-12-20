(() => {
  const WHATSAPP = '573217430829';

  function $(selector) {
    return document.querySelector(selector);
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
      'Acabo de realizar un pago en línea con Bold:',
      info.orderId ? `• Pedido: ${info.orderId}` : '',
      info.statusLabel ? `• Estado: ${info.statusLabel}` : ''
    ].filter(Boolean);

    $('#waConfirmBtn').href = `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(lines.join('\n'))}`;
  }

  function init() {
    const params = new URLSearchParams(window.location.search);
    const rawOrderId = (params.get('bold-order-id') || '').trim();
    const rawTxStatus = (params.get('bold-tx-status') || '').trim().toLowerCase();

    const safeOrderId = /^[a-zA-Z0-9_-]{4,64}$/.test(rawOrderId)
      ? rawOrderId
      : (() => {
          try {
            return sessionStorage.getItem('mdt-last-invoice') || '';
          } catch {
            return '';
          }
        })();

    const statusMap = {
      approved: {
        kind: 'rs-badge-ok',
        badge: 'PAGO APROBADO',
        title: '¡Gracias por tu compra!',
        subtitle: 'Tu pago con Bold fue aprobado. Envíanos el resumen por WhatsApp para agilizar el despacho.',
        label: 'Aprobado',
        clearCart: true
      },
      pending: {
        kind: 'rs-badge-warn',
        badge: 'PAGO PENDIENTE',
        title: 'Tu pago está en validación',
        subtitle: 'Bold todavía está confirmando la transacción (por ejemplo PSE). Te confirmaremos apenas quede aprobada.',
        label: 'Pendiente',
        clearCart: false
      },
      processing: {
        kind: 'rs-badge-warn',
        badge: 'EN PROCESO',
        title: 'Estamos procesando tu pago',
        subtitle: 'En unos instantes recibirás la confirmación de Bold en tu correo.',
        label: 'En proceso',
        clearCart: false
      },
      rejected: {
        kind: 'rs-badge-err',
        badge: 'PAGO RECHAZADO',
        title: 'La transacción no fue aprobada',
        subtitle: 'Tu carrito sigue guardado por si deseas intentar con otro medio de pago o finalizar por WhatsApp.',
        label: 'Rechazado',
        clearCart: false
      },
      failed: {
        kind: 'rs-badge-err',
        badge: 'PAGO FALLIDO',
        title: 'No se pudo completar el pago',
        subtitle: 'Tu carrito sigue guardado por si deseas intentarlo nuevamente o finalizar por WhatsApp.',
        label: 'Fallido',
        clearCart: false
      },
      voided: {
        kind: 'rs-badge-err',
        badge: 'PAGO ANULADO',
        title: 'La transacción fue anulada',
        subtitle: 'Tu carrito sigue guardado por si deseas intentar de nuevo o escribirnos por WhatsApp.',
        label: 'Anulado',
        clearCart: false
      }
    };

    const info = statusMap[rawTxStatus];

    if (safeOrderId || info) {
      $('#detailsBox').hidden = false;
      $('#detOrder').textContent = safeOrderId || '—';
      $('#detStatus').textContent = info ? info.label : 'En verificación';
    }

    if (info) {
      if (info.clearCart) {
        try {
          localStorage.removeItem('mdt-cart');
        } catch {
          // ignore
        }
      }
      setStatus(info.kind, info.badge, info.title, info.subtitle);
      updateWhatsappLink({ orderId: safeOrderId, statusLabel: info.label });
    } else {
      setStatus(
        'rs-badge-warn',
        'VERIFICACIÓN PENDIENTE',
        'Recibimos tu solicitud de pago',
        'Si acabas de pagar, revisa tu correo de Bold o escríbenos por WhatsApp con tu número de pedido.'
      );
      updateWhatsappLink({ orderId: safeOrderId, statusLabel: '' });
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
