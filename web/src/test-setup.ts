import '@testing-library/jest-dom/vitest'
import { configure } from '@testing-library/react'

// Lazy pages and visuals can take over 1 s to load when the whole suite runs in parallel.
configure({ asyncUtilTimeout: 5000 })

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
