// Optional client-side ad scaffold (disabled by default).
// Set enabled: true and fill in your AdSense publisher ID and slot IDs once approved.
(() => {
  const AD_CONFIG = window.AD_CONFIG = {
    enabled: false,
    provider: 'adsense',
    clientId: '', // e.g. 'ca-pub-1234567890123456'
    slots: {
      footer: ''  // e.g. '1234567890'
    }
  };

  const containers = [...document.querySelectorAll('[data-ad-slot]')];
  if (!containers.length) return;

  function hideAll() {
    containers.forEach(el => { el.hidden = true; });
  }

  const validClient = /^ca-pub-\d{16}$/.test(AD_CONFIG.clientId);
  if (!AD_CONFIG.enabled || AD_CONFIG.provider !== 'adsense' || !validClient || !navigator.onLine) {
    hideAll();
    return;
  }

  const active = containers.filter(el => {
    const slotId = AD_CONFIG.slots[el.dataset.adSlot];
    return /^\d+$/.test(String(slotId || ''));
  });
  if (!active.length) {
    hideAll();
    return;
  }

  const script = document.createElement('script');
  script.async = true;
  script.crossOrigin = 'anonymous';
  script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(AD_CONFIG.clientId)}`;
  script.onerror = hideAll;
  document.head.appendChild(script);

  active.forEach(el => {
    const slotId = String(AD_CONFIG.slots[el.dataset.adSlot]);
    const ins = document.createElement('ins');
    ins.className = 'adsbygoogle';
    ins.style.display = 'block';
    ins.dataset.adClient = AD_CONFIG.clientId;
    ins.dataset.adSlot = slotId;
    ins.dataset.adFormat = 'auto';
    ins.dataset.fullWidthResponsive = 'true';
    el.appendChild(ins);
    el.hidden = false;
    try {
      (window.adsbygoogle = window.adsbygoogle || []).push({});
    } catch (e) {
      el.hidden = true;
    }
  });
})();
