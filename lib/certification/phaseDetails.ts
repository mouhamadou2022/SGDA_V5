// lib/certification/phaseDetails.ts
// Données dérivées pour les modales « Voir » des phases de certification :
// dates cohérentes, étapes progressives, statistiques checklist et synthèses.
// Fonctions pures, sans accès au store (testables isolément).

import { ecartCouvertParExemptionAcceptee, type ExemptionPourCouverture } from '../exemptions'

export type EtatEtape = 'fait' | 'en_cours' | 'a_faire' | 'bloque'

export interface EtapeProgression {
  id: string
  label: string
  description?: string
  etat: EtatEtape
}

export interface DateFinPhase3 {
  date: string
  source: 'cloture' | 'phase' | 'surveillance' | 'aucune'
  libelle: string
}

export interface StatsChecklistPhase3 {
  total: number
  sa: number
  ns: number
  nv: number
  na: number
  taux: number
}

function texteDate(v: unknown): string {
  return typeof v === 'string' ? v.trim() : ''
}

/**
 * Date de fin de la phase 3 : elle coïncide avec la clôture réelle de la phase
 * (cloture_le) dès qu'elle est clôturée ; sinon avec la date de fin renseignée
 * ou la fin de la surveillance sur site.
 */
export function dateFinPhase3(
  phase3: Record<string, unknown> | null | undefined,
  surveillance: Record<string, unknown> | null | undefined,
): DateFinPhase3 {
  const cloture = texteDate(phase3?.cloture_le)
  if (cloture) return { date: cloture, source: 'cloture', libelle: 'Date de clôture de la phase 3' }
  const finPhase = texteDate(phase3?.date_fin)
  if (finPhase) return { date: finPhase, source: 'phase', libelle: 'Date de fin de la phase 3' }
  const finSurv = texteDate(surveillance?.date_fin)
  if (finSurv) return { date: finSurv, source: 'surveillance', libelle: 'Fin de la surveillance sur site' }
  return { date: '', source: 'aucune', libelle: '' }
}

/** Compte les items SA/NS/NV/NA de la hiérarchie complète d'une surveillance. */
export function statsChecklistHierarchy(hierarchy: unknown): StatsChecklistPhase3 {
  const compteur = { total: 0, sa: 0, ns: 0, nv: 0, na: 0 }
  const visiter = (noeud: any) => {
    if (!noeud || typeof noeud !== 'object') return
    const items = Array.isArray(noeud.items) ? noeud.items : []
    for (const item of items) {
      const r = String(item?.resultat || '').toUpperCase()
      if (!['SA', 'NS', 'NV', 'NA'].includes(r)) continue
      compteur.total++
      if (r === 'SA') compteur.sa++
      else if (r === 'NS') compteur.ns++
      else if (r === 'NV') compteur.nv++
      else compteur.na++
    }
    for (const sd of Array.isArray(noeud.sousDomaines) ? noeud.sousDomaines : []) visiter(sd)
    for (const ssd of Array.isArray(noeud.sousSousDomaines) ? noeud.sousSousDomaines : []) visiter(ssd)
  }
  if (Array.isArray(hierarchy)) {
    for (const d of hierarchy) visiter(d)
  }
  const denominateur = compteur.sa + compteur.ns + compteur.nv
  return {
    ...compteur,
    taux: denominateur > 0 ? Math.round((compteur.sa / denominateur) * 100) : 0,
  }
}

/** Étapes progressives de la phase 3 (Vérification sur site). */
export function etapesPhase3(args: {
  phase3?: Record<string, any> | null
  surveillance?: Record<string, any> | null
  ecarts?: Array<{ id?: string; statut?: string }>
  NbEcartsDraft?: number
  exemptionsNonEvaluees?: number
  exemptions?: Array<ExemptionPourCouverture>
}): EtapeProgression[] {
  const { phase3, surveillance, ecarts = [], NbEcartsDraft = 0, exemptionsNonEvaluees = 0, exemptions = [] } = args
  const statutSurv = String(surveillance?.statut || '')
  const rang = ['planifiee', 'en_cours', 'checklist_signee', 'ecarts_signes', 'rapport_signe', 'lettre_signee', 'transmise', 'archivee']
  const idx = rang.indexOf(statutSurv)
  const ecartsTousAcceptes = ecarts.length === 0 || ecarts.every(e =>
    e.statut === 'pac_accepte'
    || e.statut === 'cloture'
    || ecartCouvertParExemptionAcceptee(e.id, exemptions),
  )
  const conclusion = !!phase3?.conclusion

  return [
    {
      id: 'planning',
      label: 'Planning de certification créé',
      description: phase3?.planning_id ? 'Planning lié au dossier' : 'Aucun planning créé',
      etat: phase3?.planning_id ? 'fait' : 'a_faire',
    },
    {
      id: 'surveillance',
      label: 'Surveillance lancée sur site',
      description: surveillance ? `Statut : ${statutSurv.replace(/_/g, ' ') || '—'}` : 'En attente de lancement depuis le Planning',
      etat: surveillance ? (idx >= 1 ? 'fait' : 'en_cours') : phase3?.planning_id ? 'en_cours' : 'a_faire',
    },
    {
      id: 'checklist',
      label: 'Checklist renseignée et signée',
      description: idx >= 2 ? 'Checklist signée' : 'En cours de saisie / signature',
      etat: idx >= 2 ? 'fait' : idx === 1 ? 'en_cours' : surveillance ? 'a_faire' : 'a_faire',
    },
    {
      id: 'ecarts',
      label: 'Écarts rédigés et signés',
      description: idx >= 3
        ? `${ecarts.length} écart(s) — ${ecarts.filter(e => e.statut === 'pac_accepte' || e.statut === 'cloture').length} PAC accepté(s)${ecarts.filter(e => e.statut !== 'pac_accepte' && e.statut !== 'cloture' && ecartCouvertParExemptionAcceptee(e.id, exemptions)).length > 0 ? `, ${ecarts.filter(e => e.statut !== 'pac_accepte' && e.statut !== 'cloture' && ecartCouvertParExemptionAcceptee(e.id, exemptions)).length} couvert(s) par exemption` : ''}`
        : NbEcartsDraft > 0 ? `${NbEcartsDraft} brouillon(s) en cours` : 'Aucun écart signé pour le moment',
      etat: idx >= 3 ? 'fait' : idx === 2 ? 'en_cours' : 'a_faire',
    },
    {
      id: 'rapport',
      label: 'Rapport final signé (inspecteurs + experts externes)',
      description: idx >= 4 ? 'Rapport signé' : 'En attente des signatures requises',
      etat: idx >= 4 ? 'fait' : idx === 3 ? 'en_cours' : 'a_faire',
    },
    {
      id: 'lettre',
      label: 'Lettre de transmission DG signée',
      description: surveillance?.lettre_signee_url ? 'Lettre chargée' : 'En attente du document signé DG',
      etat: idx >= 5 ? 'fait' : idx === 4 ? 'en_cours' : 'a_faire',
    },
    {
      id: 'transmission',
      label: 'Transmission au portail exploitant',
      description: idx >= 6 ? 'Dossier transmis' : 'Après lettre DG et vérification des prérequis',
      etat: idx >= 6 ? 'fait' : 'a_faire',
    },
    {
      id: 'conclusion',
      label: 'Conclusion de la phase 3',
      description: conclusion ? `Conclusion : ${String(phase3?.conclusion).replace(/_/g, ' ')}` : 'Déverrouillée après transmission, PAC acceptés et exemptions évaluées',
      etat: conclusion ? 'fait' : (idx >= 6 && ecartsTousAcceptes && exemptionsNonEvaluees === 0) ? 'en_cours' : 'a_faire',
    },
  ]
}

/** Synthèse déterministe de la phase 3 (toujours disponible, sans IA). */
export function synthesePhase3(args: {
  phase3?: Record<string, any> | null
  surveillance?: Record<string, any> | null
  stats: StatsChecklistPhase3
  ecarts?: Array<{ statut?: string }>
  dateFin?: DateFinPhase3
}): string {
  const { phase3, surveillance, stats, ecarts = [], dateFin } = args
  if (!surveillance) {
    if (phase3?.planning_id) {
      return "Le planning de certification est créé mais la surveillance n'est pas encore lancée. Lancez la surveillance depuis le module Planning pour démarrer la vérification sur site."
    }
    return "Aucune surveillance n'est encore liée à la phase 3. Créez le planning de certification puis lancez la surveillance sur site."
  }
  const statut = String(surveillance.statut || '').replace(/_/g, ' ')
  const morceaux = [
    `Surveillance ${statut || 'en cours'} sur ${surveillance.portee?.length || 0} domaine(s).`,
    stats.total > 0
      ? `Checklist : ${stats.total} points évalués, taux de conformité ${stats.taux} % (${stats.sa} SA, ${stats.ns} NS, ${stats.nv} NV, ${stats.na} NA).`
      : 'Checklist non encore renseignée.',
    ecarts.length > 0
      ? `${ecarts.length} écart(s) identifié(s), dont ${ecarts.filter(e => e.statut === 'pac_accepte' || e.statut === 'cloture').length} avec PAC accepté(s).`
      : 'Aucun écart enregistré.',
  ]
  if (dateFin?.date) {
    morceaux.push(`Fin de la phase 3 : ${new Date(dateFin.date).toLocaleDateString('fr-FR')} (${dateFin.libelle.toLowerCase()}).`)
  }
  return morceaux.join(' ')
}
