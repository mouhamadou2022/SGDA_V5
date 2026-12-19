// components/modules/formation/FormationSuggestions.tsx
// Sous-onglet Suggestions : besoins de formation calculés à partir du parcours
// de carrière des inspecteurs (exigences de nomination manquantes ou expirées,
// maintien périodique des compétences) et de la veille documentaire OACI.

'use client'

import { useEffect, useMemo, useState } from 'react'
import { CheckCircle2, Lightbulb, Calendar, User, Sparkles, TrendingUp, Info, ShieldCheck, RefreshCw } from 'lucide-react'
import { useAppStore } from '@/lib/store'
import { Card } from '@/components/ui/card'
import {
  DEFAULT_CARRIERE_INSPECTEUR,
  LABELS_GRADES,
  evaluerParcoursCarriere,
  lireCarriereInspecteur,
  normaliserTexte,
  type ReglesCarriereInspecteur,
} from '@/lib/parametres/carriereInspecteur'
import {
  domaineDepuisCompetences,
  libelleDomaineInspecteur,
  normaliserDomaineInspecteur,
} from '@/lib/domainesInspecteur'

interface Props { userRole: string }

type Priorite = 'CRITIQUE' | 'HAUTE' | 'MOYENNE'
type Categorie = 'nomination' | 'maintien' | 'veille'

interface Suggestion {
  id: string
  inspecteurId: string
  inspecteur: string
  exigenceId?: string
  titre: string
  raison: string
  priorite: Priorite
  domaine: string
  categorie: Categorie
}

const LIBELLES_CATEGORIE: Record<Categorie, string> = {
  nomination: 'Nomination',
  maintien: 'Maintien',
  veille: 'Veille',
}

function libelleTrimestre(decalage: number): string {
  const d = new Date()
  d.setDate(1)
  d.setMonth(d.getMonth() + decalage * 3)
  return `T${Math.floor(d.getMonth() / 3) + 1} ${d.getFullYear()}`
}

/** Évite de suggérer deux fois la même formation (nomination puis maintien). */
function memeSujet(a: string, b: string): boolean {
  const na = normaliserTexte(a)
  const nb = normaliserTexte(b)
  if (!na || !nb) return false
  if (na === nb || na.includes(nb) || nb.includes(na)) return true
  const mots = (texte: string) => new Set(
    texte.split(/[^a-z0-9]+/).filter(m => m.length > 2),
  )
  const ma = mots(na)
  const mb = mots(nb)
  if (ma.size === 0 || mb.size === 0) return false
  let communs = 0
  for (const m of ma) if (mb.has(m)) communs++
  return communs / Math.min(ma.size, mb.size) >= 0.5
}

export function FormationSuggestions({ userRole }: Props) {
  const inspecteurs = useAppStore(s => s.inspecteurs)
  const kitDocuments = useAppStore(s => s.kitDocuments)
  const formations = useAppStore(s => s.formations)
  const surveillances = useAppStore(s => s.surveillances)
  const [view, setView] = useState<'suggestions' | 'planning'>('suggestions')
  const [selectedInsp, setSelectedInsp] = useState<string>('tous')
  const [prisEnCompte, setPrisEnCompte] = useState<Set<string>>(new Set())
  const [regles, setRegles] = useState<ReglesCarriereInspecteur>(DEFAULT_CARRIERE_INSPECTEUR)

  useEffect(() => {
    setRegles(lireCarriereInspecteur())
  }, [])

  const actifs = useMemo(
    () => (inspecteurs || []).filter(i => !i.deleted_at),
    [inspecteurs],
  )

  const suggestions: Suggestion[] = useMemo(() => {
    const result: Suggestion[] = []

    actifs.forEach((ins) => {
      const nom = `${ins.prenom} ${ins.nom}`.trim()
      const parcours = evaluerParcoursCarriere(ins, formations || [], surveillances || [], regles)
      const domaine = libelleDomaineInspecteur(parcours.domainePrincipal)
      const domaineCode = normaliserDomaineInspecteur(ins.domaine_principal)

      // 1. Exigences manquantes ou expirées pour la prochaine nomination
      if (parcours.prochaineEtape) {
        const etape = parcours.prochaineEtape
        for (const ex of etape.exigences) {
          if (ex.statut === 'validee') continue
          const expiree = ex.statut === 'expiree'
          result.push({
            id: `carriere-${ins.id}-${ex.exigenceId}`,
            inspecteurId: ins.id,
            inspecteur: nom,
            exigenceId: ex.exigenceId,
            titre: `${ex.type === 'pratique' ? 'Stage pratique' : 'Former'} : ${ex.libelle}`,
            raison: `${expiree ? 'Exigence expirée' : 'Exigence manquante'} pour la nomination « ${etape.libelle} » `
              + `(${ex.type === 'pratique' ? 'pratique' : 'théorique'}${ex.evaluationMin > 0 ? `, note ≥ ${ex.evaluationMin}/5` : ''})`
              + ` — ${domaine}`,
            priorite: expiree ? 'CRITIQUE' : 'HAUTE',
            domaine,
            categorie: 'nomination',
          })
        }
      }

      // 2. Maintien périodique des compétences (modules du domaine + tronc commun)
      for (const ex of parcours.maintien.exigences) {
        if (ex.statut === 'validee') continue
        const dejaSuggere = result.some(r =>
          r.inspecteurId === ins.id && memeSujet(ex.libelle, r.titre))
        if (dejaSuggere) continue
        const expiree = ex.statut === 'expiree'
        result.push({
          id: `maintien-${ins.id}-${ex.exigenceId}`,
          inspecteurId: ins.id,
          inspecteur: nom,
          exigenceId: ex.exigenceId,
          titre: `Recyclage : ${ex.libelle}`,
          raison: `${expiree ? 'Recyclage expiré' : 'Recyclage non suivi'}`
            + `${ex.validiteAnnees > 0 ? ` (validité ${ex.validiteAnnees} ans)` : ''} — ${domaine}`,
          priorite: expiree ? 'HAUTE' : 'MOYENNE',
          domaine,
          categorie: 'maintien',
        })
      }

      // 3. Veille documentaire OACI : nouveaux documents du kit dans le domaine
      const nouvellesNormes = (kitDocuments || []).filter((doc: any) => {
        if (!doc?.type_document_oaci) return false
        const domainesDoc = Array.isArray(doc.domaines) ? doc.domaines : []
        if (domainesDoc.length === 0) return true
        const docDomaine = domaineDepuisCompetences(domainesDoc.map((d: string) => ({ domaine: d })))
        return !docDomaine || !domaineCode || docDomaine === domaineCode
      })
      for (const doc of nouvellesNormes) {
        const id = `kit-${ins.id}-${doc.id}`
        if (result.some(r => r.id === id)) continue
        result.push({
          id,
          inspecteurId: ins.id,
          inspecteur: nom,
          titre: `Veille : ${doc.nom}`,
          raison: `${doc.type_document_oaci} - ${doc.version} - ${doc.date_revision?.split('T')[0] || ''} — ${domaine}`,
          priorite: 'MOYENNE',
          domaine,
          categorie: 'veille',
        })
      }
    })

    const ordrePriorite: Record<Priorite, number> = { CRITIQUE: 0, HAUTE: 1, MOYENNE: 2 }
    const ordreCategorie: Record<Categorie, number> = { nomination: 0, maintien: 1, veille: 2 }
    return result.sort((a, b) =>
      ordrePriorite[a.priorite] - ordrePriorite[b.priorite]
      || ordreCategorie[a.categorie] - ordreCategorie[b.categorie]
      || a.inspecteur.localeCompare(b.inspecteur),
    )
  }, [actifs, formations, surveillances, kitDocuments, regles])

  const filtered = selectedInsp === 'tous'
    ? suggestions
    : suggestions.filter(s => s.inspecteurId === selectedInsp)
  const nonPrises = filtered.filter(s => !prisEnCompte.has(s.id))

  // Plan annuel glissant par inspecteur (trimestre courant / suivant)
  const planningParInsp = useMemo(() => {
    const map: Record<string, { inspecteur: string; formations: string[]; periode: string; priorite: Priorite }[]> = {}
    const t0 = libelleTrimestre(0)
    const t1 = libelleTrimestre(1)
    actifs.forEach((ins) => {
      const nom = `${ins.prenom} ${ins.nom}`.trim()
      const insSuggestions = suggestions.filter(s => s.inspecteurId === ins.id)
      if (insSuggestions.length === 0) return
      const urgentes = insSuggestions.filter(s => s.priorite === 'CRITIQUE' || s.priorite === 'HAUTE')
      const secondaires = insSuggestions.filter(s => s.priorite === 'MOYENNE')
      const lignes: { inspecteur: string; formations: string[]; periode: string; priorite: Priorite }[] = []
      if (urgentes.length > 0) {
        lignes.push({
          inspecteur: nom,
          formations: urgentes.map(s => s.titre),
          periode: t0,
          priorite: urgentes.some(s => s.priorite === 'CRITIQUE') ? 'CRITIQUE' : 'HAUTE',
        })
      }
      if (secondaires.length > 0) {
        lignes.push({
          inspecteur: nom,
          formations: secondaires.map(s => s.titre),
          periode: t1,
          priorite: 'MOYENNE',
        })
      }
      if (lignes.length > 0) map[ins.id] = lignes
    })
    return map
  }, [actifs, suggestions])

  return (
    <div className="space-y-4 animate-fade-up" data-role={userRole}>
      <div className="view-toggle">
        <button type="button" className={view === 'suggestions' ? 'active' : ''} onClick={() => setView('suggestions')}>
          <Lightbulb className="w-4 h-4" /> Suggestions
        </button>
        <button type="button" className={view === 'planning' ? 'active' : ''} onClick={() => setView('planning')}>
          <Calendar className="w-4 h-4" /> Planning annuel
        </button>
      </div>

      <p className="flex items-start gap-2 rounded-lg border border-border bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
        <Info className="w-4 h-4 text-brand mt-0.5 shrink-0" aria-hidden="true" />
        <span>
          Suggestions générées à partir du <strong className="text-foreground">parcours de carrière</strong> :
          formations manquantes ou expirées pour la prochaine nomination, recyclages du maintien des compétences
          (3 ans / 5 ans) et veille réglementaire OACI, filtrés sur le domaine fixe de chaque inspecteur.
        </span>
      </p>

      {view === 'suggestions' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filtrer les suggestions par inspecteur"
              className="form-select"
              value={selectedInsp}
              onChange={e => setSelectedInsp(e.target.value)}
            >
              <option value="tous">Tous les inspecteurs</option>
              {actifs.map(i => <option key={i.id} value={i.id}>{i.prenom} {i.nom}</option>)}
            </select>
            <button
              type="button"
              className="btn btn-secondary btn-sm gap-1.5"
              onClick={() => setPrisEnCompte(new Set())}
              disabled={prisEnCompte.size === 0}
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              Réafficher tout
            </button>
            <span className="text-xs text-muted-foreground ml-auto">
              {nonPrises.length} suggestion{nonPrises.length > 1 ? 's' : ''} en attente
            </span>
          </div>

          {nonPrises.length === 0 && (
            <div className="text-center py-10">
              <CheckCircle2 className="w-10 h-10 text-success mx-auto mb-2" />
              <p className="font-medium">Toutes les formations sont planifiées</p>
            </div>
          )}

          {nonPrises.map(s => (
            <div key={s.id} className={`card p-4 border-l-4 ${s.priorite === 'CRITIQUE' ? 'border-l-danger' : s.priorite === 'HAUTE' ? 'border-l-warning' : 'border-l-brand'}`}>
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 mb-1">
                    <span className={`badge ${s.priorite === 'CRITIQUE' ? 'danger' : s.priorite === 'HAUTE' ? 'warning' : 'primary'}`}>{s.priorite}</span>
                    <span className="badge neutral text-[11px] gap-1">
                      {s.categorie === 'nomination'
                        ? <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                        : s.categorie === 'maintien'
                          ? <RefreshCw className="w-3 h-3" aria-hidden="true" />
                          : <Lightbulb className="w-3 h-3" aria-hidden="true" />}
                      {LIBELLES_CATEGORIE[s.categorie]}
                    </span>
                    <span className="font-medium text-sm">{s.titre}</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    <User className="w-3 h-3 inline mr-1" aria-hidden="true" />
                    {s.inspecteur} - {s.raison}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-sm btn-primary shrink-0"
                  onClick={() => setPrisEnCompte(prev => new Set(prev).add(s.id))}
                >
                  <Sparkles className="w-3.5 h-3.5" /> Planifier
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {view === 'planning' && (
        <div className="space-y-4">
          <p className="text-sm font-semibold flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-brand" /> Plan annuel glissant de formation des inspecteurs
          </p>
          {actifs.map((ins) => {
            const plan = planningParInsp[ins.id]
            if (!plan) return null
            const parcours = evaluerParcoursCarriere(ins, formations || [], surveillances || [], regles)
            const prochaine = parcours.prochaineEtape ? LABELS_GRADES[parcours.prochaineEtape.grade] : undefined
            return (
              <Card key={ins.id} className="overflow-hidden border-border"
                heading={
                  <div className="flex flex-wrap items-center gap-2">
                    <User className="w-4 h-4 text-brand" />
                    <span className="font-semibold">{ins.prenom} {ins.nom}</span>
                    <span className="text-xs text-muted-foreground">{libelleDomaineInspecteur(ins.domaine_principal)}</span>
                    {prochaine && (
                      <span className="badge neutral text-[11px]">Prochain grade : {prochaine}</span>
                    )}
                  </div>
                }
              >
                <table className="table table-compact w-full">
                  <thead>
                    <tr>
                      <th scope="col">Période</th>
                      <th scope="col">Formation</th>
                      <th scope="col">Priorité</th>
                    </tr>
                  </thead>
                  <tbody>
                    {plan.map((p, i) => (
                      <tr key={i}>
                        <td className="text-xs font-medium">{p.periode}</td>
                        <td className="text-xs">{p.formations.join(', ') || '-'}</td>
                        <td>
                          <span className={`badge ${p.priorite === 'CRITIQUE' ? 'danger' : p.priorite === 'HAUTE' ? 'warning' : 'primary'}`}>
                            {p.priorite}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            )
          })}
          {Object.keys(planningParInsp).length === 0 && (
            <div className="text-center py-10 text-muted-foreground text-sm">Aucun besoin de formation identifié</div>
          )}
        </div>
      )}
    </div>
  )
}

export default FormationSuggestions
