'use client'

// components/modules/usoap-aga/EcDetailPanel.tsx
// Drill-down d'un élément critique EC : PQ concernées, évaluations, résultats
// officiels, déficiences, PAC, responsables, échéances, preuves et alertes.

import React from 'react'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { EC_LIBELLES, ETAPES_PAC_LIBELLES, STATUTS_SOUMISSION_PAC_LIBELLES } from '@/lib/usoap/constantes'
import { TableSimple, classesTable, formatDate, pourcentage, texteCourt, Vide, BadgeOfficiel, BadgeInterne } from './helpers'

export function EcDetailPanel({ detail }: { detail: any }) {
  if (!detail) return null
  const ec = String(detail.ec_code || '')
  const pqs = detail.pq ?? []
  const defs = detail.deficiences ?? []
  const pacs = detail.pacs ?? []
  const structures = detail.structures ?? []
  const preuves = detail.preuves ?? []
  const alertes = detail.alertes ?? []

  return (
    <div className="space-y-4">
      <Card
        title={`${ec} — ${EC_LIBELLES[ec as keyof typeof EC_LIBELLES] || ''}`}
        subtitle="Drill-down : PQ, déficiences, PAC, responsables, échéances et preuves"
        variant="role"
        badge={<Badge variant="primary">{pqs.length} PQ</Badge>}
      >
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-lg border border-border p-3">
            <div className="text-xs text-foreground/60 mb-1 flex items-center gap-2"><BadgeOfficiel /></div>
            <div className="text-xl font-bold text-foreground">{pourcentage(detail.ei?.officiel?.valeur)}</div>
            <div className="text-[11px] text-foreground/55">Couverture : {pourcentage(detail.ei?.officiel?.taux_couverture)}</div>
          </div>
          <div className="rounded-lg border border-border p-3">
            <div className="text-xs text-foreground/60 mb-1 flex items-center gap-2"><BadgeInterne /></div>
            <div className="text-xl font-bold text-foreground">{pourcentage(detail.ei?.interne?.valeur)}</div>
            <div className="text-[11px] text-foreground/55">Couverture : {pourcentage(detail.ei?.interne?.taux_couverture)}</div>
          </div>
          <div className="rounded-lg border border-border p-3">
            <div className="text-xs text-foreground/60">Déficiences</div>
            <div className="text-xl font-bold text-foreground">{defs.length}</div>
            <div className="text-[11px] text-foreground/55">{defs.filter((d: any) => d.statut_officiel === 'resolue_oaci').length} résolue(s) OACI</div>
          </div>
          <div className="rounded-lg border border-border p-3">
            <div className="text-xs text-foreground/60">PAC associés</div>
            <div className="text-xl font-bold text-foreground">{pacs.length}</div>
            <div className="text-[11px] text-foreground/55">{pacs.filter((p: any) => p.en_retard).length} en retard</div>
          </div>
        </div>
      </Card>

      <Card title="PQ du périmètre et résultats" variant="role">
        {pqs.length === 0 ? <Vide message="Aucune PQ rattachée à cet EC dans l'édition du cycle." /> : (
          <TableSimple colonnes={['N° PQ', 'PPQ', 'Question', 'Évaluation interne validée', 'Résultat officiel OACI']} ariaLabel="PQ de l'EC">
            {pqs.map((p: any) => (
              <tr key={p.id || p.pq_id}>
                <td className={classesTable.td}>{p.numero_affiche || p.pq_id}</td>
                <td className={classesTable.td}>{p.ppq ? <Badge variant="primary">PPQ</Badge> : '—'}</td>
                <td className={`${classesTable.td} max-w-[520px]`}>{texteCourt(p.question_texte, 240)}</td>
                <td className={classesTable.td}>
                  {p.evaluation?.statut_interne_valide
                    ? <Badge variant={p.evaluation.statut_interne_valide === 'satisfaisant' ? 'success' : p.evaluation.statut_interne_valide === 'non_satisfaisant' ? 'danger' : 'neutral'}>{p.evaluation.statut_interne_valide}</Badge>
                    : <span className="text-foreground/50">Non validée</span>}
                </td>
                <td className={classesTable.td}>
                  {p.resultat_officiel?.statut_officiel
                    ? <Badge variant={p.resultat_officiel.statut_officiel === 'satisfaisant' ? 'success' : p.resultat_officiel.statut_officiel === 'non_satisfaisant' ? 'danger' : 'neutral'}>{p.resultat_officiel.statut_officiel}</Badge>
                    : <span className="text-foreground/50">Aucun</span>}
                </td>
              </tr>
            ))}
          </TableSimple>
        )}
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card title="Déficiences" variant="role">
          {defs.length === 0 ? <Vide message="Aucune déficience." /> : (
            <TableSimple colonnes={['Libellé', 'Interne', 'Officiel OACI', 'Identification']}>
              {defs.map((d: any) => (
                <tr key={d.id}>
                  <td className={`${classesTable.td} max-w-[320px]`}>{d.libelle}</td>
                  <td className={classesTable.td}>{d.statut_interne}</td>
                  <td className={classesTable.td}>{d.statut_officiel}</td>
                  <td className={classesTable.td}>{formatDate(d.date_identification)}</td>
                </tr>
              ))}
            </TableSimple>
          )}
        </Card>

        <Card title="PAC associés" variant="role">
          {pacs.length === 0 ? <Vide message="Aucun PAC rattaché." /> : (
            <TableSimple colonnes={['Référence', 'Titre', 'Soumission OACI', 'Étape', 'Échéance']}>
              {pacs.map((p: any) => (
                <tr key={p.id}>
                  <td className={classesTable.td}>{p.reference}</td>
                  <td className={`${classesTable.td} max-w-[260px]`}>
                    {p.titre}
                    {p.en_retard && <Badge variant="danger" className="ml-2">En retard</Badge>}
                  </td>
                  <td className={classesTable.td}>{STATUTS_SOUMISSION_PAC_LIBELLES[p.statut_soumission_oaci as keyof typeof STATUTS_SOUMISSION_PAC_LIBELLES] || p.statut_soumission_oaci}</td>
                  <td className={classesTable.td}>{ETAPES_PAC_LIBELLES[(p.etape_courante || 'planifiee') as keyof typeof ETAPES_PAC_LIBELLES] || p.etape_courante || '—'}</td>
                  <td className={classesTable.td}>{formatDate(p.echeance_cible)}</td>
                </tr>
              ))}
            </TableSimple>
          )}
        </Card>

        <Card title="Responsables et structures" variant="role">
          {structures.length === 0 ? <Vide message="Aucune structure rattachée." /> : (
            <TableSimple colonnes={['Structure', 'PAC rattachés', 'PAC en retard']}>
              {structures.map((s: any) => (
                <tr key={s.id}>
                  <td className={classesTable.td}>{s.nom}</td>
                  <td className={classesTable.td}>{s.pacs?.length ?? 0}</td>
                  <td className={classesTable.td}>{s.pacs_en_retard ?? 0}</td>
                </tr>
              ))}
            </TableSimple>
          )}
        </Card>

        <Card title="Preuves liées" variant="role">
          {preuves.length === 0 ? <Vide message="Aucune preuve liée." /> : (
            <TableSimple colonnes={['Nature', 'Établissement', 'Extrait', 'Validation']}>
              {preuves.map((p: any) => (
                <tr key={p.id}>
                  <td className={classesTable.td}>{p.nature}</td>
                  <td className={classesTable.td}>{formatDate(p.date_preuve)}</td>
                  <td className={`${classesTable.td} max-w-[300px]`}>{texteCourt(p.extrait_texte, 120)}</td>
                  <td className={classesTable.td}>
                    <Badge variant={p.etat_validation === 'validee' ? 'success' : p.etat_validation === 'rejetee' ? 'danger' : 'warning'}>{p.etat_validation}</Badge>
                  </td>
                </tr>
              ))}
            </TableSimple>
          )}
        </Card>
      </div>

      {alertes.length > 0 && (
        <Card title="Alertes de cet EC" variant="level" levelColor="warning">
          <ul className="space-y-2 text-sm">
            {alertes.map((a: any) => (
              <li key={a.id} className="flex items-start justify-between gap-3 border-b border-border/60 pb-2">
                <span><strong>{a.titre}</strong> — {texteCourt(a.detail, 160)}</span>
                <Badge variant={a.gravite === 'critique' || a.gravite === 'majeure' ? 'danger' : 'warning'}>{a.gravite}</Badge>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  )
}
