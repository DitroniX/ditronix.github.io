const printButton = document.querySelector('.document-print');
printButton?.addEventListener('click', async () => {
  const lazyImages = [...document.querySelectorAll('.wiki-layout article img[loading="lazy"]')];
  for (const image of lazyImages) image.loading = 'eager';
  if (lazyImages.length) {
    let timeout;
    await Promise.race([
      Promise.allSettled(lazyImages.map((image) => image.decode())),
      new Promise((resolve) => { timeout = setTimeout(resolve, 3000); }),
    ]);
    clearTimeout(timeout);
  }
  window.print();
});
