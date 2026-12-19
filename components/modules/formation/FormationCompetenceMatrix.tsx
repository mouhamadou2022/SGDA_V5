// components/modules/formation/FormationCompetenceMatrix.tsx
// Vue « Matrice de compétences » : tableau inspecteurs × domaines avec lecture
// rapide des niveaux (1-5), légende, filtre inspecteur et pagination.
// Les colonnes Certification / Homologation sont volontairement exclues :
// ce sont des processus distincts des domaines de surveillance.

'use client'

import { useMemo, useState } from 'react'
import { Info, Search, Users } from 'lucide-react'
import type { Formation, Inspecteur } from '@/lib/store'
import { formationUtils } from '@/lib/formationUtils'
import { formatDateCourte } from '@/lib/utils'

export interface DomaineMatrice {
  id: string
  label: string
}

interface Props {
  inspecteurs: Inspecteur[]
  formations: Formation[]
  domaines: DomaineMatrice[]
  userRole?: string
  pageSize?: number
}

const NIVEAUX: Record<number, { label: string; classe: string }> = {
  1: { label: 'Novice', classe: 'bg-muted text-foreground/70 border border-border' },
  2: { label: 'Débutant', classe: 'bg-warning/70 text-foreground' },
  3: { label: 'Intermédiaire', classe: 'bg-warning text-warning-foreground' },
  4: { label: 'Avancé', classe: 'bg-brand text-brand-foreground' },
  5: { label: 'Expert', classe: 'bg-success text-success-foreground' },
}

const GRADES: Record<string, { niveau: number; grade: string }> = {
  cadre_technique: { niveau: 1, grade: 'Cadre technique' },
  inspecteur_stagiaire: { niveau: 2, grade: 'Inspecteur stagiaire' },
  inspecteur_titulaire: { niveau: 3, grade: 'Inspecteur titulaire' },
  inspecteur_principal: { niveau: 4, grade: 'Inspecteur principal' },
}

function lireNiveau(valeur: unknown): { niveau: number; label: string; grade?: string } {
  if (typeof valeur === 'number' && Number.isFinite(valeur)) {
    const n = Math.max(1, Math.min(5, Math.round(valeur)))
    return { niveau: n, label: NIVEAUX[n].label }
  }
  const cle = typeof valeur === 'string' ? valeur.trim().toLowerCase() : ''
  const grade = GRADES[cle]
  if (grade) return { niveau: grade.niveau, label: NIVEAUX[grade.niveau].label, grade: grade.grade }
  return { niveau: 1, label: NIVEAUX[1].label, grade: typeof valeur === 'string' ? valeur : undefined }
}

function initiales(prenom?: string, nom?: string): string {
  return `${(prenom || '?').charAt(0)}${(nom || '?').charAt(0)}`.toUpperCase()
}

export function FormationCompetenceMatrix({
  inspecteurs,
  formations,
  domaines,
  userRole = 'admin',
  pageSize = 20,
}: Props) {
  const [filtre, setFiltre] = useState('tous')
  const [recherche, setRecherche] = useState('')
  const [page, setPage] = useState(1)

  const actifs = useMemo(
    () => (inspecteurs || []).filter(i => !i.deleted_at),
    [inspecteurs],
  )

  const lignes = useMemo(() => actifs.map((ins) => {
    const matrice = formationUtils.calculerMatriceCompetences(
      ins,
      formations || [],
      (ins.competences || []) as any,
    ) || {}
    return { inspecteur: ins, matrice }
  }), [actifs, formations])

  const lignesFiltrees = useMemo(() => {
    const q = recherche.trim().toLowerCase()
    return lignes.filter(({ inspecteur }) => {
      if (filtre !== 'tous' && inspecteur.id !== filtre) return false
      if (!q) return true
      return `${inspecteur.prenom || ''} ${inspecteur.nom || ''} ${inspecteur.matricule || ''}`
        .toLowerCase()
        .includes(q)
    })
  }, [lignes, filtre, recherche])

  const totalPages = Math.max(1, Math.ceil(lignesFiltrees.length / pageSize))
  const pageCourante = Math.min(page, totalPages)
  const lignesPage = lignesFiltrees.slice((pageCourante - 1) * pageSize, pageCourante * pageSize)

  const nombreCellulesRenseignees = useMemo(() => {
    let total = 0
    for (const { matrice } of lignes) {
      for (const d of domaines) if (matrice[d.id]) total++
    }
    return total
  }, [lignes, domaines])
  const totalCellules = lignes.length * domaines.length
  const couverture = totalCellules > 0 ? Math.round((nombreCellulesRenseignees / totalCellules) * 100) : 0

  const domainePrincipalLabel = (id?: string) => domaines.find(d => d.id === id)?.label || id || '—'

  return (
    <div className="space-y-4 animate-fade-up" data-role={userRole}>
      {/* Résumé & filtres */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="search"
              aria-label="Rechercher un inspecteur dans la matrice"
              placeholder="Rechercher un inspecteur…"
              value={recherche}
              onChange={e => { setRecherche(e.target.value); setPage(1) }}
              className="h-10 w-full sm:w-64 pl-9 pr-3 rounded-xl border border-border bg-background text-sm text-foreground placeholder:text-muted-foreground"
            />
          </div>
          <select
            aria-label="Filtrer la matrice par inspecteur"
            value={filtre}
            onChange={e => { setFiltre(e.target.value); setPage(1) }}
            className="h-10 px-3 rounded-xl border border-border bg-background text-sm text-foreground"
          >
            <option value="tous">Tous les inspecteurs</option>
            {actifs.map(i => (
              <option key={i.id} value={i.id}>{i.prenom} {i.nom}</option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5" aria-hidden="true" />
            <strong className="text-foreground">{lignesFiltrees.length}</strong> inspecteur{lignesFiltrees.length > 1 ? 's' : ''}
          </span>
          <span>·</span>
          <span><strong className="text-foreground">{domaines.length}</strong> domaines</span>
          <span>·</span>
          <span>Couverture <strong className="text-foreground">{couverture}%</strong></span>
        </div>
      </div>

      {/* Légende des niveaux */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] text-muted-foreground" aria-label="Légende des niveaux de compétence">
        <span className="font-medium text-foreground">Niveaux :</span>
        {[1, 2, 3, 4, 5].map((n) => (
          <span key={n} className="inline-flex items-center gap-1.5">
            <span className={`inline-flex w-6 h-6 rounded-full items-center justify-center text-[11px] font-bold ${NIVEAUX[n].classe}`}>
              {n}
            </span>
            {NIVEAUX[n].label}
          </span>
        ))}
      </div>

      <p className="flex items-start gap-2 rounded-lg border border-border bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
        <Info className="w-4 h-4 text-brand mt-0.5 shrink-0" aria-hidden="true" />
        <span>
          Chaque cellule combine la nomination, les formations terminées évaluées ≥ 4/5 et les compétences enregistrées.
          Un tiret indique qu’aucune compétence n’est encore renseignée pour ce domaine.
        </span>
      </p>

      {/* Tableau */}
      {lignesPage.length === 0 ? (
        <div className="rounded-xl border border-border py-12 text-center text-muted-foreground">
          <Users className="w-10 h-10 mx-auto mb-3 opacity-30" aria-hidden="true" />
          <p className="text-sm">Aucun inspecteur ne correspond aux filtres.</p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full min-w-[980px] border-collapse text-sm">
            <caption className="sr-only">
              Matrice de compétences des inspecteurs par domaine de surveillance
            </caption>
            <thead>
              <tr className="bg-brand-soft/40 border-b border-border">
                <th scope="col" className="sticky left-0 z-10 bg-brand-soft/95 text-left px-4 py-3 text-xs font-semibold uppercase tracking-wide text-foreground min-w-[230px]">
                  Inspecteur
                </th>
                {domaines.map(d => (
                  <th key={d.id} scope="col" className="px-4 py-3 text-center text-xs font-semibold uppercase tracking-wide text-foreground min-w-[150px]">
                    {d.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lignesPage.map(({ inspecteur, matrice }) => (
                <tr key={inspecteur.id} className="group border-b border-border/60 last:border-b-0 hover:bg-muted/20">
                  <th scope="row" className="sticky left-0 z-[1] bg-background group-hover:bg-muted/20 px-4 py-3 text-left align-middle">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-9 h-9 rounded-full bg-brand text-brand-foreground flex items-center justify-center text-xs font-semibold shrink-0">
                        {initiales(inspecteur.prenom, inspecteur.nom)}
                      </span>
                      <span className="min-w-0">
                        <span className="block font-medium text-foreground truncate">{inspecteur.prenom} {inspecteur.nom}</span>
                        <span className="block text-xs text-muted-foreground truncate">{inspecteur.matricule || '—'}</span>
                        <span className="block text-[11px] text-muted-foreground/80 truncate">
                          Principal : {domainePrincipalLabel(inspecteur.domaine_principal)}
                        </span>
                      </span>
                    </div>
                  </th>
                  {domaines.map((d) => {
                    const comp = matrice[d.id]
                    if (!comp) {
                      return (
                        <td key={d.id} className="px-4 py-3 text-center align-middle">
                          <span
                            className="inline-flex w-8 h-8 rounded-full items-center justify-center border border-dashed border-border text-muted-foreground/60"
                            title={`Aucune compétence enregistrée en ${d.label}`}
                            aria-label={`Aucune compétence en ${d.label}`}
                          >
                            —
                          </span>
                        </td>
                      )
                    }
                    const info = lireNiveau(comp.niveau)
                    const date = comp.date ? formatDateCourte(comp.date) : ''
                    const style = NIVEAUX[info.niveau].classe
                    const title = `${inspecteur.prenom} ${inspecteur.nom} — ${d.label} : niveau ${info.niveau}/5 (${info.label})${info.grade ? ` · ${info.grade}` : ''}${date ? ` · ${date}` : ''}${comp.source ? ` · Source : ${comp.source}` : ''}`
                    return (
                      <td key={d.id} className="px-4 py-3 text-center align-middle">
                        <div className="inline-flex items-center gap-2 text-left" title={title}>
                          <span className={`inline-flex w-8 h-8 rounded-full items-center justify-center text-xs font-bold shrink-0 ${style}`}>
                            {info.niveau}
                          </span>
                          <span className="min-w-0">
                            <span className="block text-[11px] font-medium text-foreground leading-tight">{info.label}</span>
                            {date && <span className="block text-[10px] text-muted-foreground leading-tight">{date}</span>}
                          </span>
                        </div>
                      </td>
                    )
                  })}
                </tr>
              ))}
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
    </div>
  )
}

export default FormationCompetenceMatrix
