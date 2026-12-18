// Countdown runs locally; it never requests GetCourse or reloads the page.
for (const node of document.querySelectorAll('[data-club-countdown]')) {
  const remaining = Number(node.dataset.clubCountdown);
  const start = performance.now();
  const update = () => {
    const seconds = Math.max(0, remaining - Math.floor((performance.now() - start) / 1000));
    node.textContent = seconds ? [Math.floor(seconds / 3600), Math.floor(seconds % 3600 / 60), seconds % 60]
      .map(value => String(value).padStart(2, '0')).join(':') : 'ожидается запуск очереди';
  };
  update();
  setInterval(update, 1000);
}
