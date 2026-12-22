'use client'

// components/modules/usoap-aga/GraphiquesPac.tsx
// Cockpit graphique PAC : compteurs, taux documentés (numérateur/dénominateur
// visibles) et 6 graphiques interactifs avec tableau alternatif accessible.
// Réutilisé par l'espace 9 du module USOAP et par le portail DG (lecture seule).

import React, { useState } from 'react'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { EC_CODES, EC_LIBELLES, STATUTS_SOUMISSION_PAC_LIBELLES, ETAPES_PAC_LIBELLES } from '@/lib/usoap/constantes'
import { TableSimple, classesTable, pourcentage } from './helpers'

const COULEURS = {
  planifie: 'var(--s-ink-3)',
  en_cours: 'var(--s-info)',
  declare: 'var(--s-accent)',
  demontree: 'var(--s-warn)',
  efficacite: 'var(--s-ok)',
  resolue: 'var(--s-ok)',
}

const COULEURS_PIE = [
  'var(--s-ink-3)', 'var(--s-warn)', 'var(--s-accent)', 'var(--s-info)', 'var(--s-danger)', 'var(--s-ok)',
]

function GraphiqueCard({
  titre,
  sousTitre,
  children,
  tableau,
}: {
  titre: string
  sousTitre?: string
  children: React.ReactNode
  tableau: React.ReactNode
}) {
  return (
    <Card title={titre} subtitle={sousTitre} variant="role">
      <div className="space-y-3">
        {children}
        <details className="text-xs">
          <summary className="cursor-pointer text-brand font-medium">Tableau de données alternatif</summary>
          <div className="mt-2">{tableau}</div>
        </details>
      </div>
    </Card>
  )
}

function GraphiquePie({
  data,
  nameKey,
  valueKey,
}: {
  data: Array<Record<string, any>>
  nameKey: string
  valueKey: string
}) {
  const total = data.reduce((acc, d) => acc + (Number(d[valueKey]) || 0), 0)
  if (total === 0) return <div className="text-sm text-foreground/55 py-8 text-center">Aucune donnée à afficher.</div>
  // Rendu SVG simple en anneau (pas de dépendance supplémentaire au thème store).
  return (
    <div className="flex flex-wrap items-center gap-4 py-2">
      <svg viewBox="0 0 42 42" className="w-40 h-40" role="img" aria-label="Répartition des PAC">
        <circle cx="21" cy="21" r="15.9155" fill="transparent" stroke="var(--border)" strokeWidth="6" />
        {(() => {
          let offset = 0
          return data.filter(d => (Number(d[valueKey]) || 0) > 0).map((d, i) => {
            const pct = ((Number(d[valueKey]) || 0) / total) * 100
            const dash = `${pct} ${100 - pct}`
            const el = (
              <circle
                key={String(d[nameKey])}
                cx="21"
                cy="21"
                r="15.9155"
                fill="transparent"
                stroke={COULEURS_PIE[i % COULEURS_PIE.length]}
                strokeWidth="6"
                strokeDasharray={dash}
                strokeDashoffset={-offset}
                transform="rotate(-90 21 21)"
              />
            )
            offset += pct
            return el
          })
        })()}
      </svg>
      <ul className="text-sm space-y-1">
        {data.map((d, i) => (
          <li key={String(d[nameKey])} className="flex items-center gap-2">
            <span className="inline-block w-3 h-3 rounded-sm" style={{ background: COULEURS_PIE[i % COULEURS_PIE.length] }} />
            <span className="text-foreground">{String(d[nameKey])}</span>
            <span className="font-semibold text-foreground">{Number(d[valueKey]) || 0}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

export interface GraphiquesPacProps {
  compteurs: any
  taux: Record<string, any> | null
  graphiques: any
  onSelectEc?: (ec: string) => void
  ecSelectionne?: string | null
  lectureSeule?: boolean
}

export function GraphiquesPac({ compteurs, taux, graphiques, onSelectEc, ecSelectionne, lectureSeule }: GraphiquesPacProps) {
  const [modeRepartition, setModeRepartition] = useState<'soumission' | 'mise_en_oeuvre'>('soumission')

  if (!graphiques && !compteurs) {
    return <div className="text-sm text-foreground/60 py-6">Aucune donnée de cockpit disponible pour ce cycle.</div>
  }

  const repartition = modeRepartition === 'soumission'
    ? (graphiques?.repartition_soumission ?? []).map((r: any) => ({ ...r, libelle: STATUTS_SOUMISSION_PAC_LIBELLES[r.statut as keyof typeof STATUTS_SOUMISSION_PAC_LIBELLES] || r.libelle || r.statut }))
    : (graphiques?.repartition_mise_en_oeuvre ?? []).map((r: any) => ({ ...r, libelle: ETAPES_PAC_LIBELLES[(r.statut === 'planifie' ? 'planifiee' : r.statut) as keyof typeof ETAPES_PAC_LIBELLES] || r.libelle || r.statut }))

  const compteursAffiches: Array<[string, number | undefined]> = [
    ['Total PAC', compteurs?.total_pac],
    ['Non soumis', compteurs?.non_soumis],
    ['En attente évaluation OACI', compteurs?.en_attente_evaluation],
    ['Acceptés OACI', compteurs?.acceptes],
    ['Retournés pour complément', compteurs?.retourne_complement],
    ['Rejetés', compteurs?.rejetes],
    ['En cours de mise en œuvre', compteurs?.en_cours_mise_en_oeuvre],
    ['Déclarés réalisés', compteurs?.declares_realises],
    ['Mise en œuvre démontrée', compteurs?.mise_en_oeuvre_demontree],
    ['Efficacité vérifiée', compteurs?.efficacite_verifiee],
    ['Déficience résolue (interne)', compteurs?.deficience_resolue],
    ['PAC en retard', compteurs?.en_retard],
    ['Déficiences (total)', compteurs?.deficiences_total],
    ['Déficiences résolues internes', compteurs?.deficiences_resolues_internes],
    ['Déficiences résolues OACI', compteurs?.deficiences_resolues_officielles],
    ['PAC multi-EC', compteurs?.pac_multi_ec],
  ]

  return (
    <div className="space-y-5">
      <Card title="Compteurs du cycle" variant="role">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {compteursAffiches.map(([libelle, valeur]) => (
            <div key={libelle} className="rounded-lg border border-border bg-muted/20 px-3 py-2">
              <div className="text-[11px] uppercase tracking-wide text-foreground/60">{libelle}</div>
              <div className="text-xl font-bold text-foreground">{valeur ?? 0}</div>
            </div>
          ))}
        </div>
      </Card>

      {taux && (
        <Card title="Indicateurs de performance — formules documentées" variant="role">
          <TableSimple colonnes={['Indicateur', 'Formule', 'Numérateur', 'Dénominateur', 'Valeur', 'Source']} ariaLabel="Taux PAC">
            {Object.entries(taux).map(([cle, t]: [string, any]) => (
              <tr key={cle}>
                <td className={classesTable.td}>{t?.libelle || cle}</td>
                <td className={`${classesTable.td} text-xs text-foreground/70`}>{t?.formule || '—'}</td>
                <td className={classesTable.td}>{t?.numerateur ?? 0}</td>
                <td className={classesTable.td}>{t?.denominateur ?? 0}</td>
                <td className={`${classesTable.td} font-semibold`}>{pourcentage(t?.valeur)}</td>
                <td className={classesTable.td}>
                  <Badge variant={t?.badge === 'officiel' ? 'success' : t?.badge === 'interne' ? 'warning' : 'neutral'}>
                    {t?.badge === 'officiel' ? 'Officiel OACI' : t?.badge === 'interne' ? 'Interne' : 'Administratif'}
                  </Badge>
                </td>
              </tr>
            ))}
          </TableSimple>
        </Card>
      )}

      {onSelectEc && (
        <Card title="Drill-down par élément critique (EC-1 à EC-8)" variant="role">
          <div className="flex flex-wrap gap-2">
            {EC_CODES.map(ec => (
              <button
                key={ec}
                type="button"
                onClick={() => onSelectEc(ec)}
                className={`btn btn-sm ${ecSelectionne === ec ? 'btn-primary' : 'btn-secondary'}`}
                title={EC_LIBELLES[ec]}
              >
                {ec}
              </button>
            ))}
          </div>
          <p className="text-xs text-foreground/60 mt-2">
            Cliquez sur un EC pour afficher les PQ, déficiences, PAC, responsables, échéances et preuves liés.
          </p>
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <GraphiqueCard
          titre="1. Progression des PAC par élément critique"
          sousTitre="PAC par EC et état d'étape de mise en œuvre (les 6 étapes)"
          tableau={(
            <TableSimple colonnes={['EC', 'Planifié', 'En cours', 'Déclaré réalisé', 'Démontré', 'Efficacité', 'Résolue', 'Total']}>
              {(graphiques?.barres_par_ec ?? []).map((r: any) => (
                <tr key={r.ec}>
                  <td className={classesTable.td}>{r.ec}</td>
                  <td className={classesTable.td}>{r.planifie ?? 0}</td>
                  <td className={classesTable.td}>{r.en_cours ?? 0}</td>
                  <td className={classesTable.td}>{r.declare_realise ?? 0}</td>
                  <td className={classesTable.td}>{r.mise_en_oeuvre_demontree ?? 0}</td>
                  <td className={classesTable.td}>{r.efficacite_verifiee ?? 0}</td>
                  <td className={classesTable.td}>{r.deficience_resolue ?? 0}</td>
                  <td className={classesTable.td}>{r.total ?? 0}</td>
                </tr>
              ))}
            </TableSimple>
          )}
        >
          <ResponsiveContainer width="100%" height={280}>
            <BarChart data={graphiques?.barres_par_ec ?? []} margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
              <XAxis dataKey="ec" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="planifie" name="Planifié" fill={COULEURS.planifie} radius={[3, 3, 0, 0]} />
              <Bar dataKey="en_cours" name="En cours" fill={COULEURS.en_cours} radius={[3, 3, 0, 0]} />
              <Bar dataKey="declare_realise" name="Déclaré réalisé" fill={COULEURS.declare} radius={[3, 3, 0, 0]} />
              <Bar dataKey="mise_en_oeuvre_demontree" name="Mise en œuvre démontrée" fill={COULEURS.demontree} radius={[3, 3, 0, 0]} />
              <Bar dataKey="efficacite_verifiee" name="Efficacité vérifiée" fill={COULEURS.efficacite} radius={[3, 3, 0, 0]} />
              <Bar dataKey="deficience_resolue" name="Déficience résolue" fill={COULEURS.resolue} radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </GraphiqueCard>

        <GraphiqueCard
          titre="2. Répartition des PAC par statut"
          sousTitre="Axe distinct : soumission OACI ou mise en œuvre"
          tableau={(
            <TableSimple colonnes={['Statut', 'Nombre']}>
              {repartition.map((r: any) => (
                <tr key={r.statut}>
                  <td className={classesTable.td}>{r.libelle}</td>
                  <td className={classesTable.td}>{r.valeur}</td>
                </tr>
              ))}
            </TableSimple>
          )}
        >
          <div className="flex gap-2">
            <button
              type="button"
              className={`btn btn-sm ${modeRepartition === 'soumission' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setModeRepartition('soumission')}
            >
              Soumission OACI
            </button>
            <button
              type="button"
              className={`btn btn-sm ${modeRepartition === 'mise_en_oeuvre' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setModeRepartition('mise_en_oeuvre')}
            >
              Mise en œuvre
            </button>
          </div>
          <GraphiquePie data={repartition} nameKey="libelle" valueKey="valeur" />
        </GraphiqueCard>

        <GraphiqueCard
          titre="3. Évolution mensuelle des PAC"
          sousTitre="État reconstruit à fin de mois depuis les dates réelles d'étapes et de soumission"
          tableau={(
            <TableSimple colonnes={['Mois', 'Planifiées', 'En cours', 'Déclarées', 'Démontrées', 'Efficacité', 'Résolues', 'Soumises', 'Acceptées']}>
              {(graphiques?.evolution_mensuelle ?? []).map((r: any) => (
                <tr key={r.mois}>
                  <td className={classesTable.td}>{r.mois}</td>
                  <td className={classesTable.td}>{r.planifiees ?? 0}</td>
                  <td className={classesTable.td}>{r.en_cours ?? 0}</td>
                  <td className={classesTable.td}>{r.declarees ?? 0}</td>
                  <td className={classesTable.td}>{r.demontrees ?? 0}</td>
                  <td className={classesTable.td}>{r.efficacite ?? 0}</td>
                  <td className={classesTable.td}>{r.resolues ?? 0}</td>
                  <td className={classesTable.td}>{r.soumises ?? 0}</td>
                  <td className={classesTable.td}>{r.acceptees ?? 0}</td>
                </tr>
              ))}
            </TableSimple>
          )}
        >
          {(graphiques?.evolution_mensuelle ?? []).length === 0 ? (
            <div className="text-sm text-foreground/55 py-8 text-center">Aucun mois exploitable pour le moment.</div>
          ) : (
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={graphiques?.evolution_mensuelle ?? []} margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="mois" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="planifiees" name="Planifiées" fill="var(--s-ink-3)" />
                <Bar dataKey="soumises" name="Soumises" fill="var(--s-info)" />
                <Bar dataKey="acceptees" name="Acceptées" fill="var(--s-accent)" />
                <Bar dataKey="declarees" name="Déclarées" fill="var(--s-warn)" />
                <Bar dataKey="resolues" name="Résolues" fill="var(--s-ok)" />
              </BarChart>
            </ResponsiveContainer>
          )}
        </GraphiqueCard>

        <GraphiqueCard
          titre="4. Déficiences par élément critique"
          sousTitre="Résolues (interne), résolues OACI et persistantes"
          tableau={(
            <TableSimple colonnes={['EC', 'Total', 'Résolues internes', 'Résolues OACI', 'Persistantes']}>
              {(graphiques?.comparatif_ec ?? []).map((r: any) => (
                <tr key={r.ec}>
                  <td className={classesTable.td}>{r.ec}</td>
                  <td className={classesTable.td}>{r.total}</td>
                  <td className={classesTable.td}>{r.resolues_internes}</td>
                  <td className={classesTable.td}>{r.resolues_officielles}</td>
                  <td className={classesTable.td}>{r.persistantes}</td>
                </tr>
              ))}
            </TableSimple>
          )}
        >
          <ResponsiveContainer width="100%" height={280}>
            <BarChart data={graphiques?.comparatif_ec ?? []} margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
              <XAxis dataKey="ec" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="total" name="Total" fill="var(--s-ink-3)" />
              <Bar dataKey="resolues_internes" name="Résolues internes" fill="var(--s-info)" />
              <Bar dataKey="resolues_officielles" name="Résolues OACI" fill="var(--s-ok)" />
              <Bar dataKey="persistantes" name="Persistantes" fill="var(--s-danger)" />
            </BarChart>
          </ResponsiveContainer>
        </GraphiqueCard>

        <GraphiqueCard
          titre="5. PAC en retard par structure responsable"
          sousTitre="Structure responsable unique du PAC ; détail multi-structures au clic"
          tableau={(
            <TableSimple colonnes={['Structure', 'En retard', 'Total PAC']}>
              {(graphiques?.retards_par_structure ?? []).map((r: any) => (
                <tr key={r.structure_id || r.structure}>
                  <td className={classesTable.td}>{r.structure}</td>
                  <td className={classesTable.td}>{r.en_retard}</td>
                  <td className={classesTable.td}>{r.total}</td>
                </tr>
              ))}
            </TableSimple>
          )}
        >
          {(graphiques?.retards_par_structure ?? []).length === 0 ? (
            <div className="text-sm text-foreground/55 py-8 text-center">Aucune structure concernée.</div>
          ) : (
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={graphiques?.retards_par_structure ?? []} margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="structure" tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="en_retard" name="En retard" fill="var(--s-danger)" />
                <Bar dataKey="total" name="Total" fill="var(--s-ink-3)" />
              </BarChart>
            </ResponsiveContainer>
          )}
        </GraphiqueCard>

        <GraphiqueCard
          titre="6. Efficacité restant à démontrer par EC"
          sousTitre="Étapes 4 (mise en œuvre démontrée) et 5 (efficacité vérifiée) non atteintes"
          tableau={(
            <TableSimple colonnes={['EC', 'Total', 'Étape 4 non atteinte', 'Étape 5 non atteinte (étape 4 atteinte)', 'Efficacité restante']}>
              {(graphiques?.efficacite_a_demontrer ?? []).map((r: any) => (
                <tr key={r.ec}>
                  <td className={classesTable.td}>{r.ec}</td>
                  <td className={classesTable.td}>{r.total}</td>
                  <td className={classesTable.td}>{r.etape4_non_atteinte}</td>
                  <td className={classesTable.td}>{r.etape5_non_atteinte}</td>
                  <td className={classesTable.td}>{r.efficacite_restante}</td>
                </tr>
              ))}
            </TableSimple>
          )}
        >
          <ResponsiveContainer width="100%" height={280}>
            <BarChart data={graphiques?.efficacite_a_demontrer ?? []} margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
              <XAxis dataKey="ec" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="etape4_non_atteinte" name="Étape 4 non atteinte" fill="var(--s-ink-3)" />
              <Bar dataKey="etape5_non_atteinte" name="Étape 5 non atteinte" fill="var(--s-warn)" />
              <Bar dataKey="efficacite_restante" name="Efficacité restante" fill="var(--s-danger)" />
            </BarChart>
          </ResponsiveContainer>
        </GraphiqueCard>
      </div>

      {lectureSeule && (
        <p className="text-xs text-foreground/55">
          Espace en lecture seule : aucune donnée n'est modifiable depuis cet écran.
        </p>
      )}
    </div>
  )
}
