const button = document.querySelector('[data-copy-payment]');
button?.addEventListener('click', async () => {
  const field = document.getElementById('payment-purpose');
  try {
    await navigator.clipboard.writeText(field.value);
    document.getElementById('payment-copy-status').textContent = 'Назначение скопировано.';
  } catch {
    field.select();
    document.getElementById('payment-copy-status').textContent = 'Текст выделен. Нажмите Ctrl+C или ⌘C.';
  }
});
