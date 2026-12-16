import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { request } from 'http'
import { getFileServerInfo, startFileServer, stopFileServer } from './fileServer'

// The local server that plays downloaded videos in the app must not hand files
// to anything else on the machine, such as a web page open in a browser.

const dir = mkdtempSync(join(tmpdir(), 'rbyt-'))
const video = join(dir, 'clip.mp4')
const cookies = join(dir, 'cookies.txt')
writeFileSync(video, Buffer.from('0123456789'))
writeFileSync(cookies, 'secret')

let port = 0
let token = ''

beforeAll(async () => {
  await startFileServer()
  ;({ port, token } = getFileServerInfo())
})
afterAll(() => stopFileServer())

type Res = { status: number; headers: Record<string, string | string[] | undefined>; body: string }
function get(path: string, headers: Record<string, string> = {}, method = 'GET'): Promise<Res> {
  return new Promise((resolve, reject) => {
    const req = request(
      { host: '127.0.0.1', port, path, method, headers: { host: `127.0.0.1:${port}`, ...headers } },
      (res) => {
        let body = ''
        res.on('data', (c) => (body += c))
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }))
      }
    )
    req.on('error', reject)
    req.end()
  })
}
const fileUrl = (p: string, t = token): string => `/file?token=${t}&path=${encodeURIComponent(p)}`

describe('file server', () => {
  it('serves a video to the app', async () => {
    const res = await get(fileUrl(video))
    expect(res.status).toBe(200)
    expect(res.body).toBe('0123456789')
    expect(res.headers['content-type']).toBe('video/mp4')
    expect(res.headers['access-control-allow-origin']).toBeUndefined()
  })

  it('supports seeking with byte ranges', async () => {
    const part = await get(fileUrl(video), { range: 'bytes=2-4' })
    expect(part.status).toBe(206)
    expect(part.body).toBe('234')
    expect(part.headers['content-range']).toBe('bytes 2-4/10')
    const tail = await get(fileUrl(video), { range: 'bytes=-3' })
    expect(tail.body).toBe('789')
    expect((await get(fileUrl(video), { range: 'bytes=20-' })).status).toBe(416)
  })

  it('refuses requests without the right token', async () => {
    expect((await get(`/file?path=${encodeURIComponent(video)}`)).status).toBe(403)
    expect((await get(fileUrl(video, 'f'.repeat(64)))).status).toBe(403)
  })

  it('refuses other host names (DNS rebinding)', async () => {
    expect((await get(fileUrl(video), { host: `evil.example:${port}` })).status).toBe(403)
  })

  it('never serves files that are not videos', async () => {
    expect((await get(fileUrl(cookies))).status).toBe(403)
  })

  it('has no proxy and only answers GET and HEAD', async () => {
    expect((await get(`/proxy?url=${encodeURIComponent('https://example.com')}`)).status).toBe(404)
    expect((await get(fileUrl(video), {}, 'POST')).status).toBe(405)
    expect((await get(fileUrl(video), {}, 'HEAD')).status).toBe(200)
  })

  it('rejects relative or missing paths', async () => {
    expect((await get(fileUrl('clip.mp4'))).status).toBe(400)
    expect((await get(fileUrl(join(dir, 'missing.mp4')))).status).toBe(404)
  })

  it('makes a new token every time it starts', async () => {
    const first = token
    stopFileServer()
    await startFileServer()
    ;({ port, token } = getFileServerInfo())
    expect(token).not.toBe(first)
    expect(token).toMatch(/^[0-9a-f]{64}$/)
  })
})
