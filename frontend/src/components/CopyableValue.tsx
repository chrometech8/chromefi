import { useState } from 'react'

export type CopyableValueProps = {
  value: string
  /** Shown as the button's tooltip/aria-label before it's copied, e.g. "Copy license key". */
  label?: string
}

const COPIED_RESET_MS = 1500

export function CopyableValue({ value, label = 'Copy to clipboard' }: CopyableValueProps) {
  const [copied, setCopied] = useState(false)

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(() => setCopied(false), COPIED_RESET_MS)
    } catch {
      // Clipboard API unavailable/denied -- the value is still visible to select and copy by hand.
    }
  }

  return (
    <span className="inline-flex items-center gap-1.5 font-mono">
      {value}
      <button
        type="button"
        onClick={handleCopy}
        title={copied ? 'Copied!' : label}
        aria-label={copied ? 'Copied' : label}
        className="flex size-[20px] shrink-0 cursor-pointer items-center justify-center rounded text-text hover:bg-code-bg hover:text-text-heading"
      >
        {copied ? (
          <svg className="size-[14px]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4.5 12.75l6 6 9-13.5" />
          </svg>
        ) : (
          <svg className="size-[14px]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={1.75}
              d="M15.666 3.888A2.25 2.25 0 0013.5 2.25h-3c-1.03 0-1.9.693-2.166 1.638m7.332 0c.055.194.084.4.084.612v0a.75.75 0 01-.75.75H9a.75.75 0 01-.75-.75v0c0-.212.03-.418.084-.612m7.332 0c.646.049 1.288.11 1.927.184 1.1.128 1.907 1.077 1.907 2.185V19.5a2.25 2.25 0 01-2.25 2.25H6.75A2.25 2.25 0 014.5 19.5V6.257c0-1.108.806-2.057 1.907-2.185a48.208 48.208 0 011.927-.184"
            />
          </svg>
        )}
      </button>
    </span>
  )
}
