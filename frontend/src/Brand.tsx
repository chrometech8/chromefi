import logoLight from './assets/chromefi-logo-light.png'
import logoDark from './assets/chromefi-logo-dark.png'

/** The official Chrome Technology PisoWifi mark -- no fixed background chip;
 * instead, two theme-matched assets swap via CSS (`.brand-mark-light` /
 * `.brand-mark-dark` in index.css), the same light/dark cascade the rest of
 * the app's theming uses: the full-color mark (designed for a light
 * backdrop) in light mode, a white monochrome cut in dark mode (the
 * color mark's brightest highlights measure as low as ~1.5:1 contrast
 * against a dark page background -- plain white reads cleanly there
 * instead). Both assets are pre-cropped to the same square aspect ratio,
 * so they can share one sizing box. */
export function BrandMark({ className = 'size-8' }: { className?: string }) {
  return (
    <span className={`relative inline-block shrink-0 ${className}`}>
      <img src={logoLight} alt="ChromeFi" className="brand-mark-light absolute inset-0 size-full object-contain" />
      <img src={logoDark} alt="ChromeFi" className="brand-mark-dark absolute inset-0 size-full object-contain" />
    </span>
  )
}

export function BrandWordmark({ className }: { className?: string }) {
  return (
    <span className={['inline-flex items-center gap-2', className].filter(Boolean).join(' ')}>
      <BrandMark className="size-[28px]" />
      <span className="truncate font-sans text-md font-semibold text-text-heading">ChromeFi Manager</span>
    </span>
  )
}
