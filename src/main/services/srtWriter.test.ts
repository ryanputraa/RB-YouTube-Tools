import { describe, it, expect, afterEach } from 'vitest'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join, basename } from 'path'
import { writeSrtAndVtt } from './srtWriter'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

describe('writeSrtAndVtt', () => {
  it('writes both files into a new output folder with a safe name', async () => {
    const root = mkdtempSync(join(tmpdir(), 'rbyt-'))
    dirs.push(root)
    const out = join(root, 'nested', 'out')
    const blocks = [{ index: 1, startTime: '00:00:01,000', endTime: '00:00:02,000', text: 'hola' }]

    const { srtPath, vttPath } = await writeSrtAndVtt(blocks, out, 'My: "Video" / part?1', 'es')

    expect(basename(srtPath)).toBe('My_Video_part1_es.srt')
    expect(basename(vttPath)).toBe('My_Video_part1_es.vtt')
    expect(readdirSync(out).sort()).toEqual(['My_Video_part1_es.srt', 'My_Video_part1_es.vtt'])
    expect(readFileSync(srtPath, 'utf-8')).toBe('1\n00:00:01,000 --> 00:00:02,000\nhola')
    expect(readFileSync(vttPath, 'utf-8')).toBe('WEBVTT\n\n1\n00:00:01.000 --> 00:00:02.000\nhola')
  })

  it('falls back to a default name when the title has nothing usable', async () => {
    const root = mkdtempSync(join(tmpdir(), 'rbyt-'))
    dirs.push(root)
    const { srtPath } = await writeSrtAndVtt([], root, '???', 'en')
    expect(basename(srtPath)).toBe('translated_en.srt')
  })
})
