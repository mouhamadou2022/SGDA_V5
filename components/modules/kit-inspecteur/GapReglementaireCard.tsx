// components/modules/kit-inspecteur/GapReglementaireCard.tsx
// Regulatory Gap Analyzer (Lot 5) — carte en lecture seule dans le Kit Inspecteur.
// Réutilise le moteur pur lib/ia/regulatoryGapAnalyzer (mappings Kit, complianceEngine,
// OACI reference, détection d'extraits pauvres existante). Aucune donnée modifiée.

'use client'

import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, Scale, SearchCheck } from 'lucide-react'
import { useAppStore } from '@/lib/store'
import { Card } from '@/components/ui/card'
import { analyserGapsReglementaires, type PrioriteGap } from '@/lib/ia/regulatoryGapAnalyzer'

const PRIORITE_BADGE: Record<PrioriteGap, string> = {
  critique: 'badge danger',
  haute: 'badge warning',
  moyenne: 'badge primary',
  basse: 'badge neutral',
}

function couleurScore(score: number): string {
  if (score >= 80) return 'text-success'
  if (score >= 60) return 'text-brand'
  if (score >= 40) return 'text-warning'
  return 'text-danger'
}

export default function GapReglementaireCard() {
  const documents = useAppStore(s => s.kitDocuments)
  const ecarts = useAppStore(s => s.ecarts)
  const surveillances = useAppStore(s => s.surveillances)
  const aerodromes = useAppStore(s => s.aerodromes)
  const ensureKitDocumentContents = useAppStore(s => s.ensureKitDocumentContents)
  const [aerodromeId, setAerodromeId] = useState('')
  const [ouvert, setOuvert] = useState(false)

  // L'analyse de couverture a besoin du texte intégral des documents ; il est
  // exclu du chargement initial et hydraté à l'ouverture de cette carte.
  useEffect(() => {
    if (!ouvert) return
    void ensureKitDocumentContents()
  }, [ouvert, ensureKitDocumentContents])

  const aerodrome = useMemo(
    () => aerodromes.find(a => a.id === aerodromeId) || null,
    [aerodromes, aerodromeId],
  )

  const rapport = useMemo(() => analyserGapsReglementaires({
    documents,
    ecarts,
    surveillances,
    aerodromeId: aerodromeId || null,
    typeEntite: aerodrome?.type_entite === 'helistation'
      ? 'helistation'
      : aerodrome?.type_entite === 'mixte' ? 'mixte' : 'aerodrome',
  }), [documents, ecarts, surveillances, aerodromeId, aerodrome])

  const nbAlertes = rapport.recommandations.filter(r => r.priorite === 'critique' || r.priorite === 'haute').length

  return (
    <Card
      icon={<Scale className="w-4 h-4 text-brand" />}
      heading={(
        <button
          type="button"
          onClick={() => setOuvert(o => !o)}
          aria-expanded={ouvert}
          aria-controls="gap-reglementaire-contenu"
          className="flex items-center gap-2 text-left hover:text-brand transition-colors"
        >
          {ouvert ? <ChevronDown className="w-4 h-4 shrink-0" /> : <ChevronRight className="w-4 h-4 shrink-0" />}
          <span>Regulatory Gap Analyzer — couverture réglementaire</span>
        </button>
      )}
      badge={(
        <span className={`badge text-xs ${nbAlertes > 0 ? 'warning' : 'success'}`}>
          {nbAlertes > 0 ? `${nbAlertes} écart(s) prioritaire(s)` : 'Couverture conforme'}
        </span>
      )}
      contentClassName={ouvert ? undefined : 'hidden'}
    >
      <div id="gap-reglementaire-contenu" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <p className="text-sm text-muted-foreground max-w-2xl">
            Compare le référentiel du Kit aux domaines de surveillance, aux chapitres attendus et aux écarts ouverts.
            Analyse déterministe (mappings documentaires, OACI et complianceEngine existants) — lecture seule.
          </p>
          <label className="text-xs text-foreground">
            <span className="block mb-1 text-muted-foreground">Périmètre aérodrome</span>
            <select
              aria-label="Périmètre aérodrome du Gap Analyzer"
              value={aerodromeId}
              onChange={e => setAerodromeId(e.target.value)}
              className="form-select text-sm min-w-52"
            >
              <option value="">Tous les aérodromes</option>
              {aerodromes.filter(a => !a.deleted_at).map(a => (
                <option key={a.id} value={a.id}>{a.code_oaci} — {a.nom}</option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div className="rounded-lg bg-brand-soft p-3 text-center">
            <p className="text-xs text-muted-foreground">Couverture globale</p>
            <p className={`text-2xl font-bold ${couleurScore(rapport.scoreGlobal)}`}>{rapport.scoreGlobal}%</p>
          </div>
          <div className="rounded-lg bg-brand-soft p-3 text-center">
            <p className="text-xs text-muted-foreground">Documentaire</p>
            <p className={`text-2xl font-bold ${couleurScore(rapport.scoreCouvertureDocumentaire)}`}>{rapport.scoreCouvertureDocumentaire}%</p>
          </div>
          <div className="rounded-lg bg-brand-soft p-3 text-center">
            <p className="text-xs text-muted-foreground">Surveillance</p>
            <p className={`text-2xl font-bold ${couleurScore(rapport.scoreCouvertureSurveillance)}`}>{rapport.scoreCouvertureSurveillance}%</p>
          </div>
        </div>

        <div className="rounded-lg border border-border p-3">
          <p className="text-xs font-semibold text-foreground mb-2 flex items-center gap-1.5">
            <SearchCheck className="w-3.5 h-3.5 text-brand" /> Couverture par domaine
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            {rapport.domaines.map(d => {
              const pct = Math.round(d.tauxDocumentaire * 100)
              const cls = pct >= 80 ? 'text-success' : pct >= 60 ? 'text-brand' : pct >= 40 ? 'text-warning' : 'text-danger'
              return (
                <div key={d.code} className="rounded-lg border border-border/70 p-2.5 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-foreground">{d.code}</span>
                    <span className={`font-mono font-bold ${cls}`}>{pct}%</span>
                  </div>
                  <p className="text-muted-foreground truncate" title={d.label}>{d.label}</p>
                  <div className="progress h-1.5">
                    <div className="progress-bar" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <span className={`badge text-[10px] ${d.documentsActifs > 0 ? 'success' : 'danger'}`}>
                      {d.documentsActifs} doc actif{d.documentsActifs > 1 ? 's' : ''}
                    </span>
                    {d.chapitresManquants.length > 0 && (
                      <span className="badge warning text-[10px]" title={`Chapitres manquants : ${d.chapitresManquants.join(', ')}`}>
                        {d.chapitresManquants.length} chap. manquant{d.chapitresManquants.length > 1 ? 's' : ''}
                      </span>
                    )}
                    <span className={`badge text-[10px] ${d.surveillanceRecente ? 'success' : 'warning'}`}>
                      {d.surveillanceRecente
                        ? 'surv. récente'
                        : d.moisDepuisDerniere != null ? `surv. ${d.moisDepuisDerniere} mois` : 'aucune surv.'}
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {rapport.ecartsSansReference.length > 0 && (
          <div className="rounded-lg border border-warning/30 bg-warning-soft/40 p-3 text-xs">
            <p className="font-semibold text-foreground flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-warning" />
              {rapport.ecartsSansReference.length} écart(s) sans référence réglementaire
            </p>
            <p className="text-muted-foreground mt-1">
              {rapport.ecartsSansReference.slice(0, 6).map(e => e.reference || e.ecartId).join(', ')}
            </p>
          </div>
        )}

        <div>
          <p className="text-xs font-semibold text-foreground mb-2">Recommandations priorisées</p>
          {rapport.recommandations.length === 0 ? (
            <p className="text-sm text-success flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" /> Aucun gap réglementaire prioritaire détecté.
            </p>
          ) : (
            <div className="space-y-2">
              {rapport.recommandations.slice(0, 8).map((r, i) => (
                <div key={`${r.titre}-${i}`} className="rounded-lg border border-border/70 p-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-foreground">{r.titre}</span>
                    <span className={`${PRIORITE_BADGE[r.priorite]} text-[10px]`}>{r.priorite}</span>
                  </div>
                  <p className="text-muted-foreground mt-1">{r.detail}</p>
                  <p className="text-foreground mt-1"><span className="font-medium">Action :</span> {r.action}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        <p className="text-[11px] text-muted-foreground">{rapport.synthese}</p>
      </div>
    </Card>
  )
}
