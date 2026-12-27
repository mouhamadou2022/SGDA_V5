// lib/services/exportChecklist.ts
// Export de checklist — construit un document normalisé et utilise le MOTEUR
// PARTAGÉ des rapports ANACIM (PDF et Word : même charte et mêmes éléments
// obligatoires que tous les autres rapports).

'use client'

import type { DomaineChecklist, ChecklistItem } from '@/types/checklist'
import type { ExportMeta, SGSTemplateEntry } from './documentTemplater'
import { downloadBlob } from '@/lib/pdfGenerator'
import {
  construireSectionAnalyseApprofondie,
  rendreRapportPdf,
  type BlocRapportIA,
  type RapportIANormalise,
} from '@/lib/documents/rapports'

const RESULTAT_LABELS: Record<string, string> = {
  SA: 'Satisfaisant',
  NS: 'Non Satisfaisant',
  NV: 'Non Vérifié',
  NA: 'Non Applicable',
}

function getAllItemsFlat(domaines: DomaineChecklist[]): ChecklistItem[] {
  const items: ChecklistItem[] = []
  for (const d of domaines) {
    items.push(...(d.items || []))
    for (const sd of (d.sousDomaines || [])) {
      items.push(...(sd.items || []))
      for (const ssd of (sd.sousSousDomaines || [])) {
        items.push(...(ssd.items || []))
      }
    }
  }
  return items
}

function elementIdOf(numero: string | undefined): string | null {
  const parts = (numero || '').split('.')
  if (parts.length < 2) return null
  return `${parts[0]}.${parts[1]}`
}

function libelleResultat(v?: string): string {
  if (!v) return '-'
  return RESULTAT_LABELS[v] || v
}

/**
 * Titre lisible d'un domaine : le nom seul ("OPS") est identique pour tous
 * les domaines d'une checklist, la description porte le sous-domaine
 * ("Publication de l'information aéronautique", "Sécurité des pistes"...).
 */
function titreDomaine(domaine: DomaineChecklist): string {
  const nom = String(domaine.nom || '').trim()
  let desc = String(domaine.description || '').replace(/\s+/g, ' ').trim()
  // Certaines sections importées n'ont qu'une description générique
  // ("Section ", "301") : on s'appuie sur l'identifiant de section.
  const suffixeSection = String(domaine.id || '').match(/^QSC_CONTINUE_SEC(.+)$/)?.[1]
  if (!desc || /^section$/i.test(desc)) {
    desc = suffixeSection ? `Section ${suffixeSection}` : 'Généralités'
  } else if (/^\d+$/.test(desc)) {
    desc = suffixeSection ? `Section ${suffixeSection} (${desc})` : desc
  }
  if (desc.length > 140) return nom || desc
  if (!nom) return desc
  // Évite « OPS — OPS » si le nom est déjà répété dans la description.
  if (desc.toLowerCase() === nom.toLowerCase() || desc.toLowerCase().startsWith(`${nom.toLowerCase()} —`)) return desc
  return `${nom} — ${desc}`
}

function tonConformite(taux: number): 'success' | 'primary' | 'warning' | 'danger' {
  if (taux >= 80) return 'success'
  if (taux >= 60) return 'primary'
  if (taux >= 30) return 'warning'
  return 'danger'
}

/** Document normalisé d'une checklist (partagé PDF/Word). */
export function construireRapportChecklist(
  domaines: DomaineChecklist[],
  meta: ExportMeta = {},
): RapportIANormalise {
  const tousItems = getAllItemsFlat(domaines || [])
  const nbPar = (code: string) => tousItems.filter(i => i.resultat === code).length
  const sa = nbPar('SA'), ns = nbPar('NS'), nv = nbPar('NV'), na = nbPar('NA')
  const total = tousItems.length
  const tauxConformite = (sa + ns) > 0 ? Math.round((sa / (sa + ns)) * 100) : 0
  const portee = (meta.portee || []).join(', ') || 'Non précisée'
  const isSGS = !!meta.sgsTemplate
  const parDomaine = (domaines || []).map(d => {
    const its = getAllItemsFlat([d])
    const c = (code: string) => its.filter(i => i.resultat === code).length
    const dsa = c('SA'), dns = c('NS')
    return {
      titre: titreDomaine(d),
      total: its.length,
      sa: dsa,
      ns: dns,
      nv: c('NV'),
      na: c('NA'),
      taux: (dsa + dns) > 0 ? Math.round((dsa / (dsa + dns)) * 100) : 0,
    }
  })

  const resume: BlocRapportIA[] = [
    {
      type: 'paragraphe',
      texte: `Cette checklist${meta.titre ? ` « ${meta.titre} »` : ''}${meta.aerodrome ? ` pour l'aérodrome ${meta.aerodrome}` : ''} couvre la portée ${portee}. Elle comporte ${total} point(s) de vérification répartis sur ${domaines.length} domaine(s).${total > 0 ? ` Résultats enregistrés : ${sa} satisfaisant(s), ${ns} non satisfaisant(s), ${nv} non vérifié(s) et ${na} non applicable(s).` : ''}`,
    },
    {
      type: 'kpis',
      items: [
        { valeur: String(total), libelle: 'Points de vérification', ton: 'primary' },
        { valeur: String(domaines.length), libelle: 'Domaines', ton: 'info' },
        { valeur: String(sa), libelle: 'Satisfaisants', ton: 'success' },
        { valeur: String(ns), libelle: 'Non satisfaisants', ton: 'danger' },
        { valeur: String(nv), libelle: 'Non vérifiés', ton: 'warning' },
      ],
    },
  ]
  if (total > 0) {
    const pct = (n: number) => Math.round((n / total) * 100)
    resume.push({
      type: 'graphique',
      variante: 'anneau',
      titre: 'Répartition des résultats de la checklist',
      max: total,
      centre: { valeur: `${tauxConformite} %`, libelle: 'Conformité' },
      items: [
        { libelle: 'Satisfaisant (SA)', valeur: sa, affichage: `${sa} (${pct(sa)} %)`, ton: 'success' },
        { libelle: 'Non satisfaisant (NS)', valeur: ns, affichage: `${ns} (${pct(ns)} %)`, ton: 'danger' },
        { libelle: 'Non vérifié (NV)', valeur: nv, affichage: `${nv} (${pct(nv)} %)`, ton: 'warning' },
        { libelle: 'Non applicable (NA)', valeur: na, affichage: `${na} (${pct(na)} %)`, ton: 'info' },
      ],
      note: `Taux de conformité = SA / (SA + NS) × 100 : ${tauxConformite} % (${sa} SA pour ${sa + ns} point(s) évalué(s)) sur ${total} point(s).`,
    })
  }
  const domainesEvalues = parDomaine.filter(d => d.sa + d.ns > 0)
  if (domainesEvalues.length >= 2) {
    resume.push({
      type: 'graphique',
      variante: 'barres',
      titre: 'Taux de conformité par domaine',
      max: 100,
      items: domainesEvalues
        .slice()
        .sort((a, b) => a.taux - b.taux)
        .map(d => ({
          libelle: d.titre.length > 52 ? `${d.titre.slice(0, 50)}…` : d.titre,
          valeur: d.taux,
          affichage: `${d.taux} % (${d.sa} SA / ${d.ns} NS)`,
          ton: tonConformite(d.taux),
        })),
      note: 'Source : checklist de surveillance — points satisfaisants et non satisfaisants par domaine.',
    })
  }
  const domainesRenseignes = parDomaine.filter(d => d.total > 0)
  if (domainesRenseignes.length >= 2) {
    resume.push({
      type: 'graphique',
      variante: 'empile',
      titre: 'Composition des résultats par domaine',
      items: domainesRenseignes.map(d => ({
        libelle: d.titre.length > 44 ? `${d.titre.slice(0, 42)}…` : d.titre,
        valeur: d.total,
        affichage: d.sa + d.ns > 0 ? `${d.taux} % SA/(SA+NS)` : 'non évalué',
        segments: [
          { libelle: 'Satisfaisant (SA)', valeur: d.sa, ton: 'success' as const },
          { libelle: 'Non satisfaisant (NS)', valeur: d.ns, ton: 'danger' as const },
          { libelle: 'Non vérifié (NV)', valeur: d.nv, ton: 'warning' as const },
          { libelle: 'Non applicable (NA)', valeur: d.na, ton: 'info' as const },
        ].filter(s => s.valeur > 0),
      })),
      note: 'Source : checklist de surveillance — répartition SA / NS / NV / NA par domaine.',
    })
  }

  const sections: RapportIANormalise['sections'] = []
  for (const domaine of domaines || []) {
    const items = getAllItemsFlat([domaine])
    const blocs: BlocRapportIA[] = []
    const titre = titreDomaine(domaine)
    const prefixe = `Le domaine « ${titre} »${items.length > 0 ? ` comporte ${items.length} point(s) de vérification.` : ' ne comporte aucun point de vérification renseigné.'}`
    blocs.push({
      type: 'paragraphe',
      texte: `${prefixe}${items.length > 0 ? ' Le tableau ci-dessous reprend chaque point, sa référence réglementaire, son guide d’évaluation et le résultat constaté.' : ''}`,
    })

    if (isSGS && meta.sgsTemplate) {
      const itemsById = new Map(items.map(it => [it.numero || '', it]))
      const elementIds = [...new Set(items.map(it => elementIdOf(it.numero)).filter((e): e is string => !!e))]
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
      for (const elementId of elementIds) {
        const entry: SGSTemplateEntry | undefined = meta.sgsTemplate[elementId]
        if (!entry) continue
        blocs.push({ type: 'sousTitre', texte: entry.titre ? `Élément ${elementId} — ${entry.titre}` : `Élément ${elementId}` })
        if (entry.questions?.length) {
          blocs.push({
            type: 'tableau',
            entetes: ['N°', 'Indicateur', 'État', 'Observation'],
            largeurs: [8, 44, 15, 33],
            lignes: entry.questions.map(q => {
              const item = itemsById.get(q.ref)
              return [q.ref, q.texte, libelleResultat(item?.resultat), item?.observation || '']
            }),
          })
        }
        const actions = entry.guideEtapes?.flatMap(e => e.actions) || []
        if (actions.length) {
          blocs.push({ type: 'sousTitre', texte: "Directives pour l'examen des preuves" })
          blocs.push({ type: 'puces', items: actions })
        }
        const niveaux: Array<[string, string[]]> = [
          ['Présent', entry.directives?.present || []],
          ['Approprié', entry.directives?.approprie || []],
          ['Opérationnel', entry.directives?.operationnel || []],
          ['Efficace', entry.directives?.efficace || []],
        ]
        const actifs = niveaux.filter(([, textes]) => textes.length > 0)
        if (actifs.length > 0) {
          const max = Math.max(...actifs.map(([, t]) => t.length))
          const lignes: string[][] = []
          for (let i = 0; i < max; i++) lignes.push(actifs.map(([, t]) => t[i] || ''))
          blocs.push({
            type: 'tableau',
            titre: 'Niveaux de maturité attendus',
            entetes: actifs.map(([label]) => label),
            lignes,
          })
        }
      }
    } else if (items.length > 0) {
      blocs.push({
        type: 'tableau',
        entetes: ['#', 'N°', 'Réf. régl.', 'Point à vérifier', "Guide d'évaluation", 'État', 'Observation'],
        largeurs: [5, 13, 16, 19, 20, 14, 13],
        lignes: items.map((item, i) => [
          String(i + 1),
          item.numero || '',
          item.reference_reglementaire || '',
          item.point_verification || '',
          item.directive_preuve || '',
          libelleResultat(item.resultat),
          item.observation || '',
        ]),
      })
    }
    sections.push({ titre, blocs })
  }
  if (sections.length === 0) {
    sections.push({
      titre: 'Points de vérification',
      blocs: [{
        type: 'paragraphe',
        texte: 'Aucun point de vérification n’est disponible dans cette checklist. Les données doivent être complétées avant exploitation du document.',
      }],
    })
  }

  const domainesFaibles = domainesEvalues.filter(d => d.taux < 70).sort((a, b) => a.taux - b.taux)
  const sectionAnalyse = construireSectionAnalyseApprofondie({
    tendances: [
      total > 0
        ? `Sur ${total} point(s) de vérification répartis sur ${domaines.length} domaine(s), la checklist enregistre ${sa} satisfaisant(s), ${ns} non satisfaisant(s), ${nv} non vérifié(s) et ${na} non applicable(s), soit un taux de conformité de ${tauxConformite} % (${sa} SA pour ${sa + ns} point(s) évalué(s)).`
        : 'Aucun point de vérification n’est renseigné dans cette checklist : aucune tendance de conformité ne peut être établie à ce stade.',
      domainesEvalues.length > 1
        ? `Les taux de conformité par domaine s’échelonnent de ${Math.min(...domainesEvalues.map(d => d.taux))} % à ${Math.max(...domainesEvalues.map(d => d.taux))} % : les domaines les plus faibles concentrent l’essentiel des écarts à corriger.`
        : 'Un seul domaine est évalué : la comparaison inter-domaines n’est pas significative et doit être complétée par les prochaines vérifications.',
      'La présente analyse porte sur la checklist courante ; la comparaison avec les surveillances antérieures reste à établir à partir de l’historique du site.',
    ],
    vigilances: [
      ...(ns > 0 ? [`${ns} point(s) non satisfaisant(s) nécessitent des actions correctives tracées et une vérification d’efficacité.`] : []),
      ...(domainesFaibles.length > 0
        ? [`Domaines sous 70 % de conformité : ${domainesFaibles.slice(0, 4).map(d => `${d.titre} (${d.taux} %)`).join(', ')}.`]
        : []),
      ...(nv > 0 ? [`${nv} point(s) non vérifié(s) (NV) : compléter les vérifications pour éviter une sous-estimation de la conformité.`] : []),
      ...(total === 0 ? ['Aucune donnée de checklist exploitable : compléter la saisie avant diffusion.'] : []),
      'Les résultats reflètent les constats enregistrés à la date du document ; les observations de terrain non saisies ne sont pas prises en compte.',
    ],
    orientations: [
      ...(domainesFaibles.length > 0 ? [`Cibler en priorité les domaines faibles (${domainesFaibles.slice(0, 3).map(d => d.titre).join(', ')}) et planifier leur suivi.`] : []),
      ...(ns > 0 ? ['Ouvrir des écarts pour les constats non satisfaisants et suivre les plans d’actions correctives associés.'] : []),
      ...(nv > 0 ? ['Programmer les vérifications manquantes et mettre à jour la checklist.'] : []),
      'Archiver la checklist signée et consolider les preuves avant la prochaine échéance.',
    ],
  })
  if (sectionAnalyse) sections.unshift(sectionAnalyse)

  return {
    meta: {
      titre: (meta.titre || 'CHECKLIST DE SURVEILLANCE').toUpperCase(),
      sousTitre: `${meta.aerodrome ? `${meta.aerodrome} • ` : ''}${isSGS ? 'Checklist SGS' : 'Checklist de surveillance'}`,
      reference: meta.code || `CHK-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`,
      date: meta.date || new Date().toLocaleDateString('fr-FR'),
      module: 'Checklist',
      ...(meta.aerodrome ? { aerodrome: meta.aerodrome } : {}),
      ...(meta.inspecteurs ? { redacteur: meta.inspecteurs } : {}),
      confidentialite: 'Document confidentiel — diffusion restreinte',
    },
    resume,
    sections,
    annexes: [],
  }
}

export async function buildChecklistPDFBlob(
  domaines: DomaineChecklist[],
  meta: ExportMeta = {},
): Promise<Blob> {
  return rendreRapportPdf(construireRapportChecklist(domaines, meta))
}

export async function exportChecklistPDF(
  domaines: DomaineChecklist[],
  meta: ExportMeta = {},
): Promise<void> {
  const blob = await buildChecklistPDFBlob(domaines, meta)
  downloadBlob(blob, `${(meta.code || 'checklist').replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`)
}
