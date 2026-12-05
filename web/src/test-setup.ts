import '@testing-library/jest-dom/vitest'

// jsdom has no matchMedia; default to a light system theme.
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: (query: string): MediaQueryList =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }) as MediaQueryList,
})

// jsdom does not implement scrolling; ScrollRestoration calls it on navigation.
window.scrollTo = () => {}
