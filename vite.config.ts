import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { appointmentApiPlugin } from './server/vite-plugin.mjs'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), appointmentApiPlugin()],
})
