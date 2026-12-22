// lib/usoap/cockpit/pac.ts
// Agrégations pures et déterministes du cockpit PAC. Aucune donnée codée en
// dur : tout provient des lignes PAC, étapes, déficiences et structures.

import { EC_CODES, ETAPES_PAC } from '@/lib/usoap/constantes'

export interface EtapeCockpit {
  etape: string
  ordre: number
  statut: string
  date_prevue?: string | null
  date_atteinte?: string | null
  validee_par?: string | null
  niveau_validation?: string | null
}

export interface PacCockpit {
  id: string
  reference?: string
  titre?: string
  cycle_id?: string
  ec_principal: string
  statut_soumission_oaci: string
  statut_mise_en_oeuvre: string | null
  etape_courante?: string | null
  date_soumission?: string | null
  date_acceptation?: string | null
  date_evaluation_oaci?: string | null
  echeance_cible?: string | null
  responsable_structure_id?: string | null
  responsable_id?: string | null
  deleted_at?: string | null
  created_at?: string | null
  etapes?: EtapeCockpit[]
  liens_deficiences?: Array<{ deficience_id: string }>
  liens_structures?: Array<{ structure_id: string; role: string }>
  ec_lies?: string[]
  structure?: { id?: string; nom?: string } | null
}

export interface DeficienceCockpit {
  id: string
  ec_code: string
  statut_interne: string
  statut_officiel: string
  pac_principal_id?: string | null
  libelle?: string
  pq_id?: string
  date_identification?: string | null
}

export interface TauxDetaille {
  libelle: string
  formule: string
  numerateur: number
  denominateur: number
  valeur: number | null
  badge: 'interne' | 'officiel' | 'administratif'
}

const ORDRE_ETAPES = ['planifiee', 'en_cours', 'declaree_realisee', 'mise_en_oeuvre_demontree', 'efficacite_verifiee', 'deficience_resolue']

function dateIso(valeur?: string | null): string | null {
  if (!valeur) return null
  return String(valeur).slice(0, 10)
}

export function ordreEtapeAtteinteMax(pac: PacCockpit): number {
  let max = 0
  for (const e of pac.etapes ?? []) {
    if (e.statut !== 'atteinte') continue
    const idx = ORDRE_ETAPES.indexOf(e.etape) + 1
    if (idx > max) max = idx
  }
  return max
}

export function etapeAtteinte(pac: PacCockpit, etape: string): boolean {
  return (pac.etapes ?? []).some(e => e.etape === etape && e.statut === 'atteinte')
}

export function statutMiseEnOeuvreDerive(pac: PacCockpit): string {
  if (pac.statut_mise_en_oeuvre === 'annule') return 'annule'
  const idx = ordreEtapeAtteinteMax(pac)
  if (idx >= 6) return 'deficience_resolue'
  if (idx === 5) return 'efficacite_verifiee'
  if (idx === 4) return 'mise_en_oeuvre_demontree'
  if (idx === 3) return 'declare_realise'
  if (idx === 2) return 'en_cours'
  return 'planifie'
}

export function pacActif(pac: PacCockpit): boolean {
  return !pac.deleted_at && pac.statut_mise_en_oeuvre !== 'annule'
}

export function estPacEnRetard(pac: PacCockpit, aujourdHui: string): boolean {
  if (!pacActif(pac)) return false
  const idx = ordreEtapeAtteinteMax(pac)
  if (idx >= 6 || pac.statut_mise_en_oeuvre === 'deficience_resolue') return false
  if (pac.echeance_cible && dateIso(pac.echeance_cible)! < aujourdHui) return true
  for (const e of pac.etapes ?? []) {
    if (!e.date_prevue) continue
    if (['atteinte', 'non_applicable'].includes(e.statut)) continue
    if (dateIso(e.date_prevue)! < aujourdHui) return true
  }
  return false
}

function taux(libelle: string, formule: string, numerateur: number, denominateur: number, badge: TauxDetaille['badge']): TauxDetaille {
  return {
    libelle,
    formule,
    numerateur,
    denominateur,
    valeur: denominateur > 0 ? Math.round((numerateur / denominateur) * 10000) / 100 : null,
    badge,
  }
}

export interface IndicateursPac {
  compteurs: {
    total_pac: number
    non_soumis: number
    soumis: number
    en_attente_evaluation: number
    acceptes: number
    retourne_complement: number
    rejetes: number
    en_cours_mise_en_oeuvre: number
    declares_realises: number
    mise_en_oeuvre_demontree: number
    efficacite_verifiee: number
    deficience_resolue: number
    en_retard: number
    deficiences_total: number
    deficiences_resolues_internes: number
    deficiences_resolues_officielles: number
    pac_multi_ec: number
  }
  taux: {
    avancement_administratif: TauxDetaille
    soumission: TauxDetaille
    mise_en_oeuvre_demontree: TauxDetaille
    efficacite_verifiee: TauxDetaille
    resolution_effective: TauxDetaille
    resolution_officielle: TauxDetaille
  }
}

export function calculerIndicateursPac(
  pacsBruts: PacCockpit[],
  deficiences: DeficienceCockpit[],
  aujourdHui = new Date().toISOString().slice(0, 10),
): IndicateursPac {
  const pacs = pacsBruts.filter(pacActif)
  const acceptes = pacs.filter(c => c.statut_soumission_oaci === 'accepte')
  const avecEtape = (etape: string) => acceptes.filter(c => etapeAtteinte(c, etape))
  const demontrees = avecEtape('mise_en_oeuvre_demontree')
  const efficacite = avecEtape('efficacite_verifiee')
  const compteurs = {
    total_pac: pacs.length,
    non_soumis: pacs.filter(c => c.statut_soumission_oaci === 'non_soumis').length,
    soumis: pacs.filter(c => c.statut_soumission_oaci !== 'non_soumis' || !!c.date_soumission).length,
    en_attente_evaluation: pacs.filter(c => c.statut_soumission_oaci === 'soumis_en_attente').length,
    acceptes: acceptes.length,
    retourne_complement: pacs.filter(c => c.statut_soumission_oaci === 'retourne_complement').length,
    rejetes: pacs.filter(c => c.statut_soumission_oaci === 'rejete').length,
    en_cours_mise_en_oeuvre: pacs.filter(c => {
      const idx = ordreEtapeAtteinteMax(c)
      return idx >= 2 && idx < 3
    }).length,
    declares_realises: pacs.filter(c => ordreEtapeAtteinteMax(c) >= 3).length,
    mise_en_oeuvre_demontree: pacs.filter(c => ordreEtapeAtteinteMax(c) >= 4).length,
    efficacite_verifiee: pacs.filter(c => ordreEtapeAtteinteMax(c) >= 5).length,
    deficience_resolue: pacs.filter(c => ordreEtapeAtteinteMax(c) >= 6).length,
    en_retard: pacs.filter(c => estPacEnRetard(c, aujourdHui)).length,
    deficiences_total: deficiences.length,
    deficiences_resolues_internes: deficiences.filter(d => d.statut_interne === 'resolue_interne').length,
    deficiences_resolues_officielles: deficiences.filter(d => d.statut_officiel === 'resolue_oaci').length,
    pac_multi_ec: pacs.filter(c => {
      const ecs = new Set<string>([c.ec_principal, ...(c.ec_lies ?? [])].filter(Boolean))
      return ecs.size > 1
    }).length,
  }

  const tauxObj = {
    avancement_administratif: taux(
      'Taux d\'avancement administratif des PAC',
      'PAC acceptés / Total PAC du cycle',
      compteurs.acceptes,
      compteurs.total_pac,
      'administratif',
    ),
    soumission: taux(
      'Taux de soumission (complément)',
      'PAC soumis (hors non soumis) / Total PAC',
      compteurs.soumis,
      compteurs.total_pac,
      'administratif',
    ),
    mise_en_oeuvre_demontree: taux(
      'Taux de mise en œuvre démontrée',
      'PAC avec étape 4 atteinte validée / PAC acceptés',
      demontrees.length,
      acceptes.length,
      'interne',
    ),
    efficacite_verifiee: taux(
      'Taux d\'efficacité vérifiée',
      'PAC avec étape 5 atteinte validée / PAC acceptés',
      efficacite.length,
      acceptes.length,
      'interne',
    ),
    resolution_effective: taux(
      'Taux de résolution effective des déficiences (interne)',
      'Déficiences avec étape 6 atteinte validée / Total déficiences du cycle',
      compteurs.deficiences_resolues_internes,
      compteurs.deficiences_total,
      'interne',
    ),
    resolution_officielle: taux(
      'Taux de résolution officielle des déficiences',
      'Déficiences résolues OACI / Total déficiences du cycle',
      compteurs.deficiences_resolues_officielles,
      compteurs.deficiences_total,
      'officiel',
    ),
  }
  return { compteurs, taux: tauxObj }
}

export interface GraphiquesPac {
  barres_par_ec: Array<Record<string, string | number>>
  repartition_soumission: Array<{ statut: string; libelle: string; valeur: number }>
  repartition_mise_en_oeuvre: Array<{ statut: string; libelle: string; valeur: number }>
  evolution_mensuelle: Array<Record<string, string | number>>
  comparatif_ec: Array<Record<string, string | number>>
  retards_par_structure: Array<{ structure_id: string | null; structure: string; en_retard: number; total: number }>
  efficacite_a_demontrer: Array<Record<string, string | number>>
}

const LIBELLES_SOUMISSION: Record<string, string> = {
  non_soumis: 'Non soumis',
  soumis_en_attente: 'En attente OACI',
  accepte: 'Accepté',
  retourne_complement: 'Retourné complément',
  rejete: 'Rejeté',
}

const LIBELLES_MISE_EN_OEUVRE: Record<string, string> = {
  planifie: 'Planifié',
  en_cours: 'En cours',
  declare_realise: 'Déclaré réalisé',
  mise_en_oeuvre_demontree: 'Mise en œuvre démontrée',
  efficacite_verifiee: 'Efficacité vérifiée',
  deficience_resolue: 'Déficience résolue',
}

function moisIso(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

function finDeMois(mois: string): string {
  const [a, m] = mois.split('-').map(Number)
  return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10)
}

export function construireGraphiquesPac(params: {
  pacs: PacCockpit[]
  deficiences: DeficienceCockpit[]
  structures?: Array<{ id: string; nom: string }>
  aujourdHui?: string
}): GraphiquesPac {
  const aujourdHui = params.aujourdHui || new Date().toISOString().slice(0, 10)
  const pacs = params.pacs.filter(pacActif)

  const barresParEc = EC_CODES.map(ec => {
    const sous = pacs.filter(c => c.ec_principal === ec)
    const ligne: Record<string, string | number> = { ec }
    for (const etape of ETAPES_PAC) {
      if (etape === 'planifiee') {
        ligne.planifie = sous.filter(c => ordreEtapeAtteinteMax(c) <= 1).length
      } else if (etape === 'en_cours') {
        ligne.en_cours = sous.filter(c => ordreEtapeAtteinteMax(c) === 2).length
      } else if (etape === 'declaree_realisee') {
        ligne.declare_realise = sous.filter(c => ordreEtapeAtteinteMax(c) === 3).length
      } else if (etape === 'mise_en_oeuvre_demontree') {
        ligne.mise_en_oeuvre_demontree = sous.filter(c => ordreEtapeAtteinteMax(c) === 4).length
      } else if (etape === 'efficacite_verifiee') {
        ligne.efficacite_verifiee = sous.filter(c => ordreEtapeAtteinteMax(c) === 5).length
      } else {
        ligne.deficience_resolue = sous.filter(c => ordreEtapeAtteinteMax(c) >= 6).length
      }
    }
    ligne.total = sous.length
    return ligne
  })

  const repartitionSoumission = Object.entries(LIBELLES_SOUMISSION).map(([statut, libelle]) => ({
    statut,
    libelle,
    valeur: pacs.filter(c => c.statut_soumission_oaci === statut).length,
  }))
  const repartitionMise = Object.entries(LIBELLES_MISE_EN_OEUVRE).map(([statut, libelle]) => ({
    statut,
    libelle,
    valeur: pacs.filter(c => statutMiseEnOeuvreDerive(c) === statut).length,
  }))

  // Évolution mensuelle reconstruite depuis les dates réelles des étapes.
  const dates = pacs.flatMap(c => {
    const liste: string[] = []
    if (c.created_at) liste.push(c.created_at.slice(0, 7))
    for (const e of c.etapes ?? []) {
      if (e.date_atteinte) liste.push(String(e.date_atteinte).slice(0, 7))
    }
    if (c.date_soumission) liste.push(String(c.date_soumission).slice(0, 7))
    if (c.date_acceptation) liste.push(String(c.date_acceptation).slice(0, 7))
    return liste.filter(m => /^\d{4}-\d{2}$/.test(m))
  })
  const moisCourant = aujourdHui.slice(0, 7)
  let mois: string[] = []
  if (dates.length > 0) {
    const debut = dates.sort()[0]
    const [a, m] = debut.split('-').map(Number)
    const curseur = new Date(Date.UTC(a, m - 1, 1))
    const [ac, mc] = moisCourant.split('-').map(Number)
    const fin = new Date(Date.UTC(ac, mc - 1, 1))
    while (curseur <= fin) {
      mois.push(moisIso(curseur))
      curseur.setUTCMonth(curseur.getUTCMonth() + 1)
    }
    if (mois.length > 24) mois = mois.slice(-24)
  }
  const evolutionMensuelle = mois.map(m => {
    const fin = finDeMois(m)
    const crees = pacs.filter(c => (c.created_at ? c.created_at.slice(0, 10) : '0000') <= fin)
    const etapeLe = (n: number) => crees.filter(c =>
      (c.etapes ?? []).some(e => ORDRE_ETAPES.indexOf(e.etape) + 1 === n && e.statut === 'atteinte' && dateIso(e.date_atteinte) && dateIso(e.date_atteinte)! <= fin),
    ).length
    return {
      mois: m,
      planifiees: crees.length,
      en_cours: etapeLe(2),
      declarees: etapeLe(3),
      demontrees: etapeLe(4),
      efficacite: etapeLe(5),
      resolues: etapeLe(6),
      soumises: crees.filter(c => c.date_soumission && String(c.date_soumission).slice(0, 10) <= fin).length,
      acceptees: crees.filter(c => c.date_acceptation && String(c.date_acceptation).slice(0, 10) <= fin).length,
    }
  })

  const comparatifEc = EC_CODES.map(ec => {
    const defs = params.deficiences.filter(d => d.ec_code === ec)
    return {
      ec,
      total: defs.length,
      resolues_internes: defs.filter(d => d.statut_interne === 'resolue_interne').length,
      resolues_officielles: defs.filter(d => d.statut_officiel === 'resolue_oaci').length,
      persistantes: defs.filter(d => d.statut_officiel !== 'resolue_oaci').length,
    }
  })

  const nomsStructures = new Map((params.structures ?? []).map(s => [s.id, s.nom]))
  const parStructure = new Map<string, { structure_id: string | null; structure: string; en_retard: number; total: number }>()
  for (const c of pacs) {
    const id = c.responsable_structure_id || null
    const cle = id || '__non_affecte__'
    if (!parStructure.has(cle)) {
      parStructure.set(cle, {
        structure_id: id,
        structure: id ? (c.structure?.nom || nomsStructures.get(id) || 'Structure inconnue') : 'Non affecté',
        en_retard: 0,
        total: 0,
      })
    }
    const item = parStructure.get(cle)!
    item.total += 1
    if (estPacEnRetard(c, aujourdHui)) item.en_retard += 1
  }
  const retardsParStructure = Array.from(parStructure.values()).sort((a, b) => b.en_retard - a.en_retard)

  const efficaciteADemontrer = EC_CODES.map(ec => {
    const sous = pacs.filter(c => c.ec_principal === ec)
    return {
      ec,
      total: sous.length,
      etape4_non_atteinte: sous.filter(c => ordreEtapeAtteinteMax(c) < 4).length,
      etape5_non_atteinte: sous.filter(c => ordreEtapeAtteinteMax(c) === 4).length,
      efficacite_restante: sous.filter(c => ordreEtapeAtteinteMax(c) < 5).length,
    }
  })

  return {
    barres_par_ec: barresParEc,
    repartition_soumission: repartitionSoumission,
    repartition_mise_en_oeuvre: repartitionMise,
    evolution_mensuelle: evolutionMensuelle,
    comparatif_ec: comparatifEc,
    retards_par_structure: retardsParStructure,
    efficacite_a_demontrer: efficaciteADemontrer,
  }
}
