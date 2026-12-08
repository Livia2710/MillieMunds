import Image from 'next/image'

export type PageCornerPosition = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'

type PageCornerProps = {
  position: PageCornerPosition
  hierarchy?: 1 | 2 | 3
  className?: string
}

type PageCornersProps = {
  size?: 'default' | 'compact'
  layer?: 'background' | 'foreground'
  opacity?: 'normal' | 'soft'
}

const positionClasses: Record<PageCornerPosition, string> = {
  'top-left': '-left-1 -top-1',
  'top-right': '-right-1 -top-1 rotate-90',
  'bottom-left': '-bottom-1 -left-1 -rotate-90',
  'bottom-right': '-bottom-1 -right-1 rotate-180',
}

export function PageCorner({ position, hierarchy = 1, className = '' }: PageCornerProps) {
  return (
    <Image
      src={`/assets/ornamentos/cantos/hierarquia-${hierarchy}.png`}
      alt=""
      aria-hidden="true"
      width={512}
      height={512}
      sizes="(min-width: 768px) 100px, 76px"
      className={`pointer-events-none absolute ${positionClasses[position]} ${className}`}
    />
  )
}

export default function PageCorners({ size = 'default', layer = 'background', opacity = 'normal' }: PageCornersProps) {
  const dimensions = size === 'compact' ? 'h-14 w-14 md:h-20 md:w-20' : 'h-19 w-19 md:h-25 md:w-25'
  const stacking = layer === 'foreground' ? 'z-30' : 'z-0'
  const transparency = opacity === 'soft' ? 'opacity-80' : ''
  const imageClass = `${dimensions} ${stacking} ${transparency}`

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0">
      <PageCorner position="top-left" className={imageClass} />
      <PageCorner position="top-right" className={imageClass} />
      <PageCorner position="bottom-left" className={imageClass} />
      <PageCorner position="bottom-right" className={imageClass} />
    </div>
  )
}
