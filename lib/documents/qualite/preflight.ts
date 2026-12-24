// lib/documents/qualite/preflight.ts
// Contrôle qualité pré-génération des rapports (pur, sans écriture de données).
// Objectif : signaler sans choisir ni réécrire les contenus du rapport.
// Les alertes sont non destructives : l'utilisateur reste décideur.
//
// Phase 2 — préflight complet :
//  - sections obligatoires / brouillons / pictogrammes non supportés ;
//  - cohérence indicateurs ↔ récit (score, tendance, niveau, taux) ;
//  - champs obligatoires (référence, page de garde, dates, équipe, profil) ;
//  - références d'écarts absentes / trop longues ;
//  - mise en page : tableaux non fermés, sans en-tête, trop larges, chaînes
//    sans espace pouvant déborder/tronquer.

import { analyserTableauxHtml, texteBrutHtml, decoderEntitesHtml } from '../socle/texte'
import {
  SECTIONS_RAPPORT_SURVEILLANCE,
  lireValeurSection,
  sectionsRedigeesNormalisees,
  type SectionDocument,
} from '../socle/documentNormalise'

export { texteBrutHtml }

export type GravitePreflight = 'bloquant' | 'avertissement'
export type CategoriePreflight =
  | 'contenu'
  | 'coherence'
  | 'metadonnees'
  | 'references'
  | 'mise_en_page'

export interface AlertePreflight {
  code: string
  gravite: GravitePreflight
  message: string
  chemin?: string
  categorie?: CategoriePreflight
  section?: string
  valeurBrute?: string
}

export interface SynthesePreflight {
  total: number
  bloquants: number
  avertissements: number
}

export interface StatistiquesPreflight {
  sectionsRenseignees: number
  sectionsVides: number
  mots: number
  tableaux: number
  ecarts: number
  items: number
  pagesEstimees: number
}

export interface ResultatPreflight {
  ok: boolean
  alertes: AlertePreflight[]
  synthese: SynthesePreflight
  statistiques: StatistiquesPreflight
}

export interface PreflightRapportSurveillanceInput {
  sections: Record<string, any>
  profil?: {
    score_global?: number | null
    tendance?: string | null
    niveau?: string | null
    c1?: number | null
    c2?: number | null
    c3?: number | null
    c4?: number | null
    c5?: number | null
  } | null
  reference?: string | null
  pageGardeFields?: Record<string, string> | null
  ecarts?: any[]
  items?: any[]
  surveillance?: {
    date_debut?: string | null
    date_fin?: string | null
    equipe_ids?: string[] | null
    chef_id?: string | null
    [cle: string]: any
  } | null
  aerodrome?: {
    nom?: string | null
    code_oaci?: string | null
    [cle: string]: any
  } | null
  /** Sections racines réellement présentes dans le rapport (profil de surveillance). */
  sectionsActives?: string[]
}

const STATUTS_TECHNIQUES_RE = /\b(pac_accepte|pac_refuse|pac_attendu|pac_soumis|preuves_soumises|preuves_evaluees|en_attente_validation_chef|en_retard|tres_faible)\b/g
const PICTOGRAMMES_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u
const REF_ECART_CITEE_RE = /\b\d{4}-[A-Z]{2,6}(?:-[A-Z0-9]+)+\b/g

const CHAMPS_PAGE_GARDE_OBLIGATOIRES: Array<[string, string]> = [
  ['titreLigne1', 'Titre (ligne 1)'],
  ['titreLigne2', 'Sous-titre / aérodrome'],
  ['dateInspection', "Date de l'inspection"],
  ['referentiel', 'Référentiel'],
]

function normaliserTexteComparaison(valeur: unknown): string {
  return String(valeur ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
}

export function extraireScoreEtTendance(html: unknown): {
  score: number | null
  tendance: 'hausse' | 'baisse' | 'stable' | null
} {
  const texte = texteBrutHtml(html)
  if (!texte) return { score: null, tendance: null }

  const avecContexte = texte.match(
    /(?:score(?:\s+(?:global|de\s+risque|risque))?|note\s+globale)[^0-9]{0,40}(\d{1,3})\s*(?:\/\s*100|%)/i,
  )
  const match = avecContexte || texte.match(/\b(\d{1,3})\s*\/\s*100\b/)
  let score: number | null = null
  if (match && match[1] != null) {
    const n = Number(match[1])
    if (Number.isFinite(n)) score = n
  }

  // Cherche la tendance de préférence autour de la mention du score.
  const idx = match?.index ?? 0
  const fenetre = texte.slice(Math.max(0, idx - 80), idx + 180)
  const cibles = [fenetre, texte]
  let tendance: 'hausse' | 'baisse' | 'stable' | null = null
  for (const t of cibles) {
    const baisses = t.match(/\b(?:à\s+la\s+|en\s+)?baisse\b|dégradation|préoccupante/gi) || []
    const hausses = t.match(/\b(?:à\s+la\s+|en\s+)?hausse\b|amélioration/gi) || []
    const stables = t.match(/\b(?:tendance\s+)?stable\b/gi) || []
    const candidats = new Set<'hausse' | 'baisse' | 'stable'>()
    if (baisses.length) candidats.add('baisse')
    if (hausses.length) candidats.add('hausse')
    if (stables.length) candidats.add('stable')
    if (candidats.size === 1) {
      tendance = [...candidats][0]
      break
    }
  }
  return { score, tendance }
}

function verifierMiseEnPageSection(
  section: SectionDocument,
  ajouter: (code: string, categorie: CategoriePreflight, message: string, opts?: { chemin?: string; section?: string; valeurBrute?: string }) => void,
): number {
  const html = section.html || ''
  const chemin = `sections.${section.id}`
  let tableauxSection = 0

  const ouvrantsTable = (html.match(/<table\b/gi) || []).length
  const fermantsTable = (html.match(/<\/table>/gi) || []).length
  const ouvrantsTr = (html.match(/<tr\b/gi) || []).length
  const fermantsTr = (html.match(/<\/tr>/gi) || []).length
  if (ouvrantsTable !== fermantsTable || ouvrantsTr !== fermantsTr) {
    ajouter(
      'TABLEAU_TRONQUE',
      'mise_en_page',
      `La section « ${section.titre} » contient un tableau HTML incomplet (balises <table>/<tr> non fermées) : risque de tableau tronqué à l'export.`,
      { chemin, section: section.id },
    )
  }

  const tableaux = analyserTableauxHtml(html)
  tableauxSection = tableaux.length
  tableaux.forEach((tableau, index) => {
    const position = tableaux.length > 1 ? ` (tableau ${index + 1})` : ''
    if (tableau.nbColonnes > 8) {
      ajouter(
        'TABLEAU_TROP_LARGE',
        'mise_en_page',
        `La section « ${section.titre} » contient un tableau à ${tableau.nbColonnes} colonnes${position} : risque de colonnes trop étroites ou de texte tronqué dans le PDF.`,
        { chemin, section: section.id },
      )
    }
    if (tableau.lignes.length > 4 && !tableau.aEntete) {
      ajouter(
        'TABLEAU_SANS_ENTETE',
        'mise_en_page',
        `La section « ${section.titre} » contient un tableau de plus de 4 lignes sans ligne d'en-tête${position}.`,
        { chemin, section: section.id },
      )
    }
    const celluleLongue = tableau.lignes
      .flat()
      .find(cellule => /[^\s]{45,}/.test(cellule))
    if (celluleLongue) {
      const chaine = celluleLongue.match(/[^\s]{45,}/)?.[0] || ''
      ajouter(
        'RISQUE_DEBORDEMENT',
        'mise_en_page',
        `Un tableau de la section « ${section.titre} »${position} contient une chaîne sans espace de ${chaine.length} caractères : elle risque d'être coupée ou de déborder.`,
        { chemin, section: section.id, valeurBrute: chaine.slice(0, 80) },
      )
    }
  })

  if (!tableaux.length) {
    const chaineLongue = section.texte.match(/[^\s]{45,}/)?.[0]
    if (chaineLongue) {
      ajouter(
        'RISQUE_DEBORDEMENT',
        'mise_en_page',
        `La section « ${section.titre} » contient une chaîne sans espace de ${chaineLongue.length} caractères : risque de débordement ou de troncature.`,
        { chemin, section: section.id, valeurBrute: chaineLongue.slice(0, 80) },
      )
    }
  }

  return tableauxSection
}

/** Contrôle pré-génération du rapport de surveillance. Ne modifie aucune donnée. */
export function preflightRapportSurveillance(input: PreflightRapportSurveillanceInput): ResultatPreflight {
  const alertes: AlertePreflight[] = []
  const ajouter = (
    code: string,
    categorie: CategoriePreflight,
    message: string,
    opts: { chemin?: string; section?: string; valeurBrute?: string } = {},
  ) => {
    alertes.push({
      code,
      gravite: 'avertissement',
      categorie,
      message,
      ...(opts.chemin ? { chemin: opts.chemin } : {}),
      ...(opts.section ? { section: opts.section } : {}),
      ...(opts.valeurBrute ? { valeurBrute: opts.valeurBrute } : {}),
    })
  }

  const sectionsBrutes = input.sections || {}
  const actives = input.sectionsActives ? new Set(input.sectionsActives) : null
  const sectionEstActive = (id: string): boolean => {
    if (!actives) return true
    if (id.startsWith('deroulement.')) return actives.has('deroulement')
    if (id === 'resultsIntro' || id === 'resultsAnalysis') return actives.has('resultats')
    if (id === 'non_conformites') return actives.has('nonConformites')
    if (id === 'annexes' || id === 'signatures') return actives.has('annexes')
    return actives.has(id)
  }
  const docSections = sectionsRedigeesNormalisees(sectionsBrutes).filter(s => sectionEstActive(s.id))
  const parId = new Map(docSections.map(s => [s.id, s]))
  const sectionDef = new Map(SECTIONS_RAPPORT_SURVEILLANCE.map(d => [d.id, d]))

  // 1) Contenu : sections vides / brouillons, statuts bruts, pictogrammes, HTML.
  let tableauxTotal = 0
  for (const section of docSections) {
    const def = sectionDef.get(section.id)
    const libelle = def?.titre || section.id
    const chemin = `sections.${section.id}`

    if (section.texte && /à\s+compléter|a\s+completer/i.test(section.texte)) {
      ajouter(
        'SECTION_A_COMPLETER',
        'contenu',
        `La section « ${libelle} » contient encore la mention « À compléter... ».`,
        { chemin, section: section.id },
      )
    } else if (section.obligatoire && !section.texte) {
      ajouter(
        'SECTION_VIDE',
        'contenu',
        `La section « ${libelle} » est vide.`,
        { chemin, section: section.id },
      )
    }

    const statutsTrouves = new Set(section.texte.match(STATUTS_TECHNIQUES_RE) || [])
    for (const statut of statutsTrouves) {
      ajouter(
        'STATUT_BRUT',
        'contenu',
        `La section « ${libelle} » contient la clé technique « ${statut} » au lieu d'un libellé français lisible.`,
        { chemin, section: section.id, valeurBrute: statut },
      )
    }

    if (PICTOGRAMMES_RE.test(section.texte)) {
      ajouter(
        'PICTOGRAMME_NON_SUPPORTE',
        'contenu',
        `La section « ${libelle} » contient un pictogramme/emoji qui ne sera pas rendu à l'identique dans le PDF.`,
        { chemin, section: section.id },
      )
    }

    tableauxTotal += verifierMiseEnPageSection(section, ajouter)
  }

  // 2) Référence documentaire (absente / invalide).
  if (input.reference !== undefined) {
    const ref = String(input.reference ?? '').trim()
    if (!ref) {
      ajouter('REFERENCE_MANQUANTE', 'references', 'La référence du rapport est absente.', {
        chemin: 'reference',
      })
    } else if (
      ref.length < 5
      || /\s/.test(ref)
      || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(ref)
    ) {
      ajouter(
        'REFERENCE_INVALIDE',
        'references',
        `La référence du rapport « ${ref} » est invalide (trop courte, contient des espaces ou est un UUID brut).`,
        { chemin: 'reference', valeurBrute: ref },
      )
    }
  }

  // 3) Champs obligatoires de la page de garde (uniquement si explicitement fournis).
  if (input.pageGardeFields) {
    for (const [cle, libelle] of CHAMPS_PAGE_GARDE_OBLIGATOIRES) {
      if (Object.prototype.hasOwnProperty.call(input.pageGardeFields, cle)) {
        if (!String(input.pageGardeFields[cle] ?? '').trim()) {
          ajouter(
            'CHAMP_OBLIGATOIRE_MANQUANT',
            'metadonnees',
            `Le champ obligatoire « ${libelle} » de la page de garde est vide.`,
            { chemin: `pageGardeFields.${cle}`, valeurBrute: cle },
          )
        }
      }
    }
    if (String(input.pageGardeFields.titreLigne1 ?? '').length > 120) {
      ajouter(
        'TITRE_COUVERTURE_LONG',
        'mise_en_page',
        'Le titre de la page de garde dépasse 120 caractères : il risque de déborder de la couverture.',
        { chemin: 'pageGardeFields.titreLigne1' },
      )
    }
    if (String(input.pageGardeFields.titreLigne2 ?? '').length > 100) {
      ajouter(
        'TITRE_COUVERTURE_LONG',
        'mise_en_page',
        'Le sous-titre de la page de garde dépasse 100 caractères : il risque de déborder de la couverture.',
        { chemin: 'pageGardeFields.titreLigne2' },
      )
    }
  }

  // 4) Données de contexte obligatoires.
  if (input.aerodrome) {
    const nom = String(input.aerodrome.nom ?? '').trim()
    const code = String(input.aerodrome.code_oaci ?? '').trim()
    if (!nom || !code) {
      const manquants = [!nom ? 'nom' : null, !code ? 'code OACI' : null].filter(Boolean).join(' et ')
      ajouter(
        'AERODROME_INCOMPLET',
        'metadonnees',
        `Fiche aérodrome incomplète : ${manquants} manquant(s).`,
        { chemin: 'aerodrome' },
      )
    }
  }

  if (input.surveillance) {
    const debut = input.surveillance.date_debut
    const fin = input.surveillance.date_fin
    const debutValide = !!debut && !Number.isNaN(new Date(debut).getTime())
    const finValide = !!fin && !Number.isNaN(new Date(fin).getTime())
    if (!debutValide) {
      ajouter('DATE_MANQUANTE', 'metadonnees', "La date de début de la surveillance est absente ou invalide.", {
        chemin: 'surveillance.date_debut',
      })
    }
    if (!finValide) {
      ajouter('DATE_MANQUANTE', 'metadonnees', "La date de fin de la surveillance est absente ou invalide.", {
        chemin: 'surveillance.date_fin',
      })
    }
    if (debutValide && finValide && new Date(fin as string).getTime() < new Date(debut as string).getTime()) {
      ajouter(
        'DATES_INCOHERENTES',
        'metadonnees',
        'La date de fin de la surveillance précède sa date de début.',
        { chemin: 'surveillance.date_fin' },
      )
    }
    const equipe = input.surveillance.equipe_ids
    const chef = input.surveillance.chef_id
    if ((!Array.isArray(equipe) || equipe.length === 0) && !chef) {
      ajouter(
        'EQUIPE_MANQUANTE',
        'metadonnees',
        "Aucune équipe d'inspection n'est renseignée sur la surveillance (ni membres, ni chef d'équipe).",
        { chemin: 'surveillance.equipe_ids' },
      )
    }
  }

  // 5) Profil de risque et indicateurs.
  const profil = input.profil
  const scoreProfil = profil?.score_global != null && Number.isFinite(Number(profil.score_global))
    ? Number(profil.score_global)
    : null
  if (profil) {
    if (scoreProfil == null || scoreProfil < 0 || scoreProfil > 100) {
      ajouter(
        'PROFIL_INCOMPLET',
        'coherence',
        'Le score global du profil de risque est absent ou hors bornes (0–100).',
        { chemin: 'profil.score_global' },
      )
    }
    const criteres = [profil.c1, profil.c2, profil.c3, profil.c4, profil.c5]
    const criteresRenseignes = criteres.filter(v => v != null && Number.isFinite(Number(v))).length
    if (criteresRenseignes > 0 && criteresRenseignes < 5) {
      ajouter(
        'PROFIL_INCOMPLET',
        'coherence',
        `Le profil de risque est partiel : ${criteresRenseignes}/5 critères C1–C5 renseignés.`,
        { chemin: 'profil' },
      )
    }
  }

  if (Array.isArray(input.items)) {
    if (input.items.length === 0) {
      ajouter(
        'CHECKLIST_VIDE',
        'contenu',
        'Aucun point de checklist n’est disponible pour étayer les résultats du rapport.',
        { chemin: 'items' },
      )
    } else {
      const sa = input.items.filter(i => i?.resultat === 'SA').length
      const ns = input.items.filter(i => i?.resultat === 'NS').length
      if (sa + ns === 0) {
        ajouter(
          'TAUX_CONFORMITE_INDETERMINE',
          'coherence',
          'Aucun point SA/NS saisi : le taux de conformité ne peut pas être calculé.',
          { chemin: 'items' },
        )
      } else {
        const tauxAttendu = Math.round((sa / (sa + ns)) * 100)
        for (const cle of ['resume', 'resultsAnalysis']) {
          const section = parId.get(cle)
          if (!section) continue
          const m = section.texte.match(
            /taux\s+de\s+conformit[ée]\s*(?:global)?\s*(?:est\s+de|s'[ée]l[èe]ve\s+à|:|de)?\s*(\d{1,3})\s*%/i,
          )
          if (m && m[1] != null && Number(m[1]) !== tauxAttendu) {
            ajouter(
              'COHERENCE_TAUX_CONFORMITE',
              'coherence',
              `La section « ${sectionDef.get(cle)?.titre || cle} » annonce un taux de conformité de ${m[1]}% alors que la checklist donne ${tauxAttendu}% (${sa} SA / ${ns} NS). Aucune valeur n'a été réécrite.`,
              { chemin: `sections.${cle}`, section: cle },
            )
          }
        }
      }
    }
  }

  // 6) Cohérence narration ↔ indicateurs du profil (score, tendance, niveau).
  if (profil) {
    const { score, tendance } = extraireScoreEtTendance(sectionsBrutes.resume)
    const tendanceActuelle = profil.tendance ? String(profil.tendance).toLowerCase() : null

    if (score != null && scoreProfil != null && score !== scoreProfil) {
      ajouter(
        'COHERENCE_SCORE_RESUME',
        'coherence',
        `Le résumé exécutif mentionne ${score}/100 alors que le profil de risque actuel indique ${scoreProfil}/100. La donnée source n'a pas été modifiée.`,
        { chemin: 'sections.resume', section: 'resume' },
      )
    }
    if (tendance && tendanceActuelle && tendanceActuelle !== tendance) {
      ajouter(
        'COHERENCE_TENDANCE_RESUME',
        'coherence',
        `Le résumé exécutif évoque une tendance « ${tendance} » alors que le profil de risque actuel indique une tendance « ${tendanceActuelle} ». Aucune valeur n'a été réécrite.`,
        { chemin: 'sections.resume', section: 'resume' },
      )
    }

    const sectionResume = parId.get('resume')
    if (sectionResume && profil.niveau) {
      const mNiveau = sectionResume.texte.match(
        /niveau(?:\s+de\s+risque)?\s*(?:est\s+|:\s*)?(critique|[ée]lev[ée]|moyen|faible|tr[èe]s\s+faible)\b/i,
      )
      if (mNiveau && mNiveau[1]) {
        const mentionne = normaliserTexteComparaison(mNiveau[1]).replace(/\s+/g, ' ')
        const attendu = normaliserTexteComparaison(profil.niveau)
        if (mentionne !== attendu) {
          ajouter(
            'COHERENCE_NIVEAU_RESUME',
            'coherence',
            `Le résumé exécutif évoque un niveau « ${mNiveau[1]} » alors que le profil de risque indique « ${profil.niveau} ». Aucune valeur n'a été réécrite.`,
            { chemin: 'sections.resume', section: 'resume' },
          )
        }
      }
    }

    for (const cle of ['resultsAnalysis', 'conclusion'] as const) {
      const section = parId.get(cle)
      if (!section) continue
      const libelle = sectionDef.get(cle)?.titre || cle
      const mScore = section.texte.match(
        /score\s+(?:global|de\s+risque|risque)\s*(?:est\s+de|s'[ée]l[èe]ve\s+à|:|de)?\s*(\d{1,3})\s*(?:\/\s*100|%)/i,
      )
      if (mScore && mScore[1] != null && scoreProfil != null && Number(mScore[1]) !== scoreProfil) {
        ajouter(
          'COHERENCE_SCORE_SECTION',
          'coherence',
          `La section « ${libelle} » mentionne un score global de ${mScore[1]}/100 alors que le profil de risque actuel indique ${scoreProfil}/100. La donnée source n'a pas été modifiée.`,
          { chemin: `sections.${cle}`, section: cle },
        )
      }
      if (tendanceActuelle) {
        let tendanceMentionnee: string | null = null
        const mTendance = section.texte.match(/tendance[^.\n]{0,50}\b(hausse|baisse|stable)\b/i)
        if (mTendance && mTendance[1]) {
          tendanceMentionnee = mTendance[1].toLowerCase()
        } else if (mScore) {
          // Analyse/conclusion qui commente explicitement le score global :
          // la tendance est cherchée autour de cette mention du score.
          tendanceMentionnee = extraireScoreEtTendance(section.html).tendance
        }
        if (tendanceMentionnee && tendanceMentionnee !== tendanceActuelle) {
          ajouter(
            'COHERENCE_TENDANCE_SECTION',
            'coherence',
            `La section « ${libelle} » évoque une tendance « ${tendanceMentionnee} » alors que le profil de risque actuel indique « ${tendanceActuelle} ». Aucune valeur n'a été réécrite.`,
            { chemin: `sections.${cle}`, section: cle },
          )
        }
      }
    }
  }

  // 7) Écarts : champs obligatoires et références.
  if (Array.isArray(input.ecarts)) {
    const ecarts = input.ecarts
    const sansReference = ecarts.filter(e => !String(e?.reference ?? '').trim())
    if (sansReference.length > 0) {
      ajouter(
        'ECART_SANS_REFERENCE',
        'references',
        `${sansReference.length} écart(s) sans référence : ils apparaîtront comme « — » dans le rapport.`,
        { chemin: 'ecarts' },
      )
    }
    const sansLibelle = ecarts.filter(e => !texteBrutHtml(e?.libelle))
    if (sansLibelle.length > 0) {
      ajouter(
        'ECART_INCOMPLET',
        'contenu',
        `${sansLibelle.length} écart(s) sans libellé exploitable.`,
        { chemin: 'ecarts' },
      )
    }
    const sansNiveau = ecarts.filter(e => {
      const estSgs = String(e?.domaine ?? '').toUpperCase().includes('SGS')
      if (estSgs) return false
      return !String(e?.niveau_risque ?? '').trim()
    })
    if (sansNiveau.length > 0) {
      ajouter(
        'ECART_SANS_NIVEAU',
        'metadonnees',
        `${sansNiveau.length} écart(s) sans niveau de risque renseigné.`,
        { chemin: 'ecarts' },
      )
    }
    const referencesLongues = ecarts
      .map(e => String(e?.reference ?? '').trim())
      .filter(ref => ref.length > 28)
    if (referencesLongues.length > 0) {
      ajouter(
        'ECART_REFERENCE_LONGUE',
        'mise_en_page',
        `${referencesLongues.length} référence(s) d'écart dépassent 28 caractères : risque de troncature dans le tableau du PDF (ex. « ${referencesLongues[0]} »).`,
        { chemin: 'ecarts', valeurBrute: referencesLongues[0] },
      )
    }

    if (ecarts.length > 0) {
      const referencesConnues = new Set(
        ecarts.map(e => String(e?.reference ?? '').trim().toUpperCase()).filter(Boolean),
      )
      for (const section of docSections) {
        const mentions = new Set(section.texte.match(REF_ECART_CITEE_RE) || [])
        const absentes = [...mentions].filter(m => !referencesConnues.has(m.toUpperCase()))
        for (const ref of absentes) {
          ajouter(
            'REFERENCE_ECART_ABSENTE',
            'references',
            `La section « ${sectionDef.get(section.id)?.titre || section.id} » cite la référence « ${ref} » absente des écarts de cette surveillance.`,
            { chemin: `sections.${section.id}`, section: section.id, valeurBrute: ref },
          )
        }
      }
    }
  }

  // Statistiques & synthèse.
  const tousTextes = docSections.map(s => s.texte).filter(Boolean).join('\n')
  const mots = tousTextes ? tousTextes.split(/\s+/).filter(Boolean).length : 0
  const sectionsRenseignees = docSections.filter(s => s.texte.length > 0).length
  const sectionsVides = docSections.filter(s => s.obligatoire && !s.texte).length
  const nbEcarts = Array.isArray(input.ecarts) ? input.ecarts.length : 0
  const nbItems = Array.isArray(input.items) ? input.items.length : 0
  const pagesEstimees = Math.max(
    3,
    Math.ceil(mots / 450)
      + Math.ceil(tableauxTotal / 6)
      + Math.ceil(nbEcarts / 35)
      + Math.ceil(nbItems / 80)
      + 2,
  )
  const bloquants = alertes.filter(a => a.gravite === 'bloquant').length
  const avertissements = alertes.filter(a => a.gravite === 'avertissement').length

  return {
    ok: alertes.length === 0,
    alertes,
    synthese: { total: alertes.length, bloquants, avertissements },
    statistiques: {
      sectionsRenseignees,
      sectionsVides,
      mots,
      tableaux: tableauxTotal,
      ecarts: nbEcarts,
      items: nbItems,
      pagesEstimees,
    },
  }
}

/** Libellé lisible d'une liste d'alertes pour confirmation utilisateur. */
export function formaterAlertesPreflight(alertes: AlertePreflight[]): string {
  if (!alertes.length) return ''
  return alertes.map(a => `- ${a.message}`).join('\n')
}

/** Version groupée par catégorie (panneau de contrôle qualité). */
export function grouperAlertesPreflight(
  alertes: AlertePreflight[],
): Array<{ categorie: CategoriePreflight; alertes: AlertePreflight[] }> {
  const ordre: CategoriePreflight[] = ['contenu', 'coherence', 'references', 'metadonnees', 'mise_en_page']
  const groupes = new Map<CategoriePreflight, AlertePreflight[]>()
  for (const alerte of alertes) {
    const cat = alerte.categorie || 'contenu'
    const liste = groupes.get(cat) || []
    liste.push(alerte)
    groupes.set(cat, liste)
  }
  return ordre
    .filter(cat => (groupes.get(cat)?.length || 0) > 0)
    .map(cat => ({ categorie: cat, alertes: groupes.get(cat)! }))
}

/** Utilitaire pour les tests / consommateurs : texte d'une section normalisée. */
export function texteSectionRapport(sections: Record<string, any> | null | undefined, id: string): string {
  return decoderEntitesHtml(texteBrutHtml(lireValeurSection(sections, id)))
}
