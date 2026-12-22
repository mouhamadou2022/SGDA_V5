// lib/usoap/referentiel/service.ts
// Référentiel OACI AGA versionné : imports DOCX, PQ par édition, lignage,
// comparaison inter-éditions et analyses d'impact.

import crypto from 'crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { parseReferentielDocx, type RapportControleReferentiel } from '@/lib/usoap/referentiel/parseDocx'
import { USOAP_DOMAINE_DEFAUT } from '@/lib/usoap/constantes'
import { journaliserAudit, emettreEvenement } from '@/lib/usoap/audit'
import { ErreurUsoap, type ActeurUsoap, type EditionUsoap, type PqVersionUsoap } from '@/lib/usoap/types'

function sha256(buffer: Uint8Array | Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex')
}

export async function listerEditions(client: SupabaseClient, domaine = USOAP_DOMAINE_DEFAUT) {
  const { data, error } = await client
    .from('usoap_editions')
    .select('*')
    .eq('domaine_code', domaine)
    .order('created_at', { ascending: false })
  if (error) throw new ErreurUsoap(`Lecture des éditions impossible : ${error.message}`, 500)
  return (data ?? []) as EditionUsoap[]
}

export async function obtenirEditionActive(client: SupabaseClient, domaine = USOAP_DOMAINE_DEFAUT): Promise<EditionUsoap | null> {
  const { data, error } = await client
    .from('usoap_editions')
    .select('*')
    .eq('domaine_code', domaine)
    .eq('statut', 'active')
    .maybeSingle()
  if (error) throw new ErreurUsoap(`Lecture de l'édition active impossible : ${error.message}`, 500)
  return (data as EditionUsoap | null) ?? null
}

export async function listerPqEdition(
  client: SupabaseClient,
  params: { editionId?: string | null; ec?: string | null; ppq?: boolean | null; recherche?: string | null },
) {
  let editionId = params.editionId || null
  if (!editionId) {
    const active = await obtenirEditionActive(client)
    if (!active) {
      return { edition: null, items: [] as PqVersionUsoap[] }
    }
    editionId = active.id
  }
  const { data: edition } = await client.from('usoap_editions').select('*').eq('id', editionId).maybeSingle()
  if (!edition) throw new ErreurUsoap('Édition du référentiel introuvable.', 404, 'EDITION_INTROUVABLE')

  let requete = client
    .from('usoap_pq_versions')
    .select('*, pq:usoap_pq(id, code_canonique)')
    .eq('edition_id', editionId)
    .eq('statut_ligne', 'active')
    .order('ordre', { ascending: true })
  if (params.ec) requete = requete.eq('ec_code', params.ec)
  if (params.ppq === true) requete = requete.eq('ppq', true)
  const { data, error } = await requete
  if (error) throw new ErreurUsoap(`Lecture des PQ impossible : ${error.message}`, 500)
  let items = (data ?? []) as PqVersionUsoap[]
  if (params.ppq === false) items = items.filter(p => !p.ppq)
  if (params.recherche) {
    const q = params.recherche.toLowerCase()
    items = items.filter(p =>
      p.numero_affiche.toLowerCase().includes(q) ||
      p.question_texte.toLowerCase().includes(q) ||
      p.directives_texte.toLowerCase().includes(q) ||
      (p.references_oaci || '').toLowerCase().includes(q),
    )
  }
  return { edition: edition as EditionUsoap, items }
}

export interface ImportReferentielParams {
  buffer: Uint8Array
  fichierNom: string
  editionId?: string | null
  codeEdition?: string | null
  revision?: string | null
  libelle?: string | null
  dateEdition?: string | null
  acteur: ActeurUsoap
}

export async function importerReferentiel(client: SupabaseClient, params: ImportReferentielParams) {
  if (!params.buffer || params.buffer.length === 0) {
    throw new ErreurUsoap('Fichier référentiel vide.', 400, 'FICHIER_VIDE')
  }
  const empreinte = sha256(params.buffer)
  const codeEdition = (params.codeEdition || '2024').trim()
  const revision = (params.revision || 'Révision 2').trim()
  let resultat
  try {
    resultat = parseReferentielDocx(params.buffer, {
      domaine: USOAP_DOMAINE_DEFAUT,
      editionCode: codeEdition,
      revision,
      attendues: 153,
    })
  } catch (error) {
    throw new ErreurUsoap(`DOCX illisible : ${(error as Error).message}`, 400, 'DOCX_INVALIDE')
  }

  let edition: EditionUsoap | null = null
  if (params.editionId) {
    const { data } = await client.from('usoap_editions').select('*').eq('id', params.editionId).maybeSingle()
    edition = (data as EditionUsoap | null) ?? null
    if (!edition) throw new ErreurUsoap('Édition cible introuvable.', 404, 'EDITION_INTROUVABLE')
    if (edition.statut !== 'brouillon') {
      throw new ErreurUsoap('Une édition validée/active est immuable : créez une nouvelle édition brouillon.', 409, 'EDITION_IMMUABLE')
    }
  } else {
    const { data: existante } = await client
      .from('usoap_editions')
      .select('*')
      .eq('domaine_code', USOAP_DOMAINE_DEFAUT)
      .eq('code_edition', codeEdition)
      .eq('revision', revision)
      .maybeSingle()
    if (existante && (existante as EditionUsoap).statut !== 'brouillon') {
      throw new ErreurUsoap(
        `L'édition ${codeEdition} (${revision}) existe déjà et n'est plus modifiable.`,
        409,
        'EDITION_DEJA_VALIDEE',
      )
    }
    if (existante) {
      edition = existante as EditionUsoap
    } else {
      const { data, error } = await client
        .from('usoap_editions')
        .insert({
          domaine_code: USOAP_DOMAINE_DEFAUT,
          code_edition: codeEdition,
          revision,
          libelle: params.libelle || `Référentiel OACI USOAP CMA — AGA ${codeEdition} (${revision})`,
          langue: 'fr',
          date_edition: params.dateEdition || null,
          date_reception: new Date().toISOString().slice(0, 10),
          empreinte_source: empreinte,
          nb_pq_attendu: resultat.rapport.nb_pq_attendues,
          statut: 'brouillon',
          importe_par: params.acteur.userId,
          metadata: { fichier_nom: params.fichierNom, tableaux_trouves: resultat.rapport.tableaux_trouves },
        })
        .select('*')
        .single()
      if (error || !data) throw new ErreurUsoap(`Création de l'édition impossible : ${error?.message}`, 500)
      edition = data as EditionUsoap
    }
  }

  const { data: importCree, error: erreurImport } = await client
    .from('usoap_referentiel_imports')
    .insert({
      edition_id: edition.id,
      fichier_nom: params.fichierNom,
      sha256: empreinte,
      statut: resultat.rapport.valide ? 'a_valider' : 'rejete',
      rapport_controle: resultat.rapport,
      donnees_brutes: {
        domaine: resultat.domaine,
        edition_code: codeEdition,
        revision,
        nb_amendements: resultat.amendements.length,
        tableaux_bruts: resultat.tableaux_bruts,
      },
      cree_par: params.acteur.userId,
    })
    .select('*')
    .single()
  if (erreurImport || !importCree) {
    throw new ErreurUsoap(`Enregistrement de l'import impossible : ${erreurImport?.message}`, 500)
  }

  if (!resultat.rapport.valide) {
    await journaliserAudit(client, {
      acteur: params.acteur,
      action: 'import_referentiel_rejete',
      entiteType: 'edition',
      entiteId: edition.id,
      apres: { rapport: resultat.rapport },
    })
    return {
      valide: false,
      edition,
      import_id: importCree.id,
      rapport: resultat.rapport,
      nb_pq_importees: 0,
    }
  }

  // Remplacer le contenu de l'édition brouillon (jamais une édition validée).
  const { data: anciennes } = await client
    .from('usoap_pq_versions')
    .select('id')
    .eq('edition_id', edition.id)
  if (anciennes && anciennes.length > 0) {
    await client.from('usoap_pq_versions').delete().eq('edition_id', edition.id)
  }
  await client.from('usoap_referentiel_amendements').delete().eq('edition_id', edition.id)

  let ordre = 0
  let nbInseres = 0
  for (const pq of resultat.pq) {
    if (!pq.ec_code) continue
    const { data: pqRow, error: errPq } = await client
      .from('usoap_pq')
      .upsert(
        { domaine_code: USOAP_DOMAINE_DEFAUT, code_canonique: pq.numero, actif: true },
        { onConflict: 'domaine_code,code_canonique' },
      )
      .select('id')
      .single()
    if (errPq || !pqRow) {
      throw new ErreurUsoap(`Création de la PQ ${pq.numero} impossible : ${errPq?.message}`, 500)
    }
    const { error: errVersion } = await client.from('usoap_pq_versions').insert({
      pq_id: pqRow.id,
      edition_id: edition.id,
      numero_affiche: pq.numero,
      question_texte: pq.question_texte,
      directives_texte: pq.directives_texte,
      references_oaci: pq.references_oaci || null,
      ppq: pq.ppq,
      ec_code: pq.ec_code,
      ordre: pq.ordre,
      empreinte_contenu: pq.empreinte,
      statut_ligne: 'active',
      metadata: { source: params.fichierNom, empreinte_edition: empreinte },
    })
    if (errVersion) throw new ErreurUsoap(`Insertion de la PQ ${pq.numero} impossible : ${errVersion.message}`, 500)
    ordre += 1
    nbInseres += 1
  }

  if (resultat.amendements.length > 0) {
    const lignes = resultat.amendements.map(a => ({
      edition_id: edition!.id,
      pq_ancien_numero: a.pq_ancien_numero,
      pq_nouveau_numero: a.pq_nouveau_numero,
      type_amendement: a.type_amendement,
      description: a.description,
      donnees_brutes: a as unknown as Record<string, unknown>,
    }))
    for (let i = 0; i < lignes.length; i += 100) {
      const lot = lignes.slice(i, i + 100)
      const { error } = await client.from('usoap_referentiel_amendements').insert(lot)
      if (error) throw new ErreurUsoap(`Insertion des amendements impossible : ${error.message}`, 500)
    }
  }

  await client
    .from('usoap_editions')
    .update({
      nb_pq_importees: nbInseres,
      nb_pq_attendu: resultat.rapport.nb_pq_attendues,
      empreinte_source: empreinte,
    })
    .eq('id', edition.id)

  await client
    .from('usoap_referentiel_imports')
    .update({ statut: 'valide', valide_par: params.acteur.userId, valide_le: new Date().toISOString() })
    .eq('id', importCree.id)

  await journaliserAudit(client, {
    acteur: params.acteur,
    action: 'import_referentiel',
    entiteType: 'edition',
    entiteId: edition.id,
    apres: { nb_pq: nbInseres, rapport: resultat.rapport, empreinte },
  })
  await emettreEvenement(client, {
    typeEvenement: 'referentiel_importe',
    entiteType: 'edition',
    entiteId: edition.id,
    payload: { nb_pq: nbInseres, empreinte },
    acteur: params.acteur,
  })

  return {
    valide: true,
    edition: { ...edition, nb_pq_importees: nbInseres },
    import_id: importCree.id,
    rapport: resultat.rapport,
    nb_pq_importees: nbInseres,
  }
}

export async function activerEdition(
  client: SupabaseClient,
  editionId: string,
  acteur: ActeurUsoap,
  motif?: string | null,
) {
  const { data: editionData } = await client.from('usoap_editions').select('*').eq('id', editionId).maybeSingle()
  const edition = editionData as EditionUsoap | null
  if (!edition) throw new ErreurUsoap('Édition introuvable.', 404, 'EDITION_INTROUVABLE')
  if (edition.statut === 'active') return edition
  if (edition.statut !== 'brouillon') {
    throw new ErreurUsoap('Seule une édition brouillon peut être activée.', 409, 'STATUT_EDITION')
  }
  const { count } = await client
    .from('usoap_pq_versions')
    .select('id', { count: 'exact', head: true })
    .eq('edition_id', editionId)
  if (!count || count === 0) {
    throw new ErreurUsoap('Impossible d\'activer une édition sans PQ importées.', 409, 'EDITION_VIDE')
  }
  const { data: precedentesActives } = await client
    .from('usoap_editions')
    .select('id, statut')
    .eq('domaine_code', edition.domaine_code)
    .eq('statut', 'active')
  for (const ancienne of precedentesActives ?? []) {
    await client
      .from('usoap_editions')
      .update({ statut: 'remplacee' })
      .eq('id', ancienne.id)
  }
  const { data: maj, error } = await client
    .from('usoap_editions')
    .update({
      statut: 'active',
      valide_par: acteur.userId,
      valide_le: new Date().toISOString(),
    })
    .eq('id', editionId)
    .select('*')
    .single()
  if (error || !maj) throw new ErreurUsoap(`Activation impossible : ${error?.message}`, 500)

  await journaliserAudit(client, {
    acteur,
    action: 'activation_edition',
    entiteType: 'edition',
    entiteId: editionId,
    avant: { statut: edition.statut },
    apres: { statut: 'active' },
    motif: motif || null,
  })
  await emettreEvenement(client, {
    typeEvenement: 'edition_activee',
    entiteType: 'edition',
    entiteId: editionId,
    payload: { code_edition: edition.code_edition, revision: edition.revision },
    acteur,
  })
  return maj as EditionUsoap
}

export interface LigneComparaisonEdition {
  pq_id: string | null
  code_canonique: string
  numero_source: string | null
  numero_cible: string | null
  type_changement: 'inchangee' | 'revisee' | 'ajoutee' | 'supprimee' | 'reclassee'
  ec_source: string | null
  ec_cible: string | null
  ppq_source: boolean | null
  ppq_cible: boolean | null
  question_modifiee: boolean
  directives_modifiee: boolean
  pq_version_cible_id: string | null
}

export async function comparerEditions(
  client: SupabaseClient,
  params: { sourceId: string; cibleId: string; acteur?: ActeurUsoap | null; enregistrer?: boolean },
) {
  if (params.sourceId === params.cibleId) {
    throw new ErreurUsoap('Les deux éditions comparées doivent être différentes.', 400, 'MEME_EDITION')
  }
  const charger = async (editionId: string) => {
    const { data: versions, error } = await client
      .from('usoap_pq_versions')
      .select('*, pq:usoap_pq(id, code_canonique)')
      .eq('edition_id', editionId)
    if (error) throw new ErreurUsoap(`Lecture de l'édition impossible : ${error.message}`, 500)
    const map = new Map<string, PqVersionUsoap>()
    for (const v of (versions ?? []) as PqVersionUsoap[]) {
      const pq = Array.isArray(v.pq) ? v.pq[0] : v.pq
      map.set(pq?.code_canonique || v.numero_affiche, v)
    }
    return map
  }
  const [source, cible] = await Promise.all([charger(params.sourceId), charger(params.cibleId)])
  const codes = Array.from(new Set([...source.keys(), ...cible.keys()])).sort((a, b) =>
    a.localeCompare(b, 'fr', { numeric: true }),
  )
  const lignes: LigneComparaisonEdition[] = []
  const resume = {
    inchangees: 0,
    revisees: 0,
    ajoutees: 0,
    supprimees: 0,
    reclassees: 0,
    total_source: source.size,
    total_cible: cible.size,
  }
  for (const code of codes) {
    const a = source.get(code)
    const b = cible.get(code)
    if (!a && b) {
      resume.ajoutees += 1
      lignes.push({
        pq_id: b.pq_id,
        code_canonique: code,
        numero_source: null,
        numero_cible: b.numero_affiche,
        type_changement: 'ajoutee',
        ec_source: null,
        ec_cible: b.ec_code,
        ppq_source: null,
        ppq_cible: b.ppq,
        question_modifiee: false,
        directives_modifiee: false,
        pq_version_cible_id: b.id,
      })
      continue
    }
    if (a && !b) {
      resume.supprimees += 1
      lignes.push({
        pq_id: a.pq_id,
        code_canonique: code,
        numero_source: a.numero_affiche,
        numero_cible: null,
        type_changement: 'supprimee',
        ec_source: a.ec_code,
        ec_cible: null,
        ppq_source: a.ppq,
        ppq_cible: null,
        question_modifiee: false,
        directives_modifiee: false,
        pq_version_cible_id: null,
      })
      continue
    }
    if (a && b) {
      const questionModifiee = a.question_texte !== b.question_texte
      const directivesModifiees = a.directives_texte !== b.directives_texte
      const reclassee = a.ec_code !== b.ec_code || a.ppq !== b.ppq
      const revisee = questionModifiee || directivesModifiees || a.references_oaci !== b.references_oaci
      let type: LigneComparaisonEdition['type_changement'] = 'inchangee'
      if (reclassee) type = 'reclassee'
      else if (revisee) type = 'revisee'
      if (type === 'reclassee') resume.reclassees += 1
      else if (type === 'revisee') resume.revisees += 1
      else resume.inchangees += 1
      lignes.push({
        pq_id: b.pq_id,
        code_canonique: code,
        numero_source: a.numero_affiche,
        numero_cible: b.numero_affiche,
        type_changement: type,
        ec_source: a.ec_code,
        ec_cible: b.ec_code,
        ppq_source: a.ppq,
        ppq_cible: b.ppq,
        question_modifiee: questionModifiee,
        directives_modifiee: directivesModifiees,
        pq_version_cible_id: b.id,
      })
    }
  }

  let analyseId: string | null = null
  if (params.enregistrer) {
    const { data: analyse, error } = await client
      .from('usoap_analyses_impact_referentiel')
      .insert({
        edition_source_id: params.sourceId,
        edition_cible_id: params.cibleId,
        statut: 'terminee',
        resume,
        cree_par: params.acteur?.userId ?? null,
      })
      .select('id')
      .single()
    if (error || !analyse) throw new ErreurUsoap(`Analyse d'impact impossible : ${error?.message}`, 500)
    analyseId = analyse.id as string
    const aInserer = lignes
      .filter(l => l.type_changement !== 'inchangee')
      .map(l => ({
        analyse_id: analyseId,
        pq_id: l.pq_id,
        pq_version_cible_id: l.pq_version_cible_id,
        type_changement: l.type_changement,
        decision_humaine: 'a_revoir',
      }))
    for (let i = 0; i < aInserer.length; i += 100) {
      const { error: errLignes } = await client
        .from('usoap_analyses_impact_lignes')
        .insert(aInserer.slice(i, i + 100))
      if (errLignes) throw new ErreurUsoap(`Lignes d'impact impossibles : ${errLignes.message}`, 500)
    }
    await journaliserAudit(client, {
      acteur: params.acteur,
      action: 'comparaison_editions',
      entiteType: 'edition',
      entiteId: params.cibleId,
      apres: { analyse_id: analyseId, resume },
    })
  }

  return { analyse_id: analyseId, resume, lignes }
}

export async function listerAnalysesImpact(client: SupabaseClient) {
  const { data, error } = await client
    .from('usoap_analyses_impact_referentiel')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(50)
  if (error) throw new ErreurUsoap(`Lecture des analyses d'impact impossible : ${error.message}`, 500)
  const analyses = data ?? []
  if (analyses.length === 0) return []
  const ids = analyses.map(a => a.id)
  const { data: lignes } = await client
    .from('usoap_analyses_impact_lignes')
    .select('*')
    .in('analyse_id', ids)
  return analyses.map(a => ({ ...a, lignes: (lignes ?? []).filter(l => l.analyse_id === a.id) }))
}

export async function deciderImpact(
  client: SupabaseClient,
  ligneId: string,
  decision: 'a_revoir' | 'maintenir' | 'reclasser' | 'invalider',
  commentaire: string | null,
  acteur: ActeurUsoap,
) {
  const { data: avant } = await client.from('usoap_analyses_impact_lignes').select('*').eq('id', ligneId).maybeSingle()
  if (!avant) throw new ErreurUsoap('Ligne d\'analyse introuvable.', 404, 'LIGNE_INTROUVABLE')
  const { data, error } = await client
    .from('usoap_analyses_impact_lignes')
    .update({
      decision_humaine: decision,
      commentaire,
      traite_par: acteur.userId,
      traite_le: new Date().toISOString(),
    })
    .eq('id', ligneId)
    .select('*')
    .single()
  if (error) throw new ErreurUsoap(`Décision impossible : ${error.message}`, 500)
  await journaliserAudit(client, {
    acteur,
    action: 'decision_impact_referentiel',
    entiteType: 'analyse_impact_ligne',
    entiteId: ligneId,
    avant: { decision_humaine: avant.decision_humaine },
    apres: { decision_humaine: decision, commentaire },
  })
  return data
}

export async function listerImportControle(client: SupabaseClient, rapport?: RapportControleReferentiel | null) {
  if (rapport) return rapport
  const { data } = await client
    .from('usoap_referentiel_imports')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(20)
  return data ?? []
}
