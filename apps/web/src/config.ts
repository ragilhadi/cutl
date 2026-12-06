// API server origin, configurable at build/deploy time via VITE_API_BASE_URL.
// Never inferred from the web origin (the API may live on a separate host).
import { validateServerUrl } from '@cutl/shared'

const configured = import.meta.env.VITE_API_BASE_URL as string | undefined
export const API_SERVER = configured ? validateServerUrl(configured) : 'https://cutl.my.id'
