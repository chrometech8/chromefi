// hls.js ships its light build (no subtitles, alternate audio or DRM; a third
// smaller) without its own declaration file. Same API as the full build.
declare module 'hls.js/light' {
  export { default } from 'hls.js'
}
