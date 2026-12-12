import { describe, it, expect } from 'vitest'
import { parseSrt, parseVtt, parseSubtitleFile, assembleSrt, srtToVtt } from './captionParser'

const SRT = `1
00:00:01,000 --> 00:00:02,500
Hello <i>there</i>

2
00:00:03,000 --> 00:00:04,000
Tom &amp; Jerry
second line

not a block

3
bad timecode
text`

describe('parseSrt', () => {
  it('reads index, times and cleaned text, joining multi-line cues', () => {
    expect(parseSrt(SRT)).toEqual([
      { index: 1, startTime: '00:00:01,000', endTime: '00:00:02,500', text: 'Hello there' },
      { index: 2, startTime: '00:00:03,000', endTime: '00:00:04,000', text: 'Tom & Jerry second line' }
    ])
  })

  it('handles Windows line endings', () => {
    expect(parseSrt(SRT.replace(/\n/g, '\r\n'))).toHaveLength(2)
  })

  it('returns nothing for empty input', () => {
    expect(parseSrt('')).toEqual([])
  })
})

describe('parseVtt (manual captions)', () => {
  const VTT = `WEBVTT
Kind: captions

00:00:01.000 --> 00:00:02.000
[music]

cue-2
00:01:02.250 --> 00:01:03.000
Line one
line two`

  it('keeps bracket annotations and cue ids, converts to SRT times', () => {
    expect(parseVtt(VTT)).toEqual([
      { index: 1, startTime: '00:00:01,000', endTime: '00:00:02,000', text: '[music]' },
      { index: 2, startTime: '00:01:02,250', endTime: '00:01:03,000', text: 'Line one line two' }
    ])
  })

  it('accepts short mm:ss.mmm timecodes', () => {
    const blocks = parseVtt('WEBVTT\n\n01:02.500 --> 01:04.000\nhi')
    expect(blocks[0].startTime).toBe('00:01:02,500')
  })
})

describe('parseVtt (YouTube auto captions)', () => {
  const AUTO = `WEBVTT
Kind: captions
Language: en

00:00:00.000 --> 00:00:02.000
 
hello<00:00:00.500><c> world</c>

00:00:02.000 --> 00:00:02.010
hello world

00:00:02.010 --> 00:00:04.000
hello world
&gt;&gt; how<00:00:02.500><c> are</c><00:00:03.000><c> you</c>

00:00:04.000 --> 00:00:06.000
how are you
how are you`

  it('takes only the new-words line, skips 10ms transition cues and repeats, strips >>', () => {
    expect(parseVtt(AUTO)).toEqual([
      { index: 1, startTime: '00:00:00,000', endTime: '00:00:02,000', text: 'hello world' },
      { index: 2, startTime: '00:00:02,010', endTime: '00:00:04,000', text: 'how are you' }
    ])
  })
})

describe('parseSubtitleFile', () => {
  it('picks the parser from the WEBVTT header', () => {
    expect(parseSubtitleFile('WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nvtt')[0].text).toBe('vtt')
    expect(parseSubtitleFile(SRT)[0].text).toBe('Hello there')
  })
})

describe('assembleSrt and srtToVtt', () => {
  const blocks = [
    { index: 7, startTime: '00:00:01,000', endTime: '00:00:02,000', text: 'a' },
    { index: 9, startTime: '00:00:03,000', endTime: '00:00:04,000', text: 'b' }
  ]

  it('renumbers from 1 and round-trips through parseSrt', () => {
    const srt = assembleSrt(blocks)
    expect(srt.startsWith('1\n00:00:01,000 --> 00:00:02,000\na')).toBe(true)
    expect(parseSrt(srt).map((b) => b.index)).toEqual([1, 2])
    expect(parseSrt(srt).map((b) => b.text)).toEqual(['a', 'b'])
  })

  it('converts SRT commas to VTT dots under a WEBVTT header', () => {
    const vtt = srtToVtt(assembleSrt(blocks))
    expect(vtt.startsWith('WEBVTT\n\n')).toBe(true)
    expect(vtt).toContain('00:00:01.000 --> 00:00:02.000')
    expect(vtt).not.toMatch(/\d,\d{3}/)
    expect(parseVtt(vtt).map((b) => b.text)).toEqual(['a', 'b'])
  })
})
