import React from 'react'

/**
 * Emblème AERORISQ (logo officiel) utilisé partout où l'interface affichait
 * auparavant l'icône « cerveau » : assistants, analyses IA, suggestions,
 * décisions et sections AERORISQ.
 */
export function AerorisqMark({
  className = '',
  alt = '',
  ...props
}: React.ImgHTMLAttributes<HTMLImageElement>) {
  return (
    <img
      src="/logo-aerorisq-mark.svg"
      alt={alt}
      aria-hidden={alt ? undefined : true}
      draggable={false}
      className={`inline-block shrink-0 object-contain ${className}`}
      {...props}
    />
  )
}

export default AerorisqMark
