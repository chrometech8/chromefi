import { cx } from '../design-system/cx.ts'

export const AVATAR_SIZES = ['sm', 'md', 'lg'] as const

export type AvatarSize = (typeof AVATAR_SIZES)[number]

export type AvatarProps = {
  name: string
  size?: AvatarSize
}

const sizeClasses = {
  sm: 'size-[28px] text-[12px]',
  md: 'size-[36px] text-sm',
  lg: 'size-[48px] text-md',
} satisfies Record<AvatarSize, string>

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  const first = parts[0][0]
  const last = parts.length > 1 ? parts[parts.length - 1][0] : ''
  return (first + last).toUpperCase()
}

export function Avatar({ name, size = 'md' }: AvatarProps) {
  return (
    <span
      role="img"
      aria-label={name}
      title={name}
      className={cx(
        'inline-flex shrink-0 items-center justify-center rounded-full bg-accent font-sans font-semibold text-bg select-none',
        sizeClasses[size],
      )}
    >
      {initials(name)}
    </span>
  )
}
