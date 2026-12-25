// Card images come from Scryfall by MTGO ID. Some MTGO-only printings (retro frames of modern
// cards, for example) aren't on Scryfall: when such an image fails, ask the site for GoatBots'
// image of that exact version (/mtgo/api/card-image/:id) and use it here and in hover previews.
(function () {
  const ID = /api\.scryfall\.com\/cards\/mtgo\/(\d+)/;
  const known = new Map(); // MTGO ID → Promise<url|null>
  const lookup = (id) => {
    if (!known.has(id)) {
      known.set(
        id,
        fetch('/mtgo/api/card-image/' + id, { headers: { Accept: 'application/json' }, credentials: 'same-origin' })
          .then((r) => (r.ok ? r.json() : {}))
          .then((d) => d.url || null)
          .catch(() => null)
      );
    }
    return known.get(id);
  };
  function swapAll(failedSrc, url) {
    const m = failedSrc.match(ID);
    if (!m) return;
    // every image and preview pointing at that Scryfall image of the same version
    document.querySelectorAll('img[src*="/cards/mtgo/' + m[1] + '"]').forEach((img) => {
      img.src = url;
      img.title = img.title || "Image from GoatBots (Scryfall doesn't have this printing)";
    });
    document.querySelectorAll('[data-preview*="/cards/mtgo/' + m[1] + '"]').forEach((el) => (el.dataset.preview = url));
    document.querySelectorAll('[data-img*="/cards/mtgo/' + m[1] + '"], [data-large*="/cards/mtgo/' + m[1] + '"]').forEach((el) => {
      if (el.dataset.img && ID.test(el.dataset.img)) el.dataset.img = url;
      if (el.dataset.large && ID.test(el.dataset.large)) el.dataset.large = url;
    });
  }
  document.addEventListener(
    'error',
    (ev) => {
      const img = ev.target;
      if (!img || img.tagName !== 'IMG') return;
      const src = img.currentSrc || img.src || '';
      const m = src.match(ID);
      if (!m || img.dataset.fallbackTried) return;
      img.dataset.fallbackTried = '1';
      lookup(m[1]).then((url) => {
        if (url) swapAll(src, url);
      });
    },
    true
  );
})();
