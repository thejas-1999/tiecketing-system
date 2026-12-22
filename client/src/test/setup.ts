// Runs before every test file
import '@testing-library/jest-dom/vitest' // adds expect(...).toBeInTheDocument() etc.
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

afterEach(() => {
  cleanup() // unmount what the test rendered
  localStorage.clear() // no login token leaks into the next test
})
