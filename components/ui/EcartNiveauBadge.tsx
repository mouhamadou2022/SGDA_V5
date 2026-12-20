'use client'

import React from 'react'
import { useAppStore } from '@/lib/store'
import {
  infosNiveauEcart,
  type EcartNiveauLike,
  type SurveillanceSgsLike,
} from '@/lib/ecarts/niveauEcart'

interface Props {
  ecart: EcartNiveauLike
  /** Permet d'éviter la lecture du store quand l'appelant a déjà les surveillances. */
  surveillances?: readonly SurveillanceSgsLike[] | null
  className?: string
  /** Forcer une infobulle personnalisée (sinon « Niveau de risque » / « Maturité SGS »). */
  title?: string
}

/**
 * Badge de niveau d'un écart :
 *  - SGS → maturité PAOE (Absent / Présent / Approprié / Opérationnel / Efficace) ;
 *  - autres domaines → niveau de risque OACI (Critique / Élevé / Moyen / Faible).
 */
export function EcartNiveauBadge({ ecart, surveillances, className = '', title }: Props) {
  const surveillancesStore = useAppStore(s => s.surveillances)
  const infos = infosNiveauEcart(ecart, {
    surveillances: surveillances ?? (surveillancesStore as unknown as SurveillanceSgsLike[]),
  })
  return (
    <span
      className={`${infos.badgeClass} ${className}`.trim()}
      title={title ?? infos.titre}
      data-niveau-ecart={infos.kind}
    >
      {infos.label}
    </span>
  )
}

export default EcartNiveauBadge
