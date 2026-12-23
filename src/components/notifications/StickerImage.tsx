import { useEffect, useRef } from 'react'

export function StickerImage({ blob, alt, size }: { blob: Blob; alt: string; size: number }) {
  const ref = useRef<HTMLImageElement>(null)
  useEffect(() => {
    const url = URL.createObjectURL(blob)
    if (ref.current) ref.current.src = url
    return () => URL.revokeObjectURL(url)
  }, [blob])
  return <img ref={ref} className="sticker-image" alt={alt} width={size} height={size} />
}
