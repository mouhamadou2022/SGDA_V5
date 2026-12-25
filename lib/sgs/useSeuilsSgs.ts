'use client'

import { useEffect, useState } from 'react'
import { fetchThresholds } from '@/lib/datastore'
import { SEUILS_SGS_DEFAUT, extraireSeuilsSgs, type SeuilsSgs } from './ciblage'

/**
 * Seuils SGS dynamiques : valeurs par défaut sûres, surchargées par les
 * seuils `sgs_*` stockés dans ia_thresholds (calibrés par les modèles /
 * retour d'expérience). En cas d'échec réseau, repli sur les défauts.
 */
export function useSeuilsSgs(): SeuilsSgs {
  const [seuils, setSeuils] = useState<SeuilsSgs>(SEUILS_SGS_DEFAUT)

  useEffect(() => {
    let actif = true
    fetchThresholds()
      .then(res => {
        if (!actif || !res?.data) return
        setSeuils(extraireSeuilsSgs(res.data as Array<{ parametre: string; valeur: number }>))
      })
      .catch(() => { /* repli sur les défauts */ })
    return () => { actif = false }
  }, [])

  return seuils
}
