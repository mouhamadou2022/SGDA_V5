// lib/ia/capacites/planMission.ts
// Plan de mission lisible affiché pendant une demande AERORISQ.
// Pur et déterministe : aucune simulation d'étapes inexistantes.

export interface EntreePlanMission {
  mode: 'copilote' | 'action'
  pieces?: string[]
  outils?: string[]
}

export function construirePlanMission(input: EntreePlanMission): string[] {
  const etapes: string[] = ['Analyse de la demande']
  const pieces = (input.pieces || []).filter(Boolean)
  if (pieces.length > 0) {
    etapes.push(
      pieces.length === 1
        ? `Lecture du document joint : ${pieces[0]}`
        : `Lecture de ${pieces.length} documents joints`,
    )
  }
  if (input.mode === 'action') {
    const nbOutils = (input.outils || []).length
    etapes.push(
      nbOutils > 0
        ? `Sélection des outils autorisés (${nbOutils})`
        : 'Sélection des outils autorisés',
    )
    etapes.push('Exécution des actions avec validation humaine')
    etapes.push('Synthèse des résultats et des actions')
  } else {
    etapes.push('Consultation des référentiels et des sources')
    etapes.push('Rédaction de la réponse')
  }
  return etapes
}
