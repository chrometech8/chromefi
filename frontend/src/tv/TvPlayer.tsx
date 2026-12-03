import { useEffect, useRef, useState } from 'react'
import { Badge, Button, Spinner, Text } from '@ds'
import type { TvChannel } from './types.ts'

/** A stream that hasn't produced a playable frame by now is treated as down. */
const STALL_MS = 20_000

const DIRECT_FILE = /\.(mp4|webm)(\?|$)/i

/**
 * Plays one channel. Tries its streams in order and moves to the next one
 * when a stream errors or stalls; mount it with key={channel.id} so picking
 * another channel starts over from its first stream.
 *
 * HLS goes through hls.js (loaded only when the TV page is used); Safari and
 * iOS, which lack MediaSource-based hls.js support, play it natively.
 */
export function TvPlayer({ channel }: { channel: TvChannel }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [streamIndex, setStreamIndex] = useState(0)
  const [readyIndex, setReadyIndex] = useState<number>()
  const stream = channel.streams[streamIndex]
  const failed = stream === undefined
  const ready = readyIndex === streamIndex

  useEffect(() => {
    const video = videoRef.current
    if (!video || stream === undefined) return
    const index = streamIndex
    let cancelled = false
    let gaveUp = false
    let destroyHls: (() => void) | undefined
    let stallTimer = 0

    const tryNext = () => {
      if (cancelled || gaveUp) return
      gaveUp = true
      setStreamIndex(index + 1)
    }
    const onReady = () => {
      window.clearTimeout(stallTimer)
      if (!cancelled) setReadyIndex(index)
    }
    const start = () => {
      // Autoplay with sound can be refused; fall back to muted so the
      // picture still starts (the viewer can unmute from the controls).
      video.play().catch(() => {
        video.muted = true
        video.play().catch(() => undefined)
      })
    }
    const playNatively = () => {
      video.src = stream
      start()
    }

    stallTimer = window.setTimeout(tryNext, STALL_MS)
    video.addEventListener('canplay', onReady)
    video.addEventListener('error', tryNext)

    if (DIRECT_FILE.test(stream)) {
      playNatively()
    } else {
      import('hls.js/light')
        .then(({ default: Hls }) => {
          if (cancelled) return
          if (!Hls.isSupported()) {
            playNatively()
            return
          }
          const hls = new Hls()
          hls.on(Hls.Events.ERROR, (_event, data) => {
            if (data.fatal) tryNext()
          })
          hls.on(Hls.Events.MANIFEST_PARSED, start)
          hls.loadSource(stream)
          hls.attachMedia(video)
          destroyHls = () => hls.destroy()
        })
        .catch(tryNext)
    }

    return () => {
      cancelled = true
      window.clearTimeout(stallTimer)
      video.removeEventListener('canplay', onReady)
      video.removeEventListener('error', tryNext)
      destroyHls?.()
      video.removeAttribute('src')
      video.load()
    }
  }, [stream, streamIndex])

  return (
    <div className="flex flex-col gap-4">
      <div className="relative overflow-hidden rounded-md bg-code-bg">
        <video
          ref={videoRef}
          controls={!failed}
          playsInline
          aria-label={`${channel.name} live`}
          className="aspect-video w-full"
        />
        {!ready && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-code-bg p-6 text-center">
            {failed ? (
              <>
                <Text variant="title">{channel.name} isn't playing right now</Text>
                <Text variant="caption" muted>
                  {channel.geoBlocked
                    ? 'This channel limits viewing to its home country, and its broadcaster may also be offline.'
                    : 'Its broadcaster may be offline or have moved the stream. Try again later or pick another channel.'}
                </Text>
                <Button variant="secondary" size="sm" onPress={() => {
                    setReadyIndex(undefined)
                    setStreamIndex(0)
                  }}>
                  Try again
                </Button>
              </>
            ) : (
              <>
                <Spinner />
                <Text variant="caption" muted>
                  {streamIndex === 0
                    ? `Tuning in to ${channel.name}â€¦`
                    : `Trying backup stream ${streamIndex + 1} of ${channel.streams.length}â€¦`}
                </Text>
              </>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Text variant="title">{channel.name}</Text>
        {channel.quality && <Badge tone="accent">{channel.quality}</Badge>}
        {channel.geoBlocked && <Badge tone="warning">Geo-blocked</Badge>}
        {channel.notAlwaysOn && <Badge>Not 24/7</Badge>}
      </div>
      <Text variant="caption" muted>
        {channel.categories.join(' Â· ')}
      </Text>
    </div>
  )
}
