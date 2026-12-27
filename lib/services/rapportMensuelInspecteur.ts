// lib/services/rapportMensuelInspecteur.ts
// Bilan mensuel d'activité et de charge par inspecteur :
//   - construction pure du rapport normalisé (testable) ;
//   - génération PDF native ANACIM (même moteur que le bulletin mensuel) ;
//   - envoi du PDF en pièce jointe (email) avec repli in-app géré par l'UI.
//
// Ton volontairement factuel et non punitif : document de suivi de charge,
// pas une notation individuelle.

'use client'

import { authFetch } from '@/lib/api/authFetch'
import {
  LIBELLES_DISPONIBILITE,
  normaliserStatutDisponibilite,
  type StatutDisponibiliteInspecteur,
} from '@/lib/chargeUtils'
import { lierInspecteur } from '@/lib/workflow/continuiteSuivi'
import type { Aerodrome, Ecart, Inspecteur, Planning, Surveillance, Utilisateur } from '@/lib/store'
import type { BlocRapportIA, RapportIANormalise } from '@/lib/documents/rapports'

const MOIS_LABELS = [
  'janvier', 'février', 'mars', 'avril', 'mai', 'juin',
  'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre',
]

export interface MissionBilan {
  dateDebut: string
  dateFin: string
  type: string
  aerodrome: string
  statut: string
}

export interface EcartBilan {
  reference: string
  libelle: string
  niveau: string
  statut: string
  echeance?: string | null
}

export interface BilanMensuelInspecteurData {
  inspecteurId: string
  inspecteurNom: string
  matricule?: string
  poste?: string
  service?: string
  email?: string
  disponibilite: StatutDisponibiliteInspecteur | 'inconnu'
  mois: number
  annee: number
  redacteur?: string
  missions: MissionBilan[]
  ecarts: EcartBilan[]
  joursPlanifies: number
  joursRealises: number
  taux: number
}

export interface BilanMensuelInspecteurInput {
  inspecteur: Utilisateur
  plannings: Planning[]
  surveillances: Surveillance[]
  ecarts: Ecart[]
  aerodromes: Aerodrome[]
  inspecteurs: Inspecteur[]
  mois: number
  annee: number
  redacteur?: string
}

function dateCourte(valeur?: string | null): string {
  if (!valeur) return '-'
  const d = new Date(valeur)
  if (isNaN(d.getTime())) return '-'
  return d.toLocaleDateString('fr-FR')
}

function formatNombreJours(n: number): string {
  return Number.isFinite(n) ? String(n) : '0'
}

export function construireBilanMensuelInspecteur(input: BilanMensuelInspecteurInput): BilanMensuelInspecteurData {
  const { inspecteur: ins, plannings, surveillances, ecarts, aerodromes, inspecteurs, mois, annee, redacteur } = input
  const moisNum = mois - 1
  const debutMois = new Date(annee, moisNum, 1)
  const finMois = new Date(annee, moisNum + 1, 0)

  const dansMois = (valeur?: string | null): boolean => {
    if (!valeur) return false
    const d = new Date(valeur)
    return !isNaN(d.getTime()) && d >= debutMois && d <= finMois
  }
  const estMembre = (equipeIds?: string[], chefId?: string) =>
    chefId === ins.id || (equipeIds || []).includes(ins.id)

  const planningsInsp = (plannings || []).filter((p) =>
    dansMois(p.date_debut) && estMembre(p.equipe_ids, p.chef_id),
  )
  const surveillancesInsp = (surveillances || []).filter((s) =>
    dansMois(s.date_debut) && estMembre(s.equipe_ids, s.chef_id),
  )
  const ecartsInsp = (ecarts || []).filter((e) =>
    e.inspecteur_ref_id === ins.id && dansMois(e.created_at),
  )

  const joursPlanifies = planningsInsp.reduce((acc, p) => {
    const d = new Date(p.date_debut)
    const f = new Date(p.date_fin)
    if (isNaN(d.getTime()) || isNaN(f.getTime())) return acc
    return acc + Math.max(1, Math.ceil((f.getTime() - d.getTime()) / 86400000))
  }, 0)
  const joursRealises = surveillancesInsp
    .filter((s) => s.statut === 'transmise' || s.statut === 'archivee')
    .reduce((acc, s) => {
      const d = new Date(s.date_debut)
      const f = new Date(s.date_fin)
      if (isNaN(d.getTime()) || isNaN(f.getTime())) return acc
      return acc + Math.max(1, Math.ceil((f.getTime() - d.getTime()) / 86400000))
    }, 0)
  const taux = joursPlanifies > 0 ? Math.round((joursRealises / joursPlanifies) * 100) : 0

  const aerodromeDe = (id?: string): string => {
    const aero = (aerodromes || []).find((a) => a.id === id)
    return aero ? (aero.code_oaci || aero.nom || 'Aérodrome') : 'Général'
  }

  const missions: MissionBilan[] = planningsInsp.map((p) => ({
    dateDebut: p.date_debut,
    dateFin: p.date_fin,
    type: String(p.type || 'surveillance').replace(/_/g, ' '),
    aerodrome: aerodromeDe(p.aerodrome_id),
    statut: p.statut || 'planifiee',
  }))

  const ecartsBilan: EcartBilan[] = ecartsInsp.map((e) => ({
    reference: e.reference || e.id,
    libelle: e.libelle || '',
    niveau: e.niveau_risque || '-',
    statut: e.statut || '-',
    echeance: e.delai_regularisation || null,
  }))

  const fiche = lierInspecteur(ins, inspecteurs || [])
  const disponibilite = normaliserStatutDisponibilite(fiche?.statut)

  return {
    inspecteurId: ins.id,
    inspecteurNom: `${ins.prenom || ''} ${ins.nom || ''}`.trim() || ins.email || ins.id,
    matricule: fiche?.matricule || ins.matricule,
    poste: ins.poste || fiche?.poste,
    service: ins.service || ins.service_rattache || fiche?.service,
    email: ins.notification_email || ins.email,
    disponibilite,
    mois,
    annee,
    redacteur,
    missions,
    ecarts: ecartsBilan,
    joursPlanifies,
    joursRealises,
    taux,
  }
}

export function construireRapportMensuelInspecteur(data: BilanMensuelInspecteurData): RapportIANormalise {
  const moisTxt = MOIS_LABELS[data.mois - 1] || String(data.mois)
  const moisCapital = moisTxt.charAt(0).toUpperCase() + moisTxt.slice(1)
  const dispoLabel = LIBELLES_DISPONIBILITE[data.disponibilite] || 'Non renseigné'
  const disponible = data.disponibilite === 'en_service' || data.disponibilite === 'inconnu'
  const refInsp = (data.matricule || 'INSPECTEUR').replace(/[^A-Za-z0-9/_-]/g, '').toUpperCase() || 'INSPECTEUR'
  const tonTaux: 'success' | 'warning' | 'danger' = data.taux >= 80 ? 'success' : data.taux >= 60 ? 'warning' : 'danger'

  const resume: BlocRapportIA[] = [
    {
      type: 'paragraphe',
      texte: `Ce bilan présente l’activité planifiée et réalisée de ${data.inspecteurNom} pour ${moisTxt} ${data.annee}, ainsi que sa disponibilité déclarée (${dispoLabel}). Il s’agit d’un document de suivi interne de la charge de travail, sans classement ni notation individuelle.`,
    },
    {
      type: 'kpis',
      items: [
        { valeur: formatNombreJours(data.missions.length), libelle: 'Missions planifiées', ton: 'primary' },
        { valeur: formatNombreJours(data.joursPlanifies), libelle: 'Jours planifiés', ton: 'primary' },
        { valeur: formatNombreJours(data.joursRealises), libelle: 'Jours réalisés', ton: 'success' },
        { valeur: `${data.taux} %`, libelle: 'Taux de réalisation', ton: tonTaux },
        { valeur: formatNombreJours(data.ecarts.length), libelle: 'Écarts suivis', ton: 'info' },
      ],
    },
    ...(data.joursPlanifies > 0 ? [{
      type: 'graphique' as const,
      variante: 'jauge' as const,
      titre: 'Taux de réalisation des missions planifiées',
      max: 100,
      ton: tonTaux,
      items: [{
        libelle: `${data.joursRealises} jour(s) réalisé(s) sur ${data.joursPlanifies} planifié(s) — ${moisTxt} ${data.annee}`,
        valeur: Math.max(0, Math.min(100, data.taux)),
        affichage: `${data.taux} %`,
        ton: tonTaux,
      }],
      note: 'Source : plannings et surveillances du mois.',
    }] : []),
    {
      type: 'encadre',
      titre: 'Cadre d’utilisation',
      ton: 'info',
      texte: 'Bilan d’activité et de charge destiné au pilotage interne. Il ne remplace ni les évaluations métier ni les procédures RH.',
    },
  ]

  const synthese: BlocRapportIA[] = [
    {
      type: 'paragraphe',
      texte: `${data.inspecteurNom}${data.matricule ? ` (${data.matricule})` : ''} est déclaré(e) « ${dispoLabel} » sur la période. ${data.missions.length} mission(s) de surveillance ont été planifiées pour ${data.joursPlanifies} jour(s) ; ${data.joursRealises} jour(s) ont été réalisés (taux de réalisation : ${data.taux} %). ${data.ecarts.length} écart(s) ont été enregistrés à son suivi sur le mois.`,
    },
    ...(disponible ? [] : [{
      type: 'encadre' as const,
      titre: 'Disponibilité déclarée',
      ton: 'warning' as const,
      texte: `Disponibilité : ${dispoLabel}. La capacité de travail est considérée comme nulle sur la période ; les tâches actives restantes doivent être réaffectées si nécessaire.`,
    }]),
  ]

  const missionsBlocs: BlocRapportIA[] = data.missions.length === 0
    ? [{ type: 'paragraphe', texte: 'Aucune mission de surveillance n’a été planifiée sur la période.' }]
    : [{
        type: 'tableau',
        titre: `Missions planifiées — ${moisCapital} ${data.annee}`,
        entetes: ['Début', 'Fin', 'Type', 'Aérodrome', 'Statut'],
        largeurs: [14, 14, 26, 24, 22],
        lignes: data.missions.map((m) => [
          dateCourte(m.dateDebut),
          dateCourte(m.dateFin),
          m.type,
          m.aerodrome,
          m.statut,
        ]),
        note: 'Source : plannings de surveillance du mois.',
      }]

  const ecartsBlocs: BlocRapportIA[] = data.ecarts.length === 0
    ? [{ type: 'paragraphe', texte: 'Aucun écart n’a été rattaché à cet inspecteur sur la période.' }]
    : [{
        type: 'tableau',
        titre: `Écarts suivis — ${moisCapital} ${data.annee}`,
        entetes: ['Référence', 'Libellé', 'Niveau', 'Statut', 'Échéance'],
        largeurs: [20, 36, 14, 16, 14],
        lignes: data.ecarts.map((e) => [
          e.reference,
          e.libelle,
          e.niveau,
          e.statut,
          e.echeance ? dateCourte(e.echeance) : '-',
        ]),
        note: 'Source : registre des écarts SGDA.',
      }]

  const etapes: string[] = []
  if (!disponible) {
    etapes.push(`Disponibilité ${dispoLabel} : anticiper la réaffectation des tâches actives et la continuité du suivi.`)
  }
  if (data.taux < 60 && data.joursPlanifies > 0) {
    etapes.push('Analyser les missions planifiées non réalisées et ajuster la programmation avec l’équipe.')
  } else if (data.joursPlanifies > 0) {
    etapes.push('Maintenir le rythme de réalisation des missions planifiées.')
  }
  if (data.ecarts.length > 0) {
    etapes.push(`Poursuivre le suivi des ${data.ecarts.length} écart(s) rattaché(s) (PAC, preuves, échéances).`)
  }
  etapes.push('Utiliser ce bilan comme support d’échange sur la charge et l’organisation, pas comme une évaluation individuelle.')

  return {
    meta: {
      titre: `BILAN MENSUEL D’ACTIVITÉ — ${data.inspecteurNom.toUpperCase()}`,
      sousTitre: `Missions, charge et disponibilité — ${moisCapital} ${data.annee}`,
      reference: `ANACIM/DNAA/BILAN/${data.annee}${String(data.mois).padStart(2, '0')}/${refInsp}`,
      date: new Date().toLocaleDateString('fr-FR'),
      module: 'Charge de travail',
      destinataire: data.inspecteurNom,
      ...(data.redacteur ? { redacteur: data.redacteur } : {}),
      confidentialite: 'Document de suivi interne — diffusion restreinte',
    },
    resume,
    sections: [
      { titre: 'Synthèse du mois', blocs: synthese },
      { titre: 'Missions planifiées', blocs: missionsBlocs },
      { titre: 'Écarts suivis', blocs: ecartsBlocs },
      { titre: 'Repères et prochaines étapes', blocs: [{ type: 'puces', items: etapes }] },
    ],
    annexes: [],
  }
}

function nomFichierBilan(data: BilanMensuelInspecteurData): string {
  const nom = data.inspecteurNom
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase() || 'inspecteur'
  const moisTxt = (MOIS_LABELS[data.mois - 1] || String(data.mois))
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
  return `bilan_mensuel_${nom}_${moisTxt}_${data.annee}.pdf`
}

async function chargerContexte(inspecteurId: string, mois: number, annee: number, redacteur?: string) {
  const { useAppStore } = await import('@/lib/store')
  const state = useAppStore.getState()
  const inspecteur = (state.utilisateurs || []).find((u) => u.id === inspecteurId)
  if (!inspecteur) throw new Error('Inspecteur introuvable')
  const data = construireBilanMensuelInspecteur({
    inspecteur,
    plannings: state.plannings || [],
    surveillances: state.surveillances || [],
    ecarts: state.ecarts || [],
    aerodromes: state.aerodromes || [],
    inspecteurs: state.inspecteurs || [],
    mois,
    annee,
    redacteur,
  })
  return { inspecteur, data }
}

export async function genererRapportMensuelInspecteurBlob(
  inspecteurId: string,
  mois: number,
  annee: number,
  redacteur?: string,
): Promise<Blob> {
  const { data } = await chargerContexte(inspecteurId, mois, annee, redacteur)
  const rapport = construireRapportMensuelInspecteur(data)
  const { rendreRapportPdf } = await import('@/lib/documents/rapports')
  return rendreRapportPdf(rapport)
}

export async function exporterRapportMensuelInspecteurPdf(
  inspecteurId: string,
  mois: number,
  annee: number,
  redacteur?: string,
): Promise<void> {
  const { data } = await chargerContexte(inspecteurId, mois, annee, redacteur)
  const rapport = construireRapportMensuelInspecteur(data)
  const { rendreRapportPdf } = await import('@/lib/documents/rapports')
  const { downloadBlob } = await import('@/lib/pdfGenerator')
  const blob = await rendreRapportPdf(rapport)
  downloadBlob(blob, nomFichierBilan(data))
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

export interface ResultatEnvoiBilan {
  emailEnvoye: boolean
  provider?: string
  raison?: string
}

/** Envoie le bilan PDF individuel par email (si l'inspecteur l'a activé). */
export async function envoyerRapportMensuelInspecteur(
  inspecteurId: string,
  mois: number,
  annee: number,
  redacteur?: string,
): Promise<ResultatEnvoiBilan> {
  const { inspecteur, data } = await chargerContexte(inspecteurId, mois, annee, redacteur)
  const email = (inspecteur.notification_email || inspecteur.email || '').trim()
  if (!email) return { emailEnvoye: false, raison: 'Aucune adresse email enregistrée' }
  if (inspecteur.notifications_email === false) {
    return { emailEnvoye: false, raison: 'Notifications email désactivées par l’inspecteur' }
  }
  const rapport = construireRapportMensuelInspecteur(data)
  const { rendreRapportPdf } = await import('@/lib/documents/rapports')
  const blob = await rendreRapportPdf(rapport)
  const content = await blobToBase64(blob)
  const moisTxt = MOIS_LABELS[data.mois - 1] || String(data.mois)
  const res = await authFetch('/api/notifications/email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      to: email,
      subject: `Bilan mensuel d’activité — ${moisTxt} ${data.annee}`,
      message: `Bonjour ${data.inspecteurNom}, veuillez trouver ci-joint votre bilan mensuel d’activité de ${moisTxt} ${data.annee} (${data.missions.length} mission(s), ${data.joursRealises}/${data.joursPlanifies} jour(s) réalisé(s), ${data.ecarts.length} écart(s) suivi(s)). Ce document est un support de suivi de la charge de travail.`,
      attachments: [{ filename: nomFichierBilan(data), content }],
    }),
  })
  const body = await res.json().catch(() => ({ success: false, reason: 'Réponse serveur invalide' })) as {
    success?: boolean; reason?: string; error?: string; provider?: string
  }
  if (!res.ok || body.success === false || body.error) {
    return {
      emailEnvoye: false,
      raison: String(body.reason || body.error || `Échec de l’envoi (${res.status})`),
    }
  }
  return { emailEnvoye: true, provider: body.provider }
}
