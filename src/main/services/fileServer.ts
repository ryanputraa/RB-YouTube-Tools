import { createServer, IncomingMessage, ServerResponse, Server } from 'http'
import { createReadStream, statSync } from 'fs'
import { extname, isAbsolute } from 'path'
import { randomBytes, timingSafeEqual } from 'crypto'

// Serves downloaded videos and caption files to the app's own <video> element.
//
// The server only listens on 127.0.0.1, but any web page open in a browser on
// this machine can still send requests to it. So every request must carry a
// random token that only the app knows, the Host header must be our own
// address (blocks DNS rebinding), only video files are served,
// and no CORS headers are sent, so other origins can't read the responses.

// Only video files: captions reach the renderer over IPC, and text files are
// left out on purpose because a cookies.txt export must never be served.
const MIME_TYPES: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska'
}

export interface FileServerInfo {
  port: number
  token: string
}

let server: Server | null = null
let serverPort = 0
let serverToken = ''

export function startFileServer(): Promise<number> {
  return new Promise((resolve, reject) => {
    if (server) {
      resolve(serverPort)
      return
    }

    serverToken = randomBytes(32).toString('hex')
    server = createServer(handleRequest)

    server.listen(0, '127.0.0.1', () => {
      const addr = server!.address()
      serverPort = typeof addr === 'object' && addr ? addr.port : 0
      resolve(serverPort)
    })

    server.on('error', reject)
  })
}

export function getFileServerInfo(): FileServerInfo {
  return { port: serverPort, token: serverToken }
}

export function stopFileServer(): void {
  server?.close()
  server = null
  serverPort = 0
  serverToken = ''
}

function tokenMatches(given: string | null): boolean {
  if (!given || !serverToken) return false
  const a = Buffer.from(given)
  const b = Buffer.from(serverToken)
  return a.length === b.length && timingSafeEqual(a, b)
}

function hostIsOurs(host: string | undefined): boolean {
  return host === `127.0.0.1:${serverPort}` || host === `localhost:${serverPort}`
}

function deny(res: ServerResponse, status: number, msg: string): void {
  res.writeHead(status, { 'Content-Type': 'text/plain' })
  res.end(msg)
}

function handleRequest(req: IncomingMessage, res: ServerResponse): void {
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') return deny(res, 405, 'Method not allowed')
    if (!hostIsOurs(req.headers.host)) return deny(res, 403, 'Forbidden')

    const url = new URL(req.url ?? '/', `http://127.0.0.1:${serverPort}`)
    if (url.pathname !== '/file') return deny(res, 404, 'Not found')
    if (!tokenMatches(url.searchParams.get('token'))) return deny(res, 403, 'Forbidden')

    const filePath = url.searchParams.get('path') ?? ''
    if (!filePath || !isAbsolute(filePath) || filePath.includes('\0')) return deny(res, 400, 'Bad request')

    const ext = extname(filePath).toLowerCase()
    const mimeType = MIME_TYPES[ext]
    if (!mimeType) return deny(res, 403, 'Forbidden')

    let stats
    try {
      stats = statSync(filePath)
    } catch {
      return deny(res, 404, 'Not found')
    }
    if (!stats.isFile()) return deny(res, 404, 'Not found')
    const fileSize = stats.size

    const baseHeaders = {
      'Content-Type': mimeType,
      'Accept-Ranges': 'bytes',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store'
    }

    const range = req.headers.range
    if (range && mimeType.startsWith('video/')) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim())
      let start = m && m[1] ? parseInt(m[1], 10) : NaN
      let end = m && m[2] ? parseInt(m[2], 10) : fileSize - 1
      if (m && !m[1] && m[2]) {
        // suffix range: last N bytes
        start = Math.max(0, fileSize - parseInt(m[2], 10))
        end = fileSize - 1
      }
      end = Math.min(end, fileSize - 1)
      if (!m || Number.isNaN(start) || start > end || start >= fileSize) {
        res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` })
        res.end()
        return
      }

      res.writeHead(206, {
        ...baseHeaders,
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Content-Length': end - start + 1
      })
      if (req.method === 'HEAD') return void res.end()
      createReadStream(filePath, { start, end }).pipe(res)
    } else {
      res.writeHead(200, { ...baseHeaders, 'Content-Length': fileSize })
      if (req.method === 'HEAD') return void res.end()
      createReadStream(filePath).pipe(res)
    }
  } catch {
    if (!res.headersSent) deny(res, 500, 'Server error')
    else res.destroy()
  }
}
