// يشغّل السيرفر والواجهة مع بعض بأمر واحد: npm run dev
import { spawn } from 'node:child_process'
import { copyFileSync, existsSync } from 'node:fs'

if (!existsSync('.env') && existsSync('.env.example')) {
  copyFileSync('.env.example', '.env')
  console.log('Created .env — open it and paste your Gemini API key, then run npm run dev again.')
}

const run = (args) => spawn(process.execPath, args, { stdio: 'inherit' })
const viteBin = 'node_modules/vite/bin/vite.js'

const children = [
  run(['--watch', '--env-file-if-exists=.env', 'server/index.js']),
  run([viteBin]),
]
const stop = () => children.forEach((c) => c.kill())
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
children.forEach((c) => c.on('exit', stop))
