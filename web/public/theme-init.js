// Applies the saved theme before first paint. External file, so the CSP needs no
// 'unsafe-inline'. Without a saved choice the page follows prefers-color-scheme.
;(function () {
  try {
    var theme = localStorage.getItem('theme')
    if (theme === 'light' || theme === 'dark') {
      document.documentElement.dataset.theme = theme
    }
  } catch {
    // Storage may be blocked; fall back to the system preference.
  }
})()
