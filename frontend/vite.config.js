import process from 'node:process'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Identifiant de la version déployée (commit Vercel, sinon date du build) :
// intégré au code (__APP_VERSION__) et écrit dans /version.json, que les pages
// ouvertes relisent pour se recharger après un déploiement (cf. useVersionCheck).
const APP_VERSION = process.env.VERCEL_GIT_COMMIT_SHA || `dev-${Date.now()}`

function versionFile() {
  return {
    name: 'cubdle-version-file',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version: APP_VERSION }) })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), versionFile()],
  define: {
    __APP_VERSION__: JSON.stringify(APP_VERSION),
  },
})
