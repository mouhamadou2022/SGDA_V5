// lib/services/bulletinMensuel.ts
// Bulletin mensuel de sécurité PDF — ton administratif cohérent avec lettres de mise en demeure.
// Génération NATIVE jsPDF + jspdf-autotable : texte réel, pagination automatique,
// aucune coupure de contenu, fichier léger (contrairement à html2canvas qui rastérisait
// l'élément et produisait un PDF tronqué à 1 page).
// Génération réutilisable (Blob) pour le téléchargement ou l'envoi par email (pièce jointe).

'use client'

import { authFetch } from '@/lib/api/authFetch'
import { downloadBlob } from '@/lib/pdfGenerator'
import { textePdf } from '@/lib/pdfText'
import { rendreRapportPdf, type BlocRapportIA, type RapportIANormalise } from '@/lib/documents/rapports'
import type { BulletinAerodromeInput as BulletinAerodrome, BulletinAerodromeAnalyse } from '@/lib/ia/bulletinIA'

interface BulletinData {
  mois: number
  annee: number
  aerodromes: BulletinAerodrome[]
  stats: {
    totalAerodromes: number
    scoreMoyen: number
    ecartsCritiquesTotal: number
    risqueCritique: number
    risqueEleve: number
  }
  recommandationDuMois: string
  redacteur?: string
  /** Analyses IA par aérodrome (code -> analyse). */
  analyses?: Record<string, BulletinAerodromeAnalyse>
}

const MOIS_LABELS_FR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin',
  'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']

function moisLabel(m: number): string {
  return MOIS_LABELS_FR[m - 1] || ''
}

function batirRecommandationDuMois(aerodromes: BulletinAerodrome[]): string {
  if (aerodromes.length === 0) {
    return 'Aucun aérodrome sous surveillance n\'est enregistré dans le système pour la période considérée.'
  }
  const pire = [...aerodromes].sort((a, b) => a.scoreGlobal - b.scoreGlobal)[0]
  const dims: { key: keyof BulletinAerodrome; label: string }[] = [
    { key: 'c1', label: 'la maturité SGS' },
    { key: 'c2', label: 'l\'efficacité des PAC' },
    { key: 'c3', label: 'la conformité' },
    { key: 'c4', label: 'la charge critique' },
    { key: 'c5', label: 'la résilience' },
  ]
  const dim = dims.reduce((acc, cur) => (pire[cur.key] as number) < (pire[acc.key] as number) ? cur : acc, dims[0])
  const nbCritiquesTotal = aerodromes.reduce((s, a) => s + a.ecartsCritiques, 0)
  const retards = aerodromes.reduce((s, a) => s + a.pacEnRetard, 0)

  const parts: string[] = []
  if (nbCritiquesTotal > 0) parts.push(`la résorption des ${nbCritiquesTotal} écart(s) critique(s) en cours`)
  if (retards > 0) parts.push(`la relance des ${retards} PAC en retard`)
  if (parts.length > 0) {
    const site = pire.code && pire.code !== pire.nom ? `${pire.nom} (${pire.code})` : (pire.nom || pire.code)
    return `La priorité du mois est ${parts.join(' et ')}. `
      + `${site} présente le score le plus dégradé (${pire.scoreGlobal}/100), `
      + `avec ${dim.label} comme dimension la plus faible (${pire[dim.key] as number}/100) : une inspection ciblée est recommandée. `
      + 'Une attention particulière sera portée aux aérodromes en tendance baissière et à ceux dont le C2 est inférieur à 40.'
  }
  return 'La priorité du mois est la réduction des écarts critiques et le renforcement de l\'efficacité des PAC. Une attention particulière sera portée aux aérodromes en tendance baissière et à ceux présentant un C2 inférieur à 40.'
}

// ─────────────────────────────────────────────────────────────
// Données (lecture du store)
// ─────────────────────────────────────────────────────────────

export function codeAerodrome(aero: { code_oaci?: string | null; nom?: string | null }): string {
  const code = (aero.code_oaci || '').trim()
  if (code) return code
  const nom = (aero.nom || '').trim()
  return nom || 'SANS-CODE'
}

async function batirDonnees(mois: number, annee: number, redacteur?: string): Promise<BulletinData> {
  const { useAppStore } = await import('@/lib/store')
  const state = useAppStore.getState()
  const aerodromes = state.aerodromes || []
  const profils = state.profilsRisque || {}
  const now = Date.now()

  const aerodromeData: BulletinAerodrome[] = aerodromes.map(aero => {
    const p = profils[aero.id]
    const ecartsAero = (state.ecarts || []).filter(e => e.aerodrome_id === aero.id)
    const evenementsAero = (state.evenements || []).filter(e => (e as any).aerodrome_id === aero.id)
    const evts90j = evenementsAero.filter(e => {
      const d = new Date(e.date)
      return !isNaN(d.getTime()) && (now - d.getTime()) < 90 * 86400000
    })
    const scenarioPire = p?.scenarios && p.scenarios.length > 0
      ? p.scenarios.reduce((max, s) => (s.probabilite > max.probabilite ? s : max))
      : undefined
    return {
      nom: aero.nom || '',
      // Ne jamais exposer l'identifiant technique UUID comme « code aérodrome »
      // dans un document officiel : repli lisible sur le nom du site.
      code: codeAerodrome(aero),
      scoreGlobal: p?.score_global ?? 50,
      tendance: p?.tendance ?? 'stable',
      niveauRisque: p?.niveau ?? 'moyen',
      ecartsCritiques: ecartsAero.filter(e => e.niveau_risque === 'critique' && e.statut !== 'cloture').length,
      c1: p?.c1 ?? 50,
      c2: p?.c2 ?? 50,
      c3: p?.c3 ?? 50,
      c4: p?.c4 ?? 50,
      c5: p?.c5 ?? 50,
      prediction3m: p?.prediction_3m,
      ecartsOuverts: ecartsAero.filter(e => e.statut !== 'cloture').length,
      pacEnRetard: ecartsAero.filter(e => e.statut === 'en_retard').length,
      evenements90j: evts90j.length,
      evenementsGraves90j: evts90j.filter(e => e.gravite === 'critique' || e.gravite === 'eleve').length,
      qualityScore: p?.qualityScore,
      qualite: p?.qualite,
      signaux: p
        ? {
            hmmTransition: p.hmm_state?.isTransitioning,
            hmmJoursAvantCritique: p.hmm_state?.daysToCritical,
            tailRisk: p.extreme_risk?.tailRisk,
            queueLourde: p.extreme_risk?.isHeavyTailed,
            hazard90j: p.survival_metrics?.hazard90d,
            blackSwan: p.bayesian_black_swan,
            bowtieDomainesDegrades: (p.bowtie_metrics ?? [])
              .filter(b => b.niveauRisqueResiduel === 'critique' || b.niveauRisqueResiduel === 'eleve')
              .map(b => b.domaine),
            scenarioPireNom: scenarioPire?.nom,
            scenarioPireScore: scenarioPire?.scoreProjecte,
            scenarioPireProba: scenarioPire?.probabilite,
            incidentPrediction3m: p.incident_prediction_3m,
          }
        : undefined,
    }
  })

  const stats = {
    totalAerodromes: aerodromeData.length,
    scoreMoyen: aerodromeData.length > 0
      ? Math.round(aerodromeData.reduce((s, a) => s + a.scoreGlobal, 0) / aerodromeData.length)
      : 0,
    ecartsCritiquesTotal: aerodromeData.reduce((s, a) => s + a.ecartsCritiques, 0),
    risqueCritique: aerodromeData.filter(a => a.niveauRisque === 'critique').length,
    risqueEleve: aerodromeData.filter(a => a.niveauRisque === 'eleve').length,
  }

  return {
    mois, annee,
    aerodromes: aerodromeData,
    stats,
    recommandationDuMois: batirRecommandationDuMois(aerodromeData),
    redacteur,
  }
}

function buildFilename(mois: number, annee: number): string {
  return `bulletin_securite_${moisLabel(mois)}_${annee}.pdf`
}

// ─────────────────────────────────────────────────────────────
// Rendu PDF natif (jsPDF + jspdf-autotable)
// ─────────────────────────────────────────────────────────────

async function construireBulletinPdf(data: BulletinData): Promise<Blob> {
  const rapport = construireRapportBulletin(data)
  return rendreRapportPdf(rapport)
}

export function construireRapportBulletin(data: BulletinData): RapportIANormalise {
  const moisTxt = moisLabel(data.mois)
  const moisCapital = moisTxt.charAt(0).toUpperCase() + moisTxt.slice(1)
  const niveauLabel = (n: string) => n === 'critique' ? 'Critique' : n === 'eleve' ? 'Élevé' : n === 'moyen' ? 'Moyen' : 'Faible'
  const tonScore = (s: number): 'success' | 'warning' | 'danger' => s >= 60 ? 'success' : s >= 40 ? 'warning' : 'danger'
  const analyses = data.analyses || {}

  const resume: BlocRapportIA[] = [
    {
      type: 'paragraphe',
      texte: `${data.recommandationDuMois} Le réseau suivi comprend ${data.stats.totalAerodromes} aérodrome(s) avec un score moyen de ${data.stats.scoreMoyen}/100 : ${data.stats.risqueCritique} site(s) de niveau critique, ${data.stats.risqueEleve} de niveau élevé et ${data.stats.ecartsCritiquesTotal} écart(s) critique(s) recensé(s).`,
    },
    {
      type: 'kpis',
      items: [
        { valeur: String(data.stats.totalAerodromes), libelle: 'Aérodromes suivis', ton: 'primary' },
        { valeur: `${data.stats.scoreMoyen}/100`, libelle: 'Score moyen', ton: tonScore(data.stats.scoreMoyen) },
        { valeur: String(data.stats.ecartsCritiquesTotal), libelle: 'Écarts critiques', ton: 'danger' },
        { valeur: String(data.stats.risqueCritique), libelle: 'Sites critiques', ton: 'danger' },
        { valeur: String(data.stats.risqueEleve), libelle: 'Sites à risque élevé', ton: 'warning' },
      ],
    },
  ]

  const syntheseBlocs: BlocRapportIA[] = [
    { type: 'paragraphe', texte: data.recommandationDuMois },
    {
      type: 'paragraphe',
      texte: `Le score moyen du réseau s'établit à ${data.stats.scoreMoyen}/100 pour ${data.stats.totalAerodromes} aérodrome(s) suivis. ${data.stats.ecartsCritiquesTotal} écart(s) critique(s) sont ouverts sur l'ensemble du réseau ; les sites les plus dégradés concentrent les priorités d'action du mois.`,
    },
    {
      type: 'graphique',
      titre: 'Score global par aérodrome',
      items: data.aerodromes.map(a => ({ libelle: a.code || a.nom, valeur: a.scoreGlobal, affichage: `${a.scoreGlobal}/100`, ton: tonScore(a.scoreGlobal) })),
      note: 'Source : profils de risque SGDA.',
    },
  ]

  const nomSite = (a: BulletinAerodrome): string => {
    if (!a.code || a.code === a.nom) return a.nom || a.code || '—'
    if (!a.nom) return a.code
    return `${a.code} — ${a.nom}`
  }
  const codeCourt = (a: BulletinAerodrome): string => a.code || a.nom || '—'

  const situationBlocs: BlocRapportIA[] = [
    {
      type: 'paragraphe',
      texte: `Le tableau ci-dessous présente, pour chaque aérodrome, le score global, le niveau de risque, la tendance et la charge de travail (écarts ouverts, PAC en retard). Il permet d'identifier d'un coup d'œil les sites les plus dégradés et les plus sollicités. Les dimensions détaillées C1 à C5 font l'objet de la section suivante.`,
    },
    {
      type: 'tableau',
      titre: 'Scores, niveaux de risque et charge',
      entetes: ['Site', 'Score', 'Niveau', 'Tendance', 'Écarts ouverts', 'PAC retard'],
      largeurs: [30, 9, 12, 15, 13, 11],
      lignes: data.aerodromes.map(a => [
        nomSite(a), String(a.scoreGlobal), niveauLabel(a.niveauRisque), a.tendance || 'stable',
        String(a.ecartsOuverts), String(a.pacEnRetard),
      ]),
      note: 'Source : profils de risque et écarts SGDA.',
    },
  ]

  const dimensionsBlocs: BlocRapportIA[] = [
    {
      type: 'paragraphe',
      texte: `Ce tableau détaille les cinq dimensions du profil de risque de chaque aérodrome : C1 (maturité du système de gestion de la sécurité), C2 (efficacité des plans d'actions correctives), C3 (conformité technique), C4 (charge critique) et C5 (résilience opérationnelle). Une valeur faible signale l'axe prioritaire d'inspection.`,
    },
    {
      type: 'tableau',
      titre: 'Dimensions du profil de risque (C1 à C5)',
      entetes: ['Site', 'C1', 'C2', 'C3', 'C4', 'C5'],
      largeurs: [30, 12, 12, 12, 12, 12],
      lignes: data.aerodromes.map(a => [
        codeCourt(a), String(a.c1), String(a.c2), String(a.c3), String(a.c4), String(a.c5),
      ]),
      note: 'Source : profils de risque SGDA ; C1 = maturité SGS, C2 = efficacité PAC, C3 = conformité, C4 = charge critique, C5 = résilience.',
    },
  ]

  const analyseBlocs: BlocRapportIA[] = [
    { type: 'paragraphe', texte: 'Cette section détaille, aérodrome par aérodrome, la synthèse de risque, les forces, les faiblesses, les signaux ML et la recommandation du mois.' },
  ]
  for (const a of data.aerodromes) {
    const an = analyses[a.code]
    analyseBlocs.push({ type: 'sousTitre', texte: nomSite(a) })
    if (an) {
      analyseBlocs.push({
        type: 'paragraphe',
        texte: `${an.synthese} Forces : ${an.forces} Faiblesses : ${an.faiblesses} Signaux : ${an.signaux}`,
      })
      analyseBlocs.push({
        type: 'tableau',
        titre: 'Lecture du site',
        entetes: ['Rubrique', 'Analyse'],
        lignes: [
          ['Forces', an.forces || '—'],
          ['Faiblesses', an.faiblesses || '—'],
          ['Signaux', an.signaux || '—'],
          ['Recommandation', an.recommandation || '—'],
          ['Fiabilité de l’analyse', an.fiabilite || '—'],
        ],
      })
    } else {
      const dims: Array<[string, number]> = [['C1 — Maturité SGS', a.c1], ['C2 — Efficacité PAC', a.c2], ['C3 — Conformité', a.c3], ['C4 — Charge critique', a.c4], ['C5 — Résilience', a.c5]]
      const plusFaible = [...dims].sort((x, y) => x[1] - y[1])[0]
      analyseBlocs.push({
        type: 'paragraphe',
        texte: `${a.nom || a.code} présente un score global de ${a.scoreGlobal}/100 (niveau ${niveauLabel(a.niveauRisque)}, tendance ${a.tendance || 'stable'}). La dimension la plus faible est ${plusFaible[0]} (${plusFaible[1]}/100). Le site recense ${a.ecartsOuverts} écart(s) ouvert(s), dont ${a.ecartsCritiques} critique(s), et ${a.pacEnRetard} PAC en retard.`,
      })
    }
  }

  const recoBlocs: BlocRapportIA[] = [
    { type: 'paragraphe', texte: data.recommandationDuMois },
    {
      type: 'puces',
      items: data.aerodromes
        .filter(a => analyses[a.code]?.recommandation || a.ecartsCritiques > 0 || a.pacEnRetard > 0 || a.scoreGlobal < 60)
        .slice(0, 8)
        .map(a => `${codeCourt(a)} : ${analyses[a.code]?.recommandation || `traiter en priorité les ${a.ecartsCritiques} écart(s) critique(s) et les ${a.pacEnRetard} PAC en retard (score ${a.scoreGlobal}/100).`}`),
    },
  ]

  return {
    meta: {
      titre: `BULLETIN MENSUEL DE SÉCURITÉ — ${moisCapital} ${data.annee}`,
      sousTitre: 'Situation des aérodromes — profils de risque, écarts et recommandations',
      reference: `ANACIM/DNAA/BULLETIN/${data.annee}${String(data.mois).padStart(2, '0')}`,
      date: new Date().toLocaleDateString('fr-FR'),
      module: 'Profil de risque',
      ...(data.redacteur ? { redacteur: data.redacteur } : {}),
      confidentialite: 'Document confidentiel — diffusion restreinte',
    },
    resume,
    sections: [
      { titre: 'Synthèse de sécurité du mois', blocs: syntheseBlocs },
      { titre: 'Situation par aérodrome : scores et charge', blocs: situationBlocs },
      { titre: 'Dimensions du profil de risque (C1 à C5)', blocs: dimensionsBlocs },
      { titre: 'Analyse par aérodrome', blocs: analyseBlocs },
      { titre: 'Recommandations du mois', blocs: recoBlocs },
    ],
    annexes: [],
  }
}

// API publique
// ─────────────────────────────────────────────────────────────

/** Génère le bulletin PDF (mois/année donnés) et retourne le Blob. */
export async function genererBulletinMensuelBlob(
  mois: number,
  annee: number,
  redacteur?: string,
): Promise<Blob> {
  const data = await batirDonnees(mois, annee, redacteur)
  try {
    const { analyserAerodromesPourBulletin } = await import('@/lib/ia/bulletinIA')
    data.analyses = await analyserAerodromesPourBulletin(data.aerodromes)
  } catch (err) {
    console.error('[bulletinMensuel] Analyse IA indisponible :', err)
  }
  const blob = await construireBulletinPdf(data)
  return blob
}

/** Télécharge le bulletin mensuel en PDF. */
export async function exporterBulletinMensuel(
  mois: number,
  annee: number,
  redacteur?: string,
): Promise<void> {
  const blob = await genererBulletinMensuelBlob(mois, annee, redacteur)
  downloadBlob(blob, buildFilename(mois, annee))
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onloadend = () => {
      const result = reader.result as string | null
      if (!result) return reject(new Error('Lecture du PDF impossible'))
      resolve(result.split(',')[1] || '')
    }
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

export interface BulletinEmailOptions {
  mois: number
  annee: number
  destinataires: string[]
  redacteur?: string
}

/** Envoie le bulletin mensuel (PDF en pièce jointe) aux destinataires indiqués. */
export async function envoyerBulletinMensuelParEmail(
  options: BulletinEmailOptions,
): Promise<{ envoye: number; total: number }> {
  const { mois, annee, destinataires, redacteur } = options
  const adresses = [...new Set(destinataires.filter(e => e && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)))]
  if (adresses.length === 0) {
    throw new Error('Aucun destinataire valide sélectionné')
  }

  const blob = await genererBulletinMensuelBlob(mois, annee, redacteur)
  const content = await blobToBase64(blob)

  const res = await authFetch('/api/notifications/email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      to: adresses,
      subject: `[SGDA] Bulletin mensuel de sécurité — ${moisLabel(mois).charAt(0).toUpperCase() + moisLabel(mois).slice(1)} ${annee}`,
      message: `Veuillez trouver en pièce jointe le bulletin mensuel de sécurité des aérodromes pour ${moisLabel(mois)} ${annee}. Ce document est confidentiel — diffusion restreinte.`,
      attachments: [
        {
          filename: buildFilename(mois, annee),
          content,
        },
      ],
    }),
  })

  const body = await res.json().catch(() => ({ success: false, reason: 'Réponse serveur invalide' }))
  if (!res.ok || body.error || body.success === false) {
    const erreurBrute = body.reason || body.error
    let message: string
    if (typeof erreurBrute === 'string') {
      message = erreurBrute
    } else if (erreurBrute && typeof erreurBrute.message === 'string') {
      message = erreurBrute.message
    } else {
      try {
        message = JSON.stringify(erreurBrute) || `Échec de l'envoi (${res.status})`
      } catch {
        message = `Échec de l'envoi (${res.status})`
      }
    }
    throw new Error(message)
  }
  return { envoye: body.data?.ids?.length ?? adresses.length, total: adresses.length }
}
