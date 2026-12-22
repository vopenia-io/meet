import {
  VideoPreset,
  type ScreenShareCaptureOptions,
  type TrackPublishOptions,
} from 'livekit-client'

/**
 * How a screen share is captured and published.
 *
 * A share goes out in three layers, so that the SFU can send each viewer the
 * one its tile needs: a large shared screen reaches a few hundred viewers
 * without sending every one of them the full resolution.
 *
 * - VP8: three simulcast layers.
 * - VP9: three rid streams, one L1T3 encoder each. livekit-client forces
 *   L1T3 on a VP9 share (Chrome cannot encode several spatial layers of a
 *   screen), and publishes such layers per rid; the SFU forwards one rid to
 *   each viewer.
 *
 * Text stays sharp: the content is marked as detail (livekit-client turns it
 * into motion for VP9, see above) and the encoder keeps the resolution under
 * congestion, lowering the frame rate instead.
 */

export const SCREEN_SHARE_MAX_FRAMERATE = 15

/** The top layer: the captured screen, 1080p at most. */
export const SCREEN_SHARE_ENCODING = {
  maxBitrate: 2_500_000,
  maxFramerate: SCREEN_SHARE_MAX_FRAMERATE,
}

/** The lower layers, smallest first. */
export const SCREEN_SHARE_LAYERS = [
  new VideoPreset(640, 360, 300_000, SCREEN_SHARE_MAX_FRAMERATE),
  new VideoPreset(1280, 720, 1_000_000, SCREEN_SHARE_MAX_FRAMERATE),
]

export const SCREEN_SHARE_CAPTURE_OPTIONS: ScreenShareCaptureOptions = {
  audio: true,
  selfBrowserSurface: 'include',
  contentHint: 'detail',
}

export const SCREEN_SHARE_PUBLISH_OPTIONS: TrackPublishOptions = {
  degradationPreference: 'maintain-resolution',
}
