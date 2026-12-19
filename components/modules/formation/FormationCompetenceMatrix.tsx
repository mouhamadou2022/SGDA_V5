// components/modules/formation/FormationCompetenceMatrix.tsx
// Vue « Parcours de carrière » (onglet Compétences) :
// matrice inspecteurs × grades (Cadre technique → Stagiaire → Titulaire →
// Principal), domaine d'inspection fixe, éligibilité indicative à la nomination
// et détail des exigences (formations théoriques/pratiques, expérience, actes).
//
// Les règles proviennent du référentiel paramétrable
// `lib/parametres/carriereInspecteur.ts` (Paramètres > Règles métier).

'use client'

import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle, Award, BookOpen, Briefcase, CalendarCheck, CheckCircle2,
  Circle, Eye, GraduationCap, Info, Lock, Search, ShieldCheck, Target, Users, XCircle,
} from 'lucide-react'
import type { Formation, Inspecteur, Surveillance } from '@/lib/store'
import { useAppStore } from '@/lib/store'
import { formatDateCourte } from '@/lib/utils'
import { FormShell } from '@/components/ui/FormShell'
import { confirmDialog } from '@/lib/confirmDialog'
import {
  DEFAULT_CARRIERE_INSPECTEUR,
  DOMAINES_INSPECTION,
  LABELS_GRADES,
  ORDRE_GRADES,
  evaluerParcoursCarriere,
  lireCarriereInspecteur,
  normaliserTexte,
  type GradeInspecteur,
  type ParcoursInspecteur,
  type ReglesCarriereInspecteur,
} from '@/lib/parametres/carriereInspecteur'
import { libelleDomaineInspecteur, normaliserDomaineInspecteur } from '@/lib/domainesInspecteur'

export interface DomaineMatrice {
  id: string
  label: string
}

interface Props {
  inspecteurs: Inspecteur[]
  formations: Formation[]
  domaines?: DomaineMatrice[]
  surveillances?: Surveillance[]
  userRole?: string
  pageSize?: number
  canManage?: boolean
}

interface LigneParcours {
  inspecteur: Inspecteur
  parcours: ParcoursInspecteur
}

const STATUT_LIBELLES: Record<string, { label: string; classe: string }> = {
  atteint: { label: 'Atteint', classe: 'badge success' },
  eligible: { label: 'Éligible', classe: 'badge primary' },
  en_preparation: { label: 'En préparation', classe: 'badge warning' },
  a_venir: { label: 'À venir', classe: 'badge neutral' },
}

function initiales(prenom?: string, nom?: string): string {
  return `${(prenom || '?').charAt(0)}${(nom || '?').charAt(0)}`.toUpperCase()
}

function labelDomaine(id: string | undefined, domaines?: DomaineMatrice[]): string {
  if (!id) return '—'
  const normalise = normaliserDomaineInspecteur(id) || id
  return domaines?.find(d => d.id === normalise)?.label
    || DOMAINES_INSPECTION.find(d => d.id === normalise)?.label
    || libelleDomaineInspecteur(id)
}

function labelMaintien(statut: ParcoursInspecteur['maintien']['statut']): { label: string; classe: string } {
  switch (statut) {
    case 'ok': return { label: 'Maintien à jour', classe: 'badge success' }
    case 'a_renouveler': return { label: 'Recyclage à planifier', classe: 'badge warning' }
    case 'incomplet': return { label: 'Maintien incomplet', classe: 'badge danger' }
    default: return { label: 'Maintien non suivi', classe: 'badge neutral' }
  }
}

export function FormationCompetenceMatrix({
  inspecteurs,
  formations,
  domaines,
  surveillances = [],
  userRole = 'admin',
  pageSize = 20,
  canManage = true,
}: Props) {
  const updateInspecteur = useAppStore(s => s.updateInspecteur)
  const addAuditLog = useAppStore(s => s.addAuditLog)
  const user = useAppStore(s => s.user)

  // Hydratation stable : on démarre sur les valeurs par défaut puis on lit le
  // référentiel mis en cache (éventuellement personnalisé par l'admin).
  const [regles, setRegles] = useState<ReglesCarriereInspecteur>(DEFAULT_CARRIERE_INSPECTEUR)
  useEffect(() => {
    setRegles(lireCarriereInspecteur())
  }, [])

  const [recherche, setRecherche] = useState('')
  const [filtreDomaine, setFiltreDomaine] = useState('tous')
  const [filtreGrade, setFiltreGrade] = useState('tous')
  const [filtreStatut, setFiltreStatut] = useState<'tous' | 'eligible' | 'en_preparation' | 'sommet'>('tous')
  const [page, setPage] = useState(1)
  const [selectionId, setSelectionId] = useState<string | null>(null)
  const [nominationEnCours, setNominationEnCours] = useState(false)

  const actifs = useMemo(
    () => (inspecteurs || []).filter(i => !i.deleted_at),
    [inspecteurs],
  )

  const lignes: LigneParcours[] = useMemo(() => actifs.map((ins) => ({
    inspecteur: ins,
    parcours: evaluerParcoursCarriere(ins, formations || [], surveillances || [], regles),
  })), [actifs, formations, surveillances, regles])

  const lignesFiltrees = useMemo(() => {
    const q = normaliserTexte(recherche)
    return lignes.filter(({ inspecteur, parcours }) => {
      if (filtreDomaine !== 'tous' && normaliserDomaineInspecteur(inspecteur.domaine_principal) !== filtreDomaine) return false
      if (filtreGrade !== 'tous' && parcours.gradeActuel !== filtreGrade) return false
      if (filtreStatut === 'eligible' && !parcours.eligibleProchainGrade) return false
      if (filtreStatut === 'en_preparation' && parcours.prochaineEtape?.statut !== 'en_preparation') return false
      if (filtreStatut === 'sommet' && parcours.prochaineEtape) return false
      if (!q) return true
      const texte = normaliserTexte(`${inspecteur.prenom || ''} ${inspecteur.nom || ''} ${inspecteur.matricule || ''}`)
      return texte.includes(q)
    })
  }, [lignes, recherche, filtreDomaine, filtreGrade, filtreStatut])

  const totalPages = Math.max(1, Math.ceil(lignesFiltrees.length / pageSize))
  const pageCourante = Math.min(page, totalPages)
  const lignesPage = lignesFiltrees.slice((pageCourante - 1) * pageSize, pageCourante * pageSize)

  const stats = useMemo(() => ({
    total: lignes.length,
    eligibles: lignes.filter(l => l.parcours.eligibleProchainGrade).length,
    enPreparation: lignes.filter(l => l.parcours.prochaineEtape?.statut === 'en_preparation').length,
    sommets: lignes.filter(l => !l.parcours.prochaineEtape).length,
  }), [lignes])

  const selection = selectionId
    ? lignes.find(l => l.inspecteur.id === selectionId) || null
    : null

  const fermerDetail = () => {
    setSelectionId(null)
    setNominationEnCours(false)
  }

  const enregistrerNomination = async (ligne: LigneParcours) => {
    const { inspecteur, parcours } = ligne
    const etape = parcours.prochaineEtape
    if (!etape || !canManage || nominationEnCours) return

    const ok = await confirmDialog({
      title: 'Enregistrer la nomination',
      message: `Confirmer la nomination de ${inspecteur.prenom} ${inspecteur.nom} au grade « ${etape.libelle} » ? La date du jour sera enregistrée comme date de nomination et l'opération sera journalisée.`,
      confirmLabel: 'Enregistrer la nomination',
      variant: 'primary',
    })
    if (!ok) return

    setNominationEnCours(true)
    try {
      const today = new Date().toISOString().slice(0, 10)
      const historique = [
        ...(inspecteur.historique_carriere || []),
        {
          grade: etape.grade,
          date: today,
          par_id: user?.id,
          par_nom: `${user?.prenom || ''} ${user?.nom || ''}`.trim() || user?.email || 'Administrateur',
          motif: 'Nomination enregistrée depuis le parcours de carrière',
        },
      ]
      await updateInspecteur(inspecteur.id, {
        type: etape.grade as GradeInspecteur,
        date_nomination_grade: today,
        historique_carriere: historique,
      })
      if (typeof addAuditLog === 'function') {
        addAuditLog({
          utilisateur_id: user?.id || '',
          utilisateur_nom: `${user?.prenom || ''} ${user?.nom || ''}`.trim() || user?.email || 'Administrateur',
          utilisateur_role: user?.role || 'admin',
          action: 'modification',
          module: 'formation',
          entite_type: 'nomination_inspecteur',
          entite_id: inspecteur.id,
          entite_nom: `${inspecteur.prenom} ${inspecteur.nom}`,
          details: {
            ancien_grade: parcours.gradeActuel,
            nouveau_grade: etape.grade,
            date_nomination: today,
          },
        })
      }
      fermerDetail()
    } finally {
      setNominationEnCours(false)
    }
  }

  const reinitialiserFiltres = () => {
    setRecherche('')
    setFiltreDomaine('tous')
    setFiltreGrade('tous')
    setFiltreStatut('tous')
    setPage(1)
  }

  return (
    <div className="space-y-4 animate-fade-up" data-role={userRole}>
      {/* Résumé & filtres */}
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="search"
              aria-label="Rechercher un inspecteur dans le parcours"
              placeholder="Rechercher un inspecteur…"
              value={recherche}
              onChange={e => { setRecherche(e.target.value); setPage(1) }}
              className="h-10 w-full sm:w-56 pl-9 pr-3 rounded-xl border border-border bg-background text-sm text-foreground placeholder:text-muted-foreground"
            />
          </div>
          <select
            aria-label="Filtrer par domaine d'inspection"
            value={filtreDomaine}
            onChange={e => { setFiltreDomaine(e.target.value); setPage(1) }}
            className="h-10 px-3 rounded-xl border border-border bg-background text-sm text-foreground"
          >
            <option value="tous">Tous les domaines</option>
            {DOMAINES_INSPECTION.map(d => (
              <option key={d.id} value={d.id}>{d.label}</option>
            ))}
          </select>
          <select
            aria-label="Filtrer par grade actuel"
            value={filtreGrade}
            onChange={e => { setFiltreGrade(e.target.value); setPage(1) }}
            className="h-10 px-3 rounded-xl border border-border bg-background text-sm text-foreground"
          >
            <option value="tous">Tous les grades</option>
            {ORDRE_GRADES.map(g => (
              <option key={g} value={g}>{LABELS_GRADES[g]}</option>
            ))}
          </select>
          <select
            aria-label="Filtrer par état du dossier de nomination"
            value={filtreStatut}
            onChange={e => { setFiltreStatut(e.target.value as typeof filtreStatut); setPage(1) }}
            className="h-10 px-3 rounded-xl border border-border bg-background text-sm text-foreground"
          >
            <option value="tous">Tous les dossiers</option>
            <option value="eligible">Éligibles au grade suivant</option>
            <option value="en_preparation">En préparation</option>
            <option value="sommet">Grade le plus élevé</option>
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5" aria-hidden="true" />
            <strong className="text-foreground">{lignesFiltrees.length}</strong> inspecteur{lignesFiltrees.length > 1 ? 's' : ''}
          </span>
          <span aria-hidden="true">·</span>
          <span><strong className="text-success">{stats.eligibles}</strong> éligible{stats.eligibles > 1 ? 's' : ''}</span>
          <span aria-hidden="true">·</span>
          <span><strong className="text-warning">{stats.enPreparation}</strong> en préparation</span>
        </div>
      </div>

      {/* Légende */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] text-muted-foreground" aria-label="Légende du parcours de carrière">
        <span className="font-medium text-foreground">Parcours :</span>
        {ORDRE_GRADES.map((g, i) => (
          <span key={g} className="inline-flex items-center gap-1.5">
            <span className="font-medium text-foreground">{LABELS_GRADES[g]}</span>
            {i < ORDRE_GRADES.length - 1 && <span aria-hidden="true">→</span>}
          </span>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] text-muted-foreground" aria-label="Légende des statuts">
        <span className="inline-flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5 text-success" aria-hidden="true" /> Atteint</span>
        <span className="inline-flex items-center gap-1"><Award className="w-3.5 h-3.5 text-brand" aria-hidden="true" /> Éligible : dossier complet, nomination à prononcer</span>
        <span className="inline-flex items-center gap-1"><Circle className="w-3.5 h-3.5 text-warning" aria-hidden="true" /> En préparation</span>
        <span className="inline-flex items-center gap-1"><Lock className="w-3.5 h-3.5 text-muted-foreground" aria-hidden="true" /> À venir</span>
      </div>

      <p className="flex items-start gap-2 rounded-lg border border-border bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
        <Info className="w-4 h-4 text-brand mt-0.5 shrink-0" aria-hidden="true" />
        <span>
          Chaque inspecteur a un <strong className="text-foreground">domaine d&apos;inspection fixe</strong> et progresse dans ce domaine
          par nomination successive. L&apos;éligibilité est calculée à partir des formations terminées, de l&apos;ancienneté et des missions :
          elle reste indicative, la nomination demeurant un acte officiel (commission / décision du Directeur général).
        </span>
      </p>

      {/* Tableau */}
      {lignesPage.length === 0 ? (
        <div className="rounded-xl border border-border py-12 text-center text-muted-foreground">
          <Users className="w-10 h-10 mx-auto mb-3 opacity-30" aria-hidden="true" />
          <p className="text-sm">Aucun inspecteur ne correspond aux filtres.</p>
          <button type="button" onClick={reinitialiserFiltres} className="btn btn-secondary btn-sm mt-3">
            Réinitialiser les filtres
          </button>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full min-w-[1200px] border-collapse text-sm">
            <caption className="sr-only">
              Parcours de carrière des inspecteurs : domaine fixe, grade actuel et progression vers chaque grade
            </caption>
            <thead>
              <tr className="bg-brand-soft/40 border-b border-border">
                <th scope="col" className="sticky left-0 z-10 bg-brand-soft/95 text-left px-4 py-3 text-xs font-semibold uppercase tracking-wide text-foreground min-w-[220px]">
                  Inspecteur
                </th>
                <th scope="col" className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-foreground min-w-[150px]">
                  Domaine fixe
                </th>
                {ORDRE_GRADES.map(g => (
                  <th key={g} scope="col" className="px-3 py-3 text-center text-xs font-semibold uppercase tracking-wide text-foreground min-w-[140px]">
                    {LABELS_GRADES[g]}
                  </th>
                ))}
                <th scope="col" className="px-3 py-3 text-center text-xs font-semibold uppercase tracking-wide text-foreground min-w-[150px]">
                  Maintien des compétences
                </th>
                <th scope="col" className="px-3 py-3 text-center text-xs font-semibold uppercase tracking-wide text-foreground min-w-[80px]">
                  Détail
                </th>
              </tr>
            </thead>
            <tbody>
              {lignesPage.map((ligne) => {
                const { inspecteur, parcours } = ligne
                return (
                  <tr key={inspecteur.id} className="group border-b border-border/60 last:border-b-0 hover:bg-muted/20">
                    <th scope="row" className="sticky left-0 z-[1] bg-background group-hover:bg-muted/20 px-4 py-3 text-left align-middle">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-9 h-9 rounded-full bg-brand text-brand-foreground flex items-center justify-center text-xs font-semibold shrink-0">
                          {initiales(inspecteur.prenom, inspecteur.nom)}
                        </span>
                        <span className="min-w-0">
                          <span className="block font-medium text-foreground truncate">{inspecteur.prenom} {inspecteur.nom}</span>
                          <span className="block text-xs text-muted-foreground truncate">{inspecteur.matricule || '—'}</span>
                        </span>
                      </div>
                    </th>
                    <td className="px-4 py-3 align-middle">
                      <span className="inline-flex items-center rounded-full border border-border bg-muted/30 px-2.5 py-1 text-[11px] font-medium text-foreground">
                        {labelDomaine(inspecteur.domaine_principal, domaines)}
                      </span>
                    </td>
                    {ORDRE_GRADES.map((gradeId) => {
                      const etape = parcours.etapes.find(e => e.grade === gradeId)
                      const statut = etape?.statut || 'a_venir'
                      const meta = STATUT_LIBELLES[statut]
                      const estGradeActuel = gradeId === parcours.gradeActuel
                      return (
                        <td key={gradeId} className="px-3 py-3 text-center align-middle">
                          {statut === 'atteint' ? (
                            <div className="inline-flex flex-col items-center gap-1">
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-success">
                                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                                {estGradeActuel ? 'Grade actuel' : meta.label}
                              </span>
                              {estGradeActuel && inspecteur.date_nomination_grade && (
                                <span className="text-[10px] text-muted-foreground">
                                  depuis le {formatDateCourte(inspecteur.date_nomination_grade)}
                                </span>
                              )}
                            </div>
                          ) : statut === 'eligible' ? (
                            <button
                              type="button"
                              onClick={() => setSelectionId(inspecteur.id)}
                              className="inline-flex flex-col items-center gap-1 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                              aria-label={`Voir le dossier de nomination de ${inspecteur.prenom} ${inspecteur.nom} pour ${etape?.libelle}`}
                            >
                              <span className="badge primary gap-1">
                                <Award className="w-3.5 h-3.5" aria-hidden="true" /> Éligible
                              </span>
                              <span className="text-[10px] text-muted-foreground">Dossier complet</span>
                            </button>
                          ) : statut === 'en_preparation' ? (
                            <button
                              type="button"
                              onClick={() => setSelectionId(inspecteur.id)}
                              className="inline-flex flex-col items-center gap-1 w-full max-w-[130px] rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                              aria-label={`Voir la progression de ${inspecteur.prenom} ${inspecteur.nom} vers ${etape?.libelle} : ${etape?.progression.validees}/${etape?.progression.total} exigences validées`}
                            >
                              <span className="badge warning">{meta.label}</span>
                              <span className="w-full h-1.5 rounded-full bg-border overflow-hidden" aria-hidden="true">
                                <span className="block h-full bg-warning" style={{ width: `${etape?.progression.pourcentage || 0}%` }} />
                              </span>
                              <span className="text-[10px] text-muted-foreground">
                                {etape?.progression.validees}/{etape?.progression.total} exigence{(etape?.progression.total || 0) > 1 ? 's' : ''}
                              </span>
                            </button>
                          ) : (
                            <span className="inline-flex flex-col items-center gap-1 text-muted-foreground">
                              <Lock className="w-4 h-4" aria-hidden="true" />
                              <span className="text-[10px]">À venir</span>
                            </span>
                          )}
                        </td>
                      )
                    })}
                    <td className="px-3 py-3 text-center align-middle">
                      <button
                        type="button"
                        onClick={() => setSelectionId(inspecteur.id)}
                        className="inline-flex flex-col items-center gap-0.5 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                        aria-label={`Voir le maintien des compétences de ${inspecteur.prenom} ${inspecteur.nom}`}
                      >
                        <span className={`badge ${labelMaintien(parcours.maintien.statut).classe}`}>
                          {labelMaintien(parcours.maintien.statut).label}
                        </span>
                        {parcours.maintien.statut !== 'inactif' && parcours.maintien.exigences.length > 0 && (
                          <span className="text-[10px] text-muted-foreground">
                            {parcours.maintien.exigences.filter(e => e.statut === 'validee').length}/{parcours.maintien.exigences.length} à jour
                          </span>
                        )}
                      </button>
                    </td>
                    <td className="px-3 py-3 text-center align-middle">
                      <button
                        type="button"
                        className="action-button"
                        onClick={() => setSelectionId(inspecteur.id)}
                        aria-label={`Ouvrir le parcours de ${inspecteur.prenom} ${inspecteur.nom}`}
                        title="Voir le parcours"
                      >
                        <Eye className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
          <span>Page {pageCourante} / {totalPages}</span>
          <div className="flex gap-2">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={pageCourante <= 1}
              onClick={() => setPage(p => Math.max(1, p - 1))}
            >
              Précédent
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={pageCourante >= totalPages}
              onClick={() => setPage(p => Math.min(totalPages, p + 1))}
            >
              Suivant
            </button>
          </div>
        </div>
      )}

      {/* Détail du parcours */}
      {selection && (
        <FormShell
          open
          onClose={fermerDetail}
          title={`Parcours de ${selection.inspecteur.prenom} ${selection.inspecteur.nom}`}
          subtitle={`${selection.inspecteur.matricule || '—'} · ${labelDomaine(selection.inspecteur.domaine_principal, domaines)}`}
          icon={GraduationCap}
          size="3xl"
          dataRole={userRole}
          footer={
            <>
              <button type="button" className="btn btn-secondary" onClick={fermerDetail}>
                Fermer
              </button>
              {canManage && selection.parcours.prochaineEtape?.statut === 'eligible' && (
                <button
                  type="button"
                  className="btn btn-primary gap-1.5"
                  disabled={nominationEnCours}
                  onClick={() => { void enregistrerNomination(selection) }}
                >
                  <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                  {nominationEnCours ? 'Enregistrement…' : 'Enregistrer la nomination'}
                </button>
              )}
            </>
          }
        >
          <div className="space-y-5">
            {/* Synthèse */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-xl border border-border p-3">
                <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Grade actuel</p>
                <p className="text-sm font-semibold text-foreground mt-0.5">{LABELS_GRADES[selection.parcours.gradeActuel]}</p>
              </div>
              <div className="rounded-xl border border-border p-3">
                <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Ancienneté dans le grade</p>
                <p className="text-sm font-semibold text-foreground mt-0.5">
                  {selection.parcours.ancienneteAnnees.toFixed(1)} an{selection.parcours.ancienneteAnnees >= 2 ? 's' : ''}
                </p>
                {selection.parcours.ancienneteEstimee && (
                  <p className="text-[10px] text-muted-foreground mt-0.5">Estimée depuis la création de la fiche</p>
                )}
              </div>
              <div className="rounded-xl border border-border p-3">
                <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Maintien des compétences</p>
                <p className="mt-1">
                  <span className={`badge ${labelMaintien(selection.parcours.maintien.statut).classe}`}>
                    {labelMaintien(selection.parcours.maintien.statut).label}
                  </span>
                </p>
              </div>
            </div>

            {/* Prochaine étape */}
            {selection.parcours.prochaineEtape ? (
              <section className="space-y-3" aria-label="Prochaine étape de nomination">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                    <Target className="w-4 h-4 text-brand" aria-hidden="true" />
                    Prochaine nomination : {selection.parcours.prochaineEtape.libelle}
                  </h3>
                  <span className={`badge ${STATUT_LIBELLES[selection.parcours.prochaineEtape.statut]?.classe || 'badge neutral'}`}>
                    {selection.parcours.prochaineEtape.statut === 'eligible'
                      ? 'Dossier complet — nomination possible'
                      : `En préparation (${selection.parcours.prochaineEtape.progression.validees}/${selection.parcours.prochaineEtape.progression.total})`}
                  </span>
                </div>

                <ul className="space-y-2">
                  {selection.parcours.prochaineEtape.conditions
                    .filter(c => c.bloquant || c.ok === null)
                    .map((c) => {
                      const acteOfficiel = c.ok === null
                      const requis = acteOfficiel ? true : c.ok !== false
                      return (
                        <li key={c.id} className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${acteOfficiel ? 'border-border bg-muted/20' : requis ? 'border-success/30 bg-success/5' : 'border-warning/40 bg-warning/5'}`}>
                          {acteOfficiel ? (
                            <ShieldCheck className="w-4 h-4 text-brand mt-0.5 shrink-0" aria-hidden="true" />
                          ) : requis ? (
                            <CheckCircle2 className="w-4 h-4 text-success mt-0.5 shrink-0" aria-hidden="true" />
                          ) : (
                            <Circle className="w-4 h-4 text-warning mt-0.5 shrink-0" aria-hidden="true" />
                          )}
                          <span className="min-w-0">
                            <span className="block font-medium text-foreground">
                              {c.libelle}
                              {acteOfficiel && <span className="ml-2 badge neutral text-[10px]">Acte officiel</span>}
                            </span>
                            <span className="block text-muted-foreground mt-0.5">{c.detail}</span>
                          </span>
                        </li>
                      )
                    })}
                </ul>

                {selection.parcours.prochaineEtape.exigences.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                      <BookOpen className="w-3.5 h-3.5 text-brand" aria-hidden="true" />
                      Formations exigées pour la nomination
                    </p>
                    <ul className="space-y-2">
                      {selection.parcours.prochaineEtape.exigences.map((ex) => (
                        <li
                          key={ex.exigenceId}
                          className={`rounded-lg border px-3 py-2 text-xs ${ex.statut === 'validee' ? 'border-success/30 bg-success/5' : ex.statut === 'expiree' ? 'border-warning/40 bg-warning/5' : 'border-border bg-muted/20'}`}
                        >
                          <div className="flex items-start gap-2">
                            {ex.statut === 'validee' ? (
                              <CheckCircle2 className="w-4 h-4 text-success mt-0.5 shrink-0" aria-hidden="true" />
                            ) : ex.statut === 'expiree' ? (
                              <AlertTriangle className="w-4 h-4 text-warning mt-0.5 shrink-0" aria-hidden="true" />
                            ) : (
                              <XCircle className="w-4 h-4 text-muted-foreground mt-0.5 shrink-0" aria-hidden="true" />
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-medium text-foreground">{ex.libelle}</span>
                                <span className={`badge text-[10px] ${ex.type === 'pratique' ? 'primary' : 'neutral'}`}>
                                  {ex.type === 'pratique' ? 'Pratique' : 'Théorique'}
                                </span>
                                {ex.evaluationMin > 0 && (
                                  <span className="text-[10px] text-muted-foreground">Note ≥ {ex.evaluationMin}/5</span>
                                )}
                                {ex.validiteAnnees > 0 && (
                                  <span className="text-[10px] text-muted-foreground">Validité {ex.validiteAnnees} ans</span>
                                )}
                              </div>
                              {ex.formationTitre ? (
                                <p className="text-muted-foreground mt-0.5">
                                  {ex.statut === 'expiree' ? 'Dernier module expiré : ' : 'Validée par : '}
                                  <span className="text-foreground">{ex.formationTitre}</span>
                                  {ex.date ? ` · ${formatDateCourte(ex.date)}` : ''}
                                  {typeof ex.note === 'number' ? ` · note ${ex.note}/5` : ''}
                                </p>
                              ) : (
                                <p className="text-muted-foreground mt-0.5">Aucune formation terminée correspondante enregistrée.</p>
                              )}
                            </div>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {selection.parcours.maintien.statut !== 'inactif' && regles.maintien.bloquerNomination && selection.parcours.maintien.statut !== 'ok' && (
                  <p className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/5 px-3 py-2 text-xs text-foreground">
                    <AlertTriangle className="w-4 h-4 text-warning mt-0.5 shrink-0" aria-hidden="true" />
                    <span>Le maintien des compétences n&apos;est pas à jour : il bloque la nomination tant que les recyclages nécessaires ne sont pas enregistrés.</span>
                  </p>
                )}

                <p className="text-[11px] text-muted-foreground">
                  {selection.parcours.prochaineEtape.rang > 0 && regles.grades.find(g => g.id === selection.parcours.prochaineEtape?.grade)?.description}
                </p>
              </section>
            ) : (
              <div className="rounded-xl border border-border bg-success/5 p-4 text-sm text-foreground flex items-start gap-2">
                <Award className="w-5 h-5 text-success mt-0.5 shrink-0" aria-hidden="true" />
                <span>
                  Grade le plus élevé atteint ({LABELS_GRADES.inspecteur_principal}). Le parcours de nomination est complet,
                  mais le maintien des compétences reste obligatoire (formations périodiques ci-dessous).
                </span>
              </div>
            )}

            {/* Maintien des compétences — obligatoire pour tous les grades */}
            {selection.parcours.maintien.statut !== 'inactif' && selection.parcours.maintien.exigences.length > 0 && (
              <section className="rounded-xl border border-border p-3 space-y-2" aria-label="Maintien des compétences">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                    <CalendarCheck className="w-3.5 h-3.5 text-brand" aria-hidden="true" />
                    Maintien des compétences — requis pour tous les grades (titulaire et principal inclus)
                    ({selection.parcours.maintien.exigences.filter(e => e.statut === 'validee').length}/{selection.parcours.maintien.exigences.length} à jour)
                  </p>
                  <span className={`badge ${labelMaintien(selection.parcours.maintien.statut).classe}`}>
                    {labelMaintien(selection.parcours.maintien.statut).label}
                  </span>
                </div>
                <ul className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {selection.parcours.maintien.exigences.map((ex) => (
                    <li key={ex.exigenceId} className="flex items-start gap-2 rounded-lg border border-border px-2.5 py-2 text-[11px]">
                      {ex.statut === 'validee' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-success mt-0.5 shrink-0" aria-hidden="true" />
                      ) : ex.statut === 'expiree' ? (
                        <AlertTriangle className="w-3.5 h-3.5 text-warning mt-0.5 shrink-0" aria-hidden="true" />
                      ) : (
                        <Circle className="w-3.5 h-3.5 text-muted-foreground mt-0.5 shrink-0" aria-hidden="true" />
                      )}
                      <span className="min-w-0">
                        <span className="block font-medium text-foreground">{ex.libelle}</span>
                        <span className="block text-muted-foreground">
                          {ex.statut === 'validee'
                            ? `À jour${ex.date ? ` (${formatDateCourte(ex.date)})` : ''}`
                            : ex.statut === 'expiree'
                              ? `Expiré${ex.date ? ` (${formatDateCourte(ex.date)})` : ''}`
                              : 'Non suivi'}
                          {ex.validiteAnnees > 0 ? ` · validité ${ex.validiteAnnees} ans` : ''}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {/* Historique */}
            {(selection.inspecteur.historique_carriere?.length || 0) > 0 && (
              <section className="space-y-2" aria-label="Historique des nominations">
                <p className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                  <Briefcase className="w-3.5 h-3.5 text-brand" aria-hidden="true" />
                  Historique des nominations
                </p>
                <ul className="space-y-1.5">
                  {[...(selection.inspecteur.historique_carriere || [])].reverse().map((h, i) => (
                    <li key={`${h.grade}-${h.date}-${i}`} className="flex flex-wrap items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-[11px] text-muted-foreground">
                      <span className="font-medium text-foreground">
                        {LABELS_GRADES[h.grade as GradeInspecteur] || h.grade}
                      </span>
                      <span>· {formatDateCourte(h.date)}</span>
                      {h.par_nom && <span>· par {h.par_nom}</span>}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </FormShell>
      )}
    </div>
  )
}

export default FormationCompetenceMatrix
