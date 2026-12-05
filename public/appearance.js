try {
  const preference = localStorage.getItem('rg_appearance');
  if (preference === 'light' || preference === 'dark') {
    document.documentElement.dataset.appearance = preference;
  }
} catch { /* Use system appearance when storage is unavailable. */ }
