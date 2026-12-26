// API server origin, configurable at build/deploy time via VITE_API_BASE_URL.
// Bundled builds explicitly select the same origin; standalone builds can use a remote API.
import { DEFAULT_SERVER, validateServerUrl } from '@cutl/shared'

const configured = import.meta.env.VITE_API_BASE_URL as string | undefined
export const API_SERVER = validateServerUrl(
  configured === 'same-origin' ? window.location.origin : configured || DEFAULT_SERVER,
)
