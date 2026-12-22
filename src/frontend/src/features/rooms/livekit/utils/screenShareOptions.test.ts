import { describe, expect, it } from 'vitest'
import {
  SCREEN_SHARE_CAPTURE_OPTIONS,
  SCREEN_SHARE_ENCODING,
  SCREEN_SHARE_LAYERS,
  SCREEN_SHARE_MAX_FRAMERATE,
  SCREEN_SHARE_PUBLISH_OPTIONS,
} from './screenShareOptions'

describe('screen share options', () => {
  it('publishes three layers: 360p and 720p under the full screen', () => {
    expect(SCREEN_SHARE_LAYERS.map((l) => l.height)).toEqual([360, 720])
    expect(SCREEN_SHARE_LAYERS.map((l) => l.width)).toEqual([640, 1280])
  })

  it('caps the layers at 0.3, 1.0 and 2.5 Mbit/s, smallest first', () => {
    const rates = [
      ...SCREEN_SHARE_LAYERS.map((l) => l.encoding.maxBitrate),
      SCREEN_SHARE_ENCODING.maxBitrate,
    ]
    expect(rates).toEqual([300_000, 1_000_000, 2_500_000])
  })

  it('caps every layer at 15 frames per second', () => {
    expect(SCREEN_SHARE_MAX_FRAMERATE).toBe(15)
    for (const layer of SCREEN_SHARE_LAYERS) {
      expect(layer.encoding.maxFramerate).toBe(15)
    }
    expect(SCREEN_SHARE_ENCODING.maxFramerate).toBe(15)
  })

  it('keeps text sharp: detail content, resolution kept under congestion', () => {
    expect(SCREEN_SHARE_CAPTURE_OPTIONS.contentHint).toBe('detail')
    expect(SCREEN_SHARE_PUBLISH_OPTIONS.degradationPreference).toBe(
      'maintain-resolution'
    )
  })

  it('still captures the shared audio and allows sharing this tab', () => {
    expect(SCREEN_SHARE_CAPTURE_OPTIONS.audio).toBe(true)
    expect(SCREEN_SHARE_CAPTURE_OPTIONS.selfBrowserSurface).toBe('include')
  })
})
