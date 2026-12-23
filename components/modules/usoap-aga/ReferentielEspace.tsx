'use client'

// components/modules/usoap-aga/ReferentielEspace.tsx
// Espace 2 — Référentiel PQ AGA : consultation verbatim par édition, EC, PPQ,
// numéro ou texte. Aucun texte n'est reformulé ni tronqué à l'affichage complet.

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { EC_CODES, EC_LIBELLES } from '@/lib/usoap/constantes'
import { appelApi, BlocErreur, Champ, Chargement, classesInput, EspaceUsoapProps, formatDate, TableSimple, classesTable, Vide } from './helpers'

export function ReferentielEspace({ cycle }: EspaceUsoapProps) {
  const [editions, setEditions] = useState<any[]>([])
  const [editionId, setEditionId] = useState<string>('')
  const [ec, setEc] = useState('')
  const [ppq, setPpq] = useState<'tous' | 'oui' | 'non'>('tous')
  const [recherche, setRecherche] = useState('')
  const [resultat, setResultat] = useState<{ edition: any; items: any[] } | null>(null)
  const [limite, setLimite] = useState(10)
  const [chargement, setChargement] = useState(true)
  const [erreur, setErreur] = useState('')

  useEffect(() => {
    appelApi<any>('referentiel/editions')
      .then(r => {
        const items = r?.items ?? []
        setEditions(items)
        const active = items.find((e: any) => e.statut === 'active')
        const choix = cycle?.edition_id || active?.id || items[0]?.id || ''
        setEditionId(prev => prev || choix)
      })
      .catch(e => setErreur((e as Error).message))
  }, [cycle])

  const charger = useCallback(async () => {
    if (!editionId) { setResultat({ edition: null, items: [] }); setChargement(false); return }
    setChargement(true)
    setErreur('')
    try {
      const params = new URLSearchParams()
      params.set('edition_id', editionId)
      if (ec) params.set('ec', ec)
      if (ppq === 'oui') params.set('ppq', 'true')
      if (ppq === 'non') params.set('ppq', 'false')
      if (recherche.trim()) params.set('recherche', recherche.trim())
      const r = await appelApi<any>(`referentiel/pq?${params.toString()}`)
      setResultat(r)
      setLimite(10)
    } catch (e) {
      setErreur((e as Error).message)
    } finally {
      setChargement(false)
    }
  }, [editionId, ec, ppq, recherche])

  useEffect(() => { charger() }, [charger])

  const items = resultat?.items ?? []
  const visibles = useMemo(() => items.slice(0, limite), [items, limite])
  const nbPpq = useMemo(() => items.filter((p: any) => p.ppq).length, [items])

  return (
    <div className="space-y-4">
      <Card
        title="Référentiel OACI USOAP CMA — AGA"
        subtitle="Textes verbatim des questions de protocole et directives d’examen des preuves, versionnés par édition"
        variant="role"
        badge={resultat?.edition ? <Badge variant={resultat.edition.statut === 'active' ? 'success' : 'warning'}>{resultat.edition.statut}</Badge> : undefined}
      >
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          <Champ label="Édition">
            <select className={classesInput} value={editionId} onChange={e => setEditionId(e.target.value)}>
              <option value="">— Sélectionner —</option>
              {editions.map((e: any) => (
                <option key={e.id} value={e.id}>
                  {e.code_edition} — {e.revision || ''} ({e.statut})
                </option>
              ))}
            </select>
          </Champ>
          <Champ label="Élément critique">
            <select className={classesInput} value={ec} onChange={e => setEc(e.target.value)}>
              <option value="">Tous les EC</option>
              {EC_CODES.map(code => (
                <option key={code} value={code}>{code} — {EC_LIBELLES[code]}</option>
              ))}
            </select>
          </Champ>
          <Champ label="PQ prioritaires (PPQ)">
            <select className={classesInput} value={ppq} onChange={e => setPpq(e.target.value as any)}>
              <option value="tous">Toutes</option>
              <option value="oui">PPQ uniquement</option>
              <option value="non">Hors PPQ</option>
            </select>
          </Champ>
          <Champ label="Recherche (numéro, texte, référence)">
            <input className={classesInput} value={recherche} onChange={e => setRecherche(e.target.value)} placeholder="ex. 8.241, piste…" />
          </Champ>
        </div>
        {resultat?.edition && (
          <p className="text-xs text-foreground/60 mt-3">
            {resultat.edition.libelle} • édition du {formatDate(resultat.edition.date_edition)} • {items.length} PQ affichée(s), dont {nbPpq} PPQ
          </p>
        )}
      </Card>

      {erreur && <BlocErreur message={erreur} onRetry={charger} />}

      {chargement ? <Chargement /> : !resultat?.edition ? (
        <Card title="Aucune édition disponible" variant="role">
          <Vide message="Importez d’abord le référentiel DOCX dans l’espace « Évolution du référentiel »." />
        </Card>
      ) : visibles.length === 0 ? (
        <Card variant="role"><Vide message="Aucune PQ ne correspond aux filtres." /></Card>
      ) : (
        <div className="space-y-3">
          {visibles.map((p: any) => (
            <Card key={p.id} variant="level" levelColor={p.ppq ? 'primary' : 'none'} size="sm">
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <span className="text-base font-bold text-foreground">{p.numero_affiche}</span>
                <Badge variant="neutral">{p.ec_code}</Badge>
                {p.ppq && <Badge variant="primary">PPQ</Badge>}
                {p.references_oaci && <span className="text-xs text-foreground/60">Réf. : {p.references_oaci}</span>}
                <span className="text-xs text-foreground/45 ml-auto">canonique : {(Array.isArray(p.pq) ? p.pq[0] : p.pq)?.code_canonique || p.pq_id}</span>
              </div>
              <div className="space-y-3 text-sm">
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-foreground/55">Question de protocole</div>
                  <p className="whitespace-pre-wrap text-foreground mt-1">{p.question_texte}</p>
                </div>
                <details>
                  <summary className="cursor-pointer text-sm font-medium text-brand">
                    Directives pour l’examen des preuves{p.notes_auditeur ? ' et notes' : ''}
                  </summary>
                  <div className="space-y-3 mt-2">
                    <div>
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-foreground/55">Directives pour l’examen des preuves</div>
                      <p className="whitespace-pre-wrap text-foreground/90 mt-1">{p.directives_texte}</p>
                    </div>
                    {p.notes_auditeur && (
                      <div>
                        <div className="text-[11px] font-semibold uppercase tracking-wide text-foreground/55">Notes</div>
                        <p className="whitespace-pre-wrap text-foreground/80 mt-1">{p.notes_auditeur}</p>
                      </div>
                    )}
                  </div>
                </details>
              </div>
            </Card>
          ))}
          {items.length > visibles.length && (
            <div className="text-center">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setLimite(l => l + 20)}>
                Afficher 20 PQ supplémentaires ({visibles.length}/{items.length})
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
