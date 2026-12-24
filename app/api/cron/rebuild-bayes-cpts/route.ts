import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

export async function GET(request: Request) {
  try {
    const authHeader = request.headers.get('authorization')
    const urlSecret = new URL(request.url).searchParams.get('secret')
    const cronSecret = process.env.CRON_SECRET
    if (cronSecret && authHeader !== `Bearer ${cronSecret}` && urlSecret !== cronSecret) {
      return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!supabaseUrl || !serviceKey) {
      return NextResponse.json({ error: 'Configuration serveur manquante' }, { status: 500 })
    }
    const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } })

    const { generateDomaineBowTie } = await import('@/lib/risque/bowTieEngine')
    const { construireReseauDepuisBowTie, incrementAndRecalibrate, recomputeCPTFromObservations } = await import('@/lib/risque/bayesianNetwork')
    const { calculateC1, calculateC2FromEcarts, calculateC3, calculateC4FromEcarts, calculateC5, calculateGlobalScore } = await import('@/lib/risque')

    const { data: aerodromes } = await supabase.from('aerodromes').select('*')
    if (!aerodromes || aerodromes.length === 0) {
      return NextResponse.json({ message: 'Aucun aérodrome', count: 0 })
    }

    const domaines = ['SGS', 'PHY', 'OLS', 'ELEC', 'MFP', 'SLI', 'RA', 'COP', 'OPS']
    let totalSaved = 0
    let totalErrors = 0
    const erreursDetails: string[] = []

    for (const aerodrome of aerodromes) {
      const aerodromeId = aerodrome.id
      const maturiteSGS = aerodrome.statut_sgs === 'non_applicable' ? 0 : (aerodrome.maturite_sgs ?? 50)
      const c1 = calculateC1(maturiteSGS, undefined, aerodrome.statut_sgs)

      const { data: ecarts } = await supabase.from('ecarts').select('*').eq('aerodrome_id', aerodromeId)
      const { data: surveillances } = await supabase.from('surveillances').select('*').eq('aerodrome_id', aerodromeId)
      const { data: evenements } = await supabase.from('evenements_securite').select('*').eq('aerodrome_id', aerodromeId)
      const { data: feedbacks } = await supabase.from('ia_feedback').select('*').eq('aerodrome_id', aerodromeId)
      const { data: decisions } = await supabase.from('ia_decisions').select('*').eq('aerodrome_id', aerodromeId)

      const ecartsAll = (ecarts || [])
      const ecartsList = ecartsAll.filter((e: any) => e.statut !== 'cloture')
      const surveillancesList = (surveillances || []).filter((s: any) => s.score_global != null && s.statut === 'checklist_signee')
      const evenementsList = (evenements || []).map((e: any) => ({ gravite: e.gravite || 'moyen', date: e.date || e.created_at, statut: e.statut }))
      const sgsNonApplicable = aerodrome.statut_sgs === 'non_applicable'
      const c2 = calculateC2FromEcarts(ecartsAll) // C2 exige les écarts clôturés → passer TOUS les écarts
      const c3 = surveillancesList.length > 0 ? calculateC3(surveillancesList.map((s: any) => ({ score: s.score_global, date: s.date_debut }))) : 70
      const c4 = calculateC4FromEcarts(ecartsList)
      const c5 = calculateC5(evenementsList)
      const scoreGlobal = calculateGlobalScore({ c1, c2, c3, c4, c5 }, undefined, sgsNonApplicable)

      for (const domaine of domaines) {
        try {
          const ecartsDom = (ecarts || []).filter((e: any) =>
            (e.domaine || '').toUpperCase() === domaine || (!e.domaine && domaine === 'SGS')
          )
          const surveillancesDom = (surveillances || []).filter((s: any) =>
            (s.type || '').toUpperCase().includes(domaine)
          )

          const bt = generateDomaineBowTie({
            c1, c2, c3, c5, scoreGlobal,
            ecartsDom, surveillancesDom, evenementsDom: evenements || [],
            domaine, lastAssessed: new Date().toISOString(),
            statut_sgs: aerodrome.statut_sgs,
          })

          let reseau = construireReseauDepuisBowTie(bt)
          let nbObs = 0

          // Inférer observations depuis les écarts
          for (const ecart of ecartsDom) {
            const niveau = (ecart.niveau_risque || 'moyen') as string
            const niveauScore = niveau === 'critique' ? 2 : niveau === 'eleve' ? 2 : niveau === 'moyen' ? 1 : 0
            for (const node of reseau) {
              if (node.type === 'barriere') {
                const parentKey = ''
                const observedState = niveauScore >= 2 ? 2 : niveauScore === 1 ? 1 : 0
                reseau = reseau.map(n => n.id === node.id ? incrementAndRecalibrate(n, parentKey, observedState) : n)
                nbObs++
              }
            }
          }

          // Inférer depuis les décisions évaluées
          const evaluated = (decisions || []).filter((d: any) => d.effectiveness)
          for (const dec of evaluated) {
            const effMap: Record<string, number> = { 'efficace': 0, 'partiel': 1, 'inefficace': 2 }
            const state = effMap[dec.effectiveness as string] ?? 1
            const orgNodeIds = [
              `charge_travail_bt-${domaine}`,
              `formation_adequation_bt-${domaine}`,
              `supervision_quality_bt-${domaine}`,
            ]
            for (const nid of orgNodeIds) {
              const idx = reseau.findIndex(n => n.id === nid)
              if (idx >= 0) {
                reseau[idx] = incrementAndRecalibrate(reseau[idx], '', state)
                nbObs++
              }
            }
          }

          // Recalculer toutes les CPT
          reseau = reseau.map(n => recomputeCPTFromObservations(n))

          // Select/update/insert au lieu d'un upsert ON CONFLICT : la table
          // historique de production peut ne pas porter la contrainte unique
          // (aerodrome_id, bow_tie_domaine), ce qui faisait échouer les 54 sauvegardes.
          const etat = {
            aerodrome_id: aerodromeId,
            bow_tie_domaine: domaine,
            noeuds: reseau,
            nb_observations_total: nbObs,
            derniere_maj: new Date().toISOString(),
          }
          const { data: existant, error: selectionError } = await supabase
            .from('ia_bayes_network_state')
            .select('id')
            .eq('aerodrome_id', aerodromeId)
            .eq('bow_tie_domaine', domaine)
            .limit(1)
          if (selectionError) throw selectionError
          if (existant && existant.length > 0) {
            const { error: majError } = await supabase
              .from('ia_bayes_network_state')
              .update(etat)
              .eq('id', existant[0].id)
            if (majError) throw majError
          } else {
            const { error: insertionError } = await supabase
              .from('ia_bayes_network_state')
              .insert(etat)
            if (insertionError) throw insertionError
          }
          totalSaved++
        } catch (domError) {
          const message = domError instanceof Error ? domError.message : String(domError)
          console.error(`[rebuild-bayes-cpts] Erreur ${aerodrome.code_oaci}/${domaine}:`, domError)
          if (erreursDetails.length < 3) erreursDetails.push(`${aerodrome.code_oaci || aerodrome.id}/${domaine}: ${message}`)
          totalErrors++
        }
      }
    }

    try {
      await supabase.from('ia_training_logs').insert({
        type: 'rebuild-bayes-cpts',
        resume: { saved: totalSaved, errors: totalErrors },
      })
    } catch { /* journal best-effort */ }

    return NextResponse.json({
      message: 'Rebuild terminé',
      aerodromes: aerodromes.length,
      domaines: domaines.length,
      saved: totalSaved,
      errors: totalErrors,
      erreurs_details: erreursDetails,
    })
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 })
  }
}
