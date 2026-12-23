// components/modules/aerodromes/AerodromeDetail.tsx
// Modale « Voir » d'un aérodrome — inspirée des modales de consultation des
// phases de certification (FormShell + onglets Vue d'ensemble / Détails
// complets / Assistant AERORISQ, synthèse, repères et actions en pied).
'use client';

import React, { useMemo, useState, useEffect } from 'react';
import {
  Plane, Ruler, FileText, History, Eye,
  Edit3, X, Shield, Gauge, Brain, Sparkles, RefreshCw,
  QrCode, Download, LayoutDashboard,
} from 'lucide-react';
import {
  useAppStore,
  Aerodrome, Certification, Homologation, ScoreHistoryPoint
} from '@/lib/store';
import { riskAgent } from '@/lib/ia/agents/riskAgent';
import type { RiskAnalysisResult } from '@/lib/ia/agents/riskAgent';
import AdminInspecteurDashboard from './AdminInspecteurDashboard';
import { libelleNiveauEcart } from '@/lib/ecarts/niveauEcart';
import { OngletInfo, OngletRisque, OngletTechnique, OngletCertification, OngletSurveillances, OngletDocuments, OngletHistorique, OngletAerorisq } from './AerodromeDetailTabs';
import { FormShell, type FormTab } from '@/components/ui/FormShell';
import { formatDateCourte } from '@/lib/utils';
// Badges partagés (source unique — voir aerodromeBadges.tsx).
import {
  AerodromeStatutBadge,
  AerodromeTypeBadge,
  AerodromeTypeEntiteBadge,
  NiveauRisqueBadge,
} from './aerodromeBadges';

interface AerodromeDetailProps {
  aerodrome: Aerodrome;
  onClose: () => void;
  onEdit: () => void;
  userRole: string;
  open?: boolean;
  canEdit?: boolean;
  onExport?: () => void;
  onQr?: () => void;
}

// Helpers d'affichage unifiés dans ./aerodromeBadges.tsx (source unique) :
// getStatutBadge → AerodromeStatutBadge, getTypeBadge → AerodromeTypeBadge,
// getTypeEntiteBadge → AerodromeTypeEntiteBadge, getNiveauRisqueBadge →
// NiveauRisqueBadge (corrige aussi le crash sur niveau inattendu : l'ancien
// fallback variants['modere'] était undefined),
// Couleurs de risque → lib/risque/couleurs.ts, getTendanceIcon → TendanceIcon,
// SGS_LABELS/SGS_CLASSES/getSgsNiveau → SgsMaturiteBadge (échelle 0-100,
// libellé AGENTS.md getSgsMaturiteLabel).

// toDMS + MiniMap déplacés dans ./AerodromeDetailTabs.tsx (onglet Infos).

export default function AerodromeDetail({
  aerodrome, onClose, onEdit, userRole: userRoleProp,
  open = true, canEdit = true, onExport, onQr,
}: AerodromeDetailProps) {
  const user = useAppStore(s => s.user)
  const ecarts = useAppStore(s => s.ecarts)
  const surveillances = useAppStore(s => s.surveillances)
  const certifications = useAppStore(s => s.certifications)
  const homologations = useAppStore(s => s.homologations)
  const getProfilRisque = useAppStore(s => s.getProfilRisque)
  const setProfilRisque = useAppStore(s => s.setProfilRisque)
  const getHistoricalScoresForAerodrome = useAppStore(s => s.getHistoricalScoresForAerodrome);
  const utilisateurs = useAppStore(s => s.utilisateurs)
  const codesAcces = useAppStore(s => s.codesAcces)
  const setCurrentAerodrome = useAppStore(s => s.setCurrentAerodrome)
  const userRole = user?.role || userRoleProp

  // Informer le store du contexte aérodrome actuel (utilisé par l'assistant IA)
  useEffect(() => {
    setCurrentAerodrome(aerodrome)
    return () => setCurrentAerodrome(null)
  }, [aerodrome, setCurrentAerodrome])

  const profilRisque = getProfilRisque(aerodrome.id);
  const surveillancesAerodrome = useMemo(
    () => (surveillances || []).filter(s => s.aerodrome_id === aerodrome.id),
    [surveillances, aerodrome.id],
  );
  const ecartsCount = useMemo(
    () => (ecarts || []).filter(e => e.aerodrome_id === aerodrome.id && e.statut !== 'cloture').length,
    [ecarts, aerodrome.id],
  );
  const historiqueScoresAerodrome = getHistoricalScoresForAerodrome?.(aerodrome.id) || [];

  const dernieresSurveillances = useMemo(() => surveillancesAerodrome
    .filter(s => ['transmise', 'archivee', 'rapport_signe'].includes(s.statut) && s.date_fin && !Number.isNaN(new Date(s.date_fin).getTime()))
    .sort((a, b) => new Date(b.date_fin).getTime() - new Date(a.date_fin).getTime()), [surveillancesAerodrome])
  const derniereSurveillance = dernieresSurveillances[0] || null
  const prochaineSurveillance = useMemo(() => surveillancesAerodrome
    .filter(s => s.statut === 'planifiee' && s.date_debut && new Date(s.date_debut).getTime() >= Date.now())
    .sort((a, b) => new Date(a.date_debut).getTime() - new Date(b.date_debut).getTime())[0] || null,
    [surveillancesAerodrome])

  const personnelAerodrome = useMemo(() => {
    return (utilisateurs || []).filter(u => u.aerodrome_id === aerodrome.id && ['dg_operator', 'focal_operator', 'staff_operator'].includes(u.role))
  }, [utilisateurs, aerodrome.id])

  const codesActifsAerodrome = useMemo(() => {
    return (codesAcces || []).filter(c => c.aerodrome_id === aerodrome.id && c.statut === 'actif')
  }, [codesAcces, aerodrome.id])

  const [activeTab, setActiveTab] = useState('ensemble');
  const [detailTab, setDetailTab] = useState('info');
  const [iaAnalysis, setIaAnalysis] = useState<RiskAnalysisResult | null>(null);
  const [isLoadingIA, setIsLoadingIA] = useState(false);

  // Charger l'analyse IA (quantitative d'abord, narrative ensuite)
  useEffect(() => {
    let cancelled = false
    const loadIAnalysis = async () => {
      setIsLoadingIA(true);
      try {
        const analysis = await riskAgent.analyzeRisk({
          aerodromeId: aerodrome.id,
          includePredictions: true,
          includeBlackSwan: true,
          includeSuggestions: true
        }, {});
        if (!cancelled) {
          setIaAnalysis(analysis)
          setIsLoadingIA(false)
        }

        // Charger l'analyse narrative séparément (peut être lent — Ollama timeout 10s)
        try {
          const narrative = await riskAgent.getAIAnalysis(aerodrome.id, analysis)
          if (narrative && !cancelled) {
            setIaAnalysis(prev => prev ? { ...prev, aiAnalysis: narrative } : { ...analysis, aiAnalysis: narrative })
          }
        } catch {
          // Narrative non disponible — l'analyse quantitative reste affichée
        }
      } catch (error) {
        if (!cancelled) console.error('[AerodromeDetail] Erreur chargement IA:', error);
        if (!cancelled) setIsLoadingIA(false);
      }
    };
    loadIAnalysis();
    return () => { cancelled = true; };
  }, [aerodrome.id]);

  // Auto-initialisation du profil risque si absent (création hors formulaire ou erreur)
  useEffect(() => {
    if (profilRisque) return;
    (async () => {
      try {
        const { calculerProfilInitial, construireRefsFlotte } = await import('@/lib/risque/initialProfile');
        const etat = useAppStore.getState();
        const profil = calculerProfilInitial(
          aerodrome,
          construireRefsFlotte(etat.aerodromes || [], (etat.profilsRisque || {}) as Record<string, { c3?: number | null }>),
        );
        await setProfilRisque(aerodrome.id, profil.profil);
      } catch (err) {
        console.error('[AerodromeDetail] Échec init profil risque:', err);
      }
    })();
  }, [aerodrome.id, profilRisque, setProfilRisque, aerodrome]);

  // Données réelles depuis le store
  const realDocuments = useMemo(() => {
    const docs: Array<{ id: string; titre: string; type: string; date: string; uploader: string }> = [];
    certifications?.forEach((c: Certification) => {
      if (c.aerodrome_id === aerodrome.id) {
        docs.push({ id: c.id, titre: `Certificat Aérodrome ${c.reference}`, type: 'PDF', date: c.created_at, uploader: 'ANACIM' });
      }
    });
    homologations?.forEach((h: Homologation) => {
      if (h.aerodrome_id === aerodrome.id) {
        docs.push({ id: h.id, titre: `Décision Homologation ${h.reference}`, type: 'PDF', date: h.created_at, uploader: 'ANACIM' });
      }
    });
    surveillancesAerodrome.forEach(s => {
      docs.push({ id: s.id, titre: `Rapport Surveillance ${s.type}`, type: 'PDF', date: s.created_at, uploader: s.created_by || 'ANACIM' });
    });
    return docs;
  }, [aerodrome.id, certifications, homologations, surveillancesAerodrome]);

  const [survPage, setSurvPage] = useState(1)
  const [docPage, setDocPage] = useState(1)
  const TABLE_PAGE_SIZE = 10
  const paginatedSurv = useMemo(() => {
    const start = (survPage - 1) * TABLE_PAGE_SIZE
    return surveillancesAerodrome.slice(start, start + TABLE_PAGE_SIZE)
  }, [surveillancesAerodrome, survPage])
  const paginatedDocs = useMemo(() => {
    const start = (docPage - 1) * TABLE_PAGE_SIZE
    return realDocuments.slice(start, start + TABLE_PAGE_SIZE)
  }, [realDocuments, docPage])

  const realHistorique = useMemo(() => {
    const events: Array<{ id: string; date: string; action: string; utilisateur: string; details: string }> = [];
    surveillancesAerodrome.forEach(s => {
      events.push({ id: s.id, date: s.created_at, action: 'Surveillance', utilisateur: s.created_by || 'Système', details: `${s.type} - ${(s as { objectifs?: string }).objectifs?.substring(0, 50) || ''}...` });
    });
    ecarts.filter(e => e.aerodrome_id === aerodrome.id).forEach(e => {
      events.push({ id: e.id, date: e.created_at, action: `Écart ${libelleNiveauEcart(e)}`, utilisateur: 'Système', details: e.libelle?.substring(0, 50) || '' });
    });
    historiqueScoresAerodrome.forEach((h: ScoreHistoryPoint, idx: number) => {
      events.push({ id: `hist-${idx}`, date: h.date, action: 'Mise à jour score', utilisateur: 'Système', details: `Score: ${h.score}/100` });
    });
    return events.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 10);
  }, [aerodrome.id, surveillancesAerodrome, ecarts, historiqueScoresAerodrome]);

  // Synthèse déterministe de la fiche (comme la « Synthèse de la phase »).
  const synthese = useMemo(() => {
    const morceaux: string[] = []
    const nature = aerodrome.type_entite === 'helistation' ? 'une hélisation' : aerodrome.type_entite === 'mixte' ? 'un site mixte' : (aerodrome.type === 'international' ? 'un aérodrome international' : 'un aérodrome national')
    morceaux.push(`${aerodrome.nom} (${aerodrome.code_oaci}) est ${nature} situé dans la région de ${aerodrome.region || '—'}.`)
    if (profilRisque) {
      morceaux.push(`Le profil de risque affiche un score global de ${profilRisque.score_global}% (niveau ${profilRisque.niveau}).`)
    }
    morceaux.push(`${ecartsCount} écart${ecartsCount > 1 ? 's' : ''} actif${ecartsCount > 1 ? 's' : ''} et ${surveillancesAerodrome.length} surveillance${surveillancesAerodrome.length > 1 ? 's' : ''}.`)
    if (derniereSurveillance?.date_fin) {
      morceaux.push(`Dernière surveillance le ${formatDateCourte(derniereSurveillance.date_fin)}.`)
    }
    if (prochaineSurveillance?.date_debut) {
      morceaux.push(`Prochaine surveillance planifiée le ${formatDateCourte(prochaineSurveillance.date_debut)}.`)
    }
    const certifie = certifications?.some(c => c.aerodrome_id === aerodrome.id && c.statut_global === 'certifie')
    const homologue = homologations?.some(h => h.aerodrome_id === aerodrome.id && h.statut_global === 'homologue')
    if (certifie) morceaux.push('L’aérodrome est certifié.')
    else if (homologue) morceaux.push('L’aérodrome est homologué.')
    if (aerodrome.statut_sgs === 'non_applicable') morceaux.push('SGS non applicable.')
    return morceaux.join(' ')
  }, [aerodrome, profilRisque, ecartsCount, surveillancesAerodrome.length, derniereSurveillance, prochaineSurveillance, certifications, homologations])

  // Complétude de la fiche (barre de progression du FormShell).
  const completudeFiche = useMemo(() => {
    const checks = [
      Boolean(aerodrome.nom && aerodrome.code_oaci && aerodrome.region),
      Boolean(aerodrome.type && aerodrome.statut),
      Boolean(aerodrome.categorie_sslia),
      Boolean(typeof aerodrome.lat === 'number' && typeof aerodrome.lon === 'number'),
      Boolean(aerodrome.horaires),
      Boolean(aerodrome.piste_principale && aerodrome.piste_principale.longueur > 0),
      Boolean(aerodrome.aides_visuelles?.length),
      Boolean(aerodrome.exploitant_nom),
      Boolean(aerodrome.contacts?.length || personnelAerodrome.length),
      Boolean(profilRisque),
      Boolean(surveillancesAerodrome.length),
    ]
    const faits = checks.filter(Boolean).length
    return Math.round((faits / checks.length) * 100)
  }, [aerodrome, personnelAerodrome.length, profilRisque, surveillancesAerodrome.length])

  const tabs: FormTab[] = [
    { id: 'ensemble', label: "Vue d'ensemble", icon: LayoutDashboard },
    { id: 'details', label: 'Détails complets', icon: FileText },
    { id: 'ia', label: 'Assistant AERORISQ', icon: Brain },
  ]

  const detailTabs = [
    { id: 'info', label: 'Infos', icon: Eye },
    { id: 'risque', label: 'Profil Risque', icon: Gauge },
    { id: 'technique', label: 'Technique', icon: Ruler },
    { id: 'certification', label: 'Cert/Homo', icon: Shield },
    { id: 'surveillances', label: 'Surveillances', icon: Eye },
    { id: 'documents', label: 'Documents', icon: FileText },
    { id: 'historique', label: 'Historique', icon: History },
  ]

  const sousTitre = [
    aerodrome.type_entite === 'helistation' ? 'Hélisation' : aerodrome.type_entite === 'mixte' ? 'Site mixte' : (aerodrome.type === 'international' ? 'Aérodrome international' : 'Aérodrome national'),
    aerodrome.region,
  ].filter(Boolean).join(' · ')

  return (
    <FormShell
      open={open}
      onClose={onClose}
      title={`${aerodrome.code_oaci} — ${aerodrome.nom}`}
      subtitle={sousTitre}
      icon={Plane}
      size="5xl"
      tabs={tabs}
      activeTab={activeTab}
      onTabChange={setActiveTab}
      dataRole={userRole}
      progress={completudeFiche}
      footer={
        <div className="flex items-center justify-between gap-3 w-full flex-wrap">
          <span className="text-xs text-foreground/55 flex items-center gap-1.5">
            <RefreshCw className="w-3.5 h-3.5" /> Données mises à jour en direct
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {onQr && (
              <button type="button" className="btn btn-secondary gap-2" onClick={onQr}>
                <QrCode className="w-4 h-4" /> QR Code
              </button>
            )}
            {onExport && (
              <button type="button" className="btn btn-secondary gap-2" onClick={onExport}>
                <Download className="w-4 h-4" /> Fiche PDF
              </button>
            )}
            <button type="button" className="btn btn-secondary gap-2" onClick={onClose}>
              <X className="w-4 h-4" /> Fermer
            </button>
            {canEdit && (
              <button type="button" className="btn btn-primary gap-2" onClick={onEdit}>
                <Edit3 className="w-4 h-4" /> Modifier
              </button>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Contexte de l'infrastructure + badges */}
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="min-w-0">
            <p className="text-sm text-foreground font-medium break-words">{aerodrome.nom} ({aerodrome.code_oaci})</p>
            <p className="text-xs text-foreground/55">
              {sousTitre}{aerodrome.exploitant_nom ? ` · Exploitant : ${aerodrome.exploitant_nom}` : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <AerodromeTypeBadge type={aerodrome.type} typeEntite={aerodrome.type_entite} />
            <AerodromeTypeEntiteBadge typeEntite={aerodrome.type_entite} />
            <AerodromeStatutBadge statut={aerodrome.statut} />
            {profilRisque && <NiveauRisqueBadge niveau={profilRisque.niveau} score={profilRisque.score_global} />}
            {aerodrome.statut_sgs === 'non_applicable' && (
              <span className="badge neutral text-[11px]">SGS non applicable</span>
            )}
          </div>
        </div>

        {/* ── VUE D'ENSEMBLE ── */}
        {activeTab === 'ensemble' && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl border border-brand/20 bg-gradient-to-br from-brand-soft/10 to-transparent">
              <p className="text-xs font-semibold uppercase tracking-wide text-foreground/55 mb-1 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-brand" /> Synthèse de l&apos;aérodrome
              </p>
              <p className="text-sm text-foreground leading-relaxed">{synthese}</p>
            </div>

            <AdminInspecteurDashboard
              aerodrome={aerodrome}
              iaAnalysis={iaAnalysis}
              isLoadingIA={isLoadingIA}
            />
          </div>
        )}

        {/* ── DÉTAILS COMPLETS ── */}
        {activeTab === 'details' && (
          <div className="space-y-4">
            <div className="tabs overflow-x-auto">
              {detailTabs.map(tab => {
                const TabIcon = tab.icon
                return (
                  <button
                    key={tab.id}
                    type="button"
                    className={`tab py-2 px-4 whitespace-nowrap ${detailTab === tab.id ? 'border-b-2 border-brand text-brand font-semibold' : 'text-foreground/55'}`}
                    onClick={() => setDetailTab(tab.id)}
                  >
                    <TabIcon className="h-4 w-4 inline mr-2" />
                    {tab.label}
                  </button>
                )
              })}
            </div>

            {detailTab === 'info' && (
              <OngletInfo
                aerodrome={aerodrome}
                personnelAerodrome={personnelAerodrome}
                codesActifsAerodrome={codesActifsAerodrome}
                ecartsCount={ecartsCount}
                nbSurveillances={surveillancesAerodrome.length}
              />
            )}

            {detailTab === 'risque' && (
              <OngletRisque
                aerodrome={aerodrome}
                profilRisque={profilRisque}
                iaAnalysis={iaAnalysis}
                isLoadingIA={isLoadingIA}
              />
            )}

            {detailTab === 'technique' && (
              <OngletTechnique aerodrome={aerodrome} />
            )}

            {detailTab === 'certification' && (
              <OngletCertification aerodrome={aerodrome} />
            )}

            {detailTab === 'surveillances' && (
              <OngletSurveillances
                data={paginatedSurv}
                total={surveillancesAerodrome.length}
                page={survPage}
                onPageChange={setSurvPage}
                pageSize={TABLE_PAGE_SIZE}
                ecarts={ecarts}
              />
            )}

            {detailTab === 'documents' && (
              <OngletDocuments
                data={paginatedDocs}
                total={realDocuments.length}
                page={docPage}
                onPageChange={setDocPage}
                pageSize={TABLE_PAGE_SIZE}
              />
            )}

            {detailTab === 'historique' && (
              <OngletHistorique historique={realHistorique} />
            )}
          </div>
        )}

        {/* ── ASSISTANT AERORISQ ── */}
        {activeTab === 'ia' && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl border border-brand/20 bg-gradient-to-br from-brand-soft/10 to-transparent">
              <p className="text-xs font-semibold uppercase tracking-wide text-foreground/55 mb-1 flex items-center gap-1.5">
                <Brain className="w-3.5 h-3.5 text-brand" /> Assistant AERORISQ — analyse de l&apos;aérodrome
              </p>
              <p className="text-sm text-foreground leading-relaxed">
                Analyse IA contextualisée de {aerodrome.nom} ({aerodrome.code_oaci}) à partir des surveillances,
                écarts, événements et du profil de risque.
              </p>
            </div>
            <OngletAerorisq aerodromeId={aerodrome.id} />
          </div>
        )}
      </div>
    </FormShell>
  );
}
