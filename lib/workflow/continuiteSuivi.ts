// lib/workflow/continuiteSuivi.ts
// Source unique de la continuité du suivi : identifie l'inspecteur qui a
// rédigé les écarts / évalué les PAC / validé les preuves d'un aérodrome,
// afin de lui confier en priorité la surveillance de suivi (maintien,
// suivi des écarts, mise en œuvre PAC), sauf s'il est indisponible.
//
// Module volontairement pur (aucun import runtime du store) pour pouvoir être
// utilisé par le workflow de signature sans créer de cycle d'imports.

import type { Inspecteur, Utilisateur } from '../store'

export interface EcartSuiviContinuite {
  aerodrome_id?: string | null
  statut?: string | null
  domaine?: string | null
  inspecteur_ref_id?: string | null
  evaluation_pac?: { evalue_par?: string | null; evalue_le?: string | null } | null
  validation_preuves?: { valide_par?: string | null; valide_le?: string | null } | null
  updated_at?: string | null
  created_at?: string | null
}

export interface ContinuiteSuivi {
  userId: string
  nom: string
  nbEcarts: number
  disponible: boolean
  raison?: string
  justification: string
}

export function lierInspecteur(u: Utilisateur, inspecteurs: Inspecteur[]): Inspecteur | undefined {
  if (u.inspecteur_id) {
    const parId = inspecteurs.find(i => i.id === u.inspecteur_id)
    if (parId) return parId
  }
  if (u.id) {
    const parUser = inspecteurs.find(i => i.user_id === u.id)
    if (parUser) return parUser
  }
  if (u.email) {
    const parEmail = inspecteurs.find(i => i.email && i.email.toLowerCase() === u.email.toLowerCase())
    if (parEmail) return parEmail
  }
  return inspecteurs.find(i => i.prenom === u.prenom && i.nom === u.nom)
}

/**
 * Continuité du suivi : identifie l'inspecteur qui a évalué les PAC (ou validé
 * les preuves) des écarts actifs d'un aérodrome, avec repli sur le référent
 * de l'écart (rédacteur) quand aucune évaluation n'est tracée.
 */
export function determinerInspecteurContinuiteSuivi(args: {
  aerodromeId?: string | null
  ecarts?: readonly EcartSuiviContinuite[] | null
  utilisateurs?: readonly Utilisateur[] | null
  inspecteurs?: readonly Inspecteur[] | null
}): ContinuiteSuivi | null {
  const { aerodromeId, ecarts, utilisateurs, inspecteurs } = args
  if (!aerodromeId) return null
  const actifs = (ecarts || []).filter(e =>
    e && e.aerodrome_id === aerodromeId && (e.statut || 'ouvert') !== 'cloture'
  )
  if (actifs.length === 0) return null

  const scores = new Map<string, { n: number; last: number }>()
  const ajouter = (id: string | null | undefined, date?: string | null) => {
    if (!id) return
    const t = date ? (new Date(date).getTime() || 0) : 0
    const cur = scores.get(id) || { n: 0, last: 0 }
    cur.n += 1
    if (t > cur.last) cur.last = t
    scores.set(id, cur)
  }
  for (const e of actifs) {
    const evalId = e.evaluation_pac?.evalue_par || e.validation_preuves?.valide_par
    if (evalId) {
      ajouter(evalId, e.evaluation_pac?.evalue_le || e.validation_preuves?.valide_le)
    } else {
      // Repli : référent de l'écart (rédacteur) quand aucune évaluation n'est tracée.
      ajouter(e.inspecteur_ref_id, e.updated_at || e.created_at)
    }
  }
  if (scores.size === 0) return null

  const [userId, score] = [...scores.entries()].sort((a, b) =>
    (b[1].n - a[1].n) || (b[1].last - a[1].last)
  )[0]

  const user = (utilisateurs || []).find(u => u.id === userId)
  const fiche = user
    ? lierInspecteur(user, (inspecteurs || []) as Inspecteur[])
    : (inspecteurs || []).find(i => i.user_id === userId)
  const nom = user
    ? (`${user.prenom || ''} ${user.nom || ''}`.trim() || user.email || userId)
    : fiche
      ? (`${fiche.prenom || ''} ${fiche.nom || ''}`.trim() || userId)
      : userId

  let raison: string | undefined
  if (!user) {
    raison = 'compte inspecteur introuvable'
  } else if ((user as { deleted_at?: string }).deleted_at) {
    raison = 'compte supprimé'
  } else if (['inactif', 'suspendu'].includes(user.statut || '')) {
    raison = `statut ${user.statut}`
  } else if (user.role && !['inspector', 'inspecteur_principal'].includes(user.role)) {
    raison = 'rôle non inspecteur'
  } else {
    const statutFiche = (fiche as { statut?: string } | undefined)?.statut
    if (statutFiche && statutFiche !== 'en_service') {
      raison = `inspecteur ${statutFiche.replace(/_/g, ' ')}`
    } else {
      const type = (fiche as { type?: string } | undefined)?.type || user.type_inspecteur || ''
      if (!['inspecteur_titulaire', 'inspecteur_principal'].includes(type)) {
        raison = 'qualité non signataire (observateur)'
      }
    }
  }

  const disponible = !raison
  const justification = disponible
    ? `Continuité du suivi : ${nom} a évalué ${score.n} écart(s) actif(s) sur cet aérodrome et est désigné(e) pour le suivi.`
    : `Continuité du suivi : ${nom} a évalué ${score.n} écart(s) actif(s) mais est indisponible (${raison}).`
  return { userId, nom, nbEcarts: score.n, disponible, raison, justification }
}
