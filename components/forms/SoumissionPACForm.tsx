'use client';
import { formatDateCourte } from '@/lib/utils';

import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useAppStore } from '@/lib/store';
import { nomActeur } from '@/lib/acteurs';
import { refusAnterieurs } from '@/lib/historiqueRefus';
import { useEcartQuestionRefs } from '@/lib/useEcartQuestionRefs';
import { veillerSoumissionPAC } from '@/lib/ia/watchdogEvaluation';
import { Plus, Upload, X, Send, AlertCircle, Calendar, User, Building2, CalendarDays, HelpCircle } from 'lucide-react'
import { EcartNiveauBadge } from '@/components/ui/EcartNiveauBadge'
import { classeBadgeRisque, libelleNiveauRisque } from '@/lib/risque'

const focusClass = "focus:outline-none focus:shadow-[0_0_0_2px_var(--s-accent)] focus:border-transparent"
const labelClass = "text-xs font-semibold uppercase tracking-wide text-brand"

// Référence stable pour éviter qu'un sélecteur zustand ne retourne un nouveau
// tableau à chaque lecture (sinon `useSyncExternalStore` boucle : « Maximum
// update depth exceeded » à l'ouverture du formulaire PAC).
const EMPTY_HISTORIQUE: any[] = []

interface LignePAC {
  id: string;
  action: string;
  responsable: string;
  date_debut: string;
  date_fin: string;
}

interface SoumissionPACFormProps {
  ecartId: string;
  onSuccess: () => void;
  onCancel: () => void;
  userRole?: string;
  onSaveDraft?: (lignes: LignePAC[], fichiers: File[]) => void;
  initialLignes?: LignePAC[];
}

const NIVEAU_CONFIG = {
  critique: { label: libelleNiveauRisque('critique'), badgeClass: classeBadgeRisque('critique') },
  eleve:    { label: libelleNiveauRisque('eleve'),    badgeClass: classeBadgeRisque('eleve') },
  moyen:    { label: libelleNiveauRisque('moyen'),    badgeClass: classeBadgeRisque('moyen') },
  faible:   { label: libelleNiveauRisque('faible'),   badgeClass: classeBadgeRisque('faible') },
  tres_faible: { label: 'Très faible', badgeClass: classeBadgeRisque('faible') },
} as const;

export function SoumissionPACForm({
  ecartId, onSuccess, onCancel, userRole = 'focal_operator', onSaveDraft, initialLignes
}: SoumissionPACFormProps) {
  const ecarts = useAppStore(s => s.ecarts);
  const aerodromes = useAppStore(s => s.aerodromes);
  const utilisateurs = useAppStore(s => s.utilisateurs);
  const inspecteurs = useAppStore(s => s.inspecteurs);
  const chargerHistoriqueEcart = useAppStore(s => s.chargerHistoriqueEcart);
  const historique = useAppStore(s => s.historiqueEcarts[ecartId] ?? EMPTY_HISTORIQUE);
  const personnes = [...(utilisateurs || []), ...(inspecteurs || [])];

  // Refus précédents (tous postes) pour ne pas refaire les mêmes erreurs.
  useEffect(() => {
    chargerHistoriqueEcart(ecartId).catch(() => {});
  }, [ecartId, chargerHistoriqueEcart]);
  const soumettrePAC = useAppStore(s => s.soumettrePAC);
  const user = useAppStore(s => s.user);

  const ecart = ecarts.find(e => e.id === ecartId);
  const refusPrecedents = refusAnterieurs(historique, 'evaluation_pac', ecart?.evaluation_pac ? {
    decision: ecart.evaluation_pac.decision,
    date: ecart.evaluation_pac.evalue_le,
  } : null);
  const aerodrome = aerodromes.find(a => a.id === ecart?.aerodrome_id);
  const { refs: questionRefs } = useEcartQuestionRefs(ecart);

  const [lignes, setLignes] = useState<LignePAC[]>(
    initialLignes && initialLignes.length > 0
      ? initialLignes
      : [{ id: crypto.randomUUID(), action: '', responsable: '', date_debut: '', date_fin: '' }]
  );
  const [fichiers, setFichiers] = useState<File[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [showFeedback, setShowFeedback] = useState(false);

  const textareaRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});

  const niveauCfg = ecart ? NIVEAU_CONFIG[ecart.niveau_risque] : null;
  // Le domaine SGS n'a pas de contrainte réglementaire sur les délais :
  // pas de badge de niveau de risque ni d'alerte de soumission tardive,
  // seules les échéances proposées restent bornées par le délai prescrit par l'inspecteur.
  const isSgs = ecart?.domaine === 'SGS';

  const autoResize = (id: string) => {
    const el = textareaRefs.current[id];
    if (el) {
      el.style.height = 'auto';
      el.style.height = Math.min(el.scrollHeight, 200) + 'px';
    }
  };

  const today = new Date().toISOString().split('T')[0];
  const delaiPac = ecart?.delai_pac ? new Date(ecart.delai_pac).toISOString().split('T')[0] : null;
  const delaiReg = ecart?.delai_regularisation ? new Date(ecart.delai_regularisation).toISOString().split('T')[0] : null;
  // Délai de soumission du PAC (délai_pac) → information/soumission tardive
  const delaiSoumissionPasse = !!delaiPac && delaiPac < today;
  // Délai de régularisation (delai_regularisation) → borne des échéances proposées (date_fin)
  const delaiRegPasse = !!delaiReg && delaiReg < today;

  useEffect(() => {
    if (user?.nom && lignes.length === 1 && !lignes[0].responsable) {
      setLignes([{ ...lignes[0], responsable: user.nom }]);
    }
  }, [user?.nom]);

  const ajouterLigne = () => {
    setLignes([...lignes, { id: crypto.randomUUID(), action: '', responsable: user?.nom || '', date_debut: '', date_fin: '' }]);
  };

  const supprimerLigne = (id: string) => {
    if (lignes.length > 1) setLignes(lignes.filter(l => l.id !== id));
  };

  const updateLigne = (id: string, field: keyof LignePAC, value: string) => {
    setLignes(lignes.map(l => {
      if (l.id !== id) return l;
      const updated = { ...l, [field]: value };
      if (field === 'date_debut' && updated.date_fin && value > updated.date_fin) updated.date_fin = '';
      return updated;
    }));
    const newErrors = { ...errors };
    delete newErrors[`${id}_${field}`];
    if (field === 'date_debut') delete newErrors[`${id}_date_fin`];
    setErrors(newErrors);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) setFichiers([...fichiers, ...Array.from(e.target.files)]);
  };

  const getProgressionGlobale = () => {
    if (lignes.length === 0) return 0;
    const complete = lignes.filter(l => l.action.trim() && l.responsable.trim() && l.date_debut && l.date_fin).length;
    return Math.round((complete / lignes.length) * 100);
  };

  const validerFormulaire = (): boolean => {
    const newErrors: Record<string, string> = {};
    lignes.forEach((ligne) => {
      if (!ligne.action.trim()) newErrors[`${ligne.id}_action`] = 'Requis';
      if (!ligne.responsable.trim()) newErrors[`${ligne.id}_responsable`] = 'Requis';
      if (!ligne.date_debut) newErrors[`${ligne.id}_date_debut`] = 'Requis';
      else if (ligne.date_debut < today) newErrors[`${ligne.id}_date_debut`] = 'Doit être ≥ aujourd\'hui';
      if (!ligne.date_fin) newErrors[`${ligne.id}_date_fin`] = 'Requis';
      else {
        if (ligne.date_fin <= ligne.date_debut) newErrors[`${ligne.id}_date_fin`] = 'Doit être postérieure à la date de début';
        else if (delaiReg && !delaiRegPasse && ligne.date_fin > delaiReg) newErrors[`${ligne.id}_date_fin`] = `Ne doit pas dépasser le délai de régularisation (${delaiReg})`;
      }
    });
    setErrors(newErrors);
    const firstError = Object.keys(newErrors)[0];
    if (firstError) {
      const id = firstError.split('_')[0];
      document.querySelector(`[data-row="${id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validerFormulaire()) return;

    // Mode brouillon : sauvegarde locale sans transmission
    if (onSaveDraft) {
      onSaveDraft(lignes, fichiers);
      return;
    }

    // Mode transmission réelle
    setIsSubmitting(true);
    try {
      const fichiersUrls = fichiers.map(f => URL.createObjectURL(f));
      const lignesRemplies = lignes.filter(l => l.action.trim() || l.responsable.trim());
      if (lignesRemplies.length === 0) { alert('Ajoutez au moins une action corrective.'); setIsSubmitting(false); return; }
      await soumettrePAC(ecartId, {
        actions: lignesRemplies.map(l => ({ description: l.action, responsable: l.responsable, date_prevue: l.date_fin, date_debut: l.date_debut, livrables: [] })),
        observations: '', fichiers: fichiersUrls, soumis_par: user?.id || ''
      });
      setShowFeedback(true);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error('Erreur:', msg);
      alert(`Erreur :\n${msg}`);
    } finally { setIsSubmitting(false); }
  };

  const handleFeedback = () => { setShowFeedback(false); onSuccess(); };

  const progression = getProgressionGlobale();

  if (!ecart) {
    return (
      <div className="text-center py-8 text-muted-foreground">
        <AlertCircle className="w-12 h-12 mx-auto mb-4" />
        <p>Écart non trouvé</p>
        <button type="button" onClick={onCancel} className="btn btn-secondary mt-4">Fermer</button>
      </div>
    );
  }

  return (
    <div data-role={userRole} data-module="soumission-pac">
      <form onSubmit={handleSubmit} className="space-y-5">
        {/* HEADER */}
        <div className="flex items-start gap-4 p-4 rounded-lg border border-border bg-muted/20">
          <div className="p-2.5 rounded-lg bg-brand text-brand-foreground"><Send className="w-5 h-5" /></div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-1">
              <Building2 className="w-4 h-4 text-brand" />
              <h3 className="font-bold truncate">{aerodrome?.nom || 'Aérodrome'}</h3>
              {aerodrome?.code_oaci && <span className="code-oaci-badge">{aerodrome.code_oaci}</span>}
            </div>
            <p className="text-sm text-muted-foreground mb-2 whitespace-pre-wrap leading-relaxed">
              {ecart.reference} — {ecart.libelle}
            </p>
            {ecart.ref_reglementaire && (
              <div className="flex flex-wrap gap-1 mb-2">
                {ecart.ref_reglementaire.split(/[;,]|\bet\b/i).map(r => r.trim()).filter(Boolean).map((ref, i) => (
                  <span key={i} className="code-oaci-badge text-[11px]">{ref}</span>
                ))}
              </div>
            )}
            {questionRefs.length > 0 && (
              <div className="flex flex-wrap gap-1 mb-2">
                {questionRefs.map((ref, i) => (
                  <span key={i} className="code-oaci-badge text-[11px]">{ref}</span>
                ))}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
              <span className="flex items-center gap-1"><CalendarDays className="w-3 h-3" />Délais : PAC {ecart.delai_pac ? formatDateCourte(ecart.delai_pac) : '—'} · régularisation {ecart.delai_regularisation ? formatDateCourte(ecart.delai_regularisation) : '—'}</span>
              {ecart && <EcartNiveauBadge ecart={ecart} />}
              <span className={`px-2 py-0.5 rounded-full text-success-foreground font-semibold ${progression === 100 ? 'bg-success' : 'bg-warning'}`}>{progression}%</span>
            </div>
          </div>
        </div>

        {/* RETOUR INSPECTEUR (resoumission après refus/réserves : ne pas refaire les mêmes erreurs) */}
        {ecart.evaluation_pac?.decision && (
          <div className={`p-4 rounded-lg border ${ecart.evaluation_pac.decision === 'refuse' ? 'bg-danger/5 border-danger/30' : 'bg-warning/5 border-warning/30'}`}>
            <div className="flex items-center justify-between gap-2 mb-2">
              <p className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                <AlertCircle className={`w-4 h-4 ${ecart.evaluation_pac.decision === 'refuse' ? 'text-danger' : 'text-warning'}`} />
                Retour de l'inspecteur — {ecart.evaluation_pac.decision === 'accepte' ? 'accepté' : ecart.evaluation_pac.decision === 'reserve' ? 'avec réserves' : 'refusé'}
              </p>
              {typeof ecart.evaluation_pac.note_globale === 'number' && (
                <span className="badge neutral text-xs">Note : {ecart.evaluation_pac.note_globale}/4</span>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {([
                ['Pertinence', ecart.evaluation_pac.note_pertinence],
                ['Exhaustivité', ecart.evaluation_pac.note_exhaustivite],
                ['Précision', ecart.evaluation_pac.note_precision],
                ['Spécificité', ecart.evaluation_pac.note_specificite],
                ['Réalisme', ecart.evaluation_pac.note_realisme],
                ['Traçabilité', ecart.evaluation_pac.note_tracabilite],
                ['Cohérence', ecart.evaluation_pac.note_coherence],
              ] as Array<[string, unknown]>).filter(([, v]) => typeof v === 'number').map(([label, v]) => (
                <span key={label} className="text-[11px] px-2 py-0.5 rounded-full bg-background border border-border">
                  {label} : <strong>{v as number}</strong>
                </span>
              ))}
            </div>
            {ecart.evaluation_pac.commentaire_refus && (
              <p className="text-sm whitespace-pre-wrap bg-background/60 border border-border/60 rounded-lg p-2.5">{ecart.evaluation_pac.commentaire_refus}</p>
            )}
            <p className="text-[11px] text-muted-foreground mt-1.5 flex items-center gap-3">
              {ecart.evaluation_pac.evalue_par && <span className="flex items-center gap-1"><User className="w-3 h-3" />{nomActeur(ecart.evaluation_pac.evalue_par, personnes)}</span>}
              {ecart.evaluation_pac.evalue_le && <span className="flex items-center gap-1"><Calendar className="w-3 h-3" />{formatDateCourte(ecart.evaluation_pac.evalue_le)}</span>}
            </p>
          </div>
        )}

        {/* REFUS PRÉCÉDENTS (tous cycles, tous postes) */}
        {refusPrecedents.length > 0 && (
          <div className="p-3 rounded-lg border border-border bg-muted/20">
            <p className="text-xs font-semibold text-foreground mb-2">
              Refus précédents ({refusPrecedents.length}) — à ne pas reproduire
            </p>
            <div className="space-y-1.5 max-h-44 overflow-y-auto">
              {refusPrecedents.map(r => {
                const d = (r.details || {}) as any;
                return (
                  <div key={r.id} className="text-xs bg-background border border-border/60 rounded-lg p-2">
                    <p className="font-medium text-foreground">
                      {r.type === 'validation_preuves' ? 'Preuves' : 'PAC'} — {d.decision === 'reserve' ? 'avec réserves' : 'refusé'}
                      <span className="font-normal text-muted-foreground"> · {formatDateCourte(r.date)} · {nomActeur(r.acteur, personnes)}</span>
                    </p>
                    {typeof d.note_globale === 'number' && (
                      <p className="text-muted-foreground mt-0.5">Note : <strong className="text-foreground">{d.note_globale}</strong></p>
                    )}
                    {(d.commentaire_refus || d.commentaire) && (
                      <p className="mt-0.5 whitespace-pre-wrap">{d.commentaire_refus || d.commentaire}</p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ALERTE DÉLAI DE SOUMISSION DÉPASSÉ */}
        {delaiSoumissionPasse && !isSgs && (
          <div className="alert alert-warning text-sm flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            Le délai de soumission du PAC était fixé au {delaiPac}. Il est dépassé — la soumission tardive reste possible mais sera signalée comme retard.
          </div>
        )}

        {/* PROGRESS BAR */}
        <div className="progress h-2.5">
          <div className="progress-bar transition-all duration-500" style={{
            width: `${progression}%`,
            backgroundColor: progression === 100 ? 'var(--color-success)' : progression >= 50 ? 'var(--color-warning)' : 'var(--color-danger)',
          }} />
        </div>

        {/* ACTIONS CORRECTIVES */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className={labelClass}>Actions correctives ({lignes.length})</span>
            <button type="button" onClick={ajouterLigne} className="btn btn-secondary btn-sm gap-1">
              <Plus className="w-3 h-3" />Ajouter
            </button>
          </div>

          <div className="space-y-2">
            {lignes.map((ligne, index) => {
              const rowNum = index + 1;
              const isComplete = !!(ligne.action.trim() && ligne.responsable.trim() && ligne.date_debut && ligne.date_fin);
              const hasError = !!(errors[`${ligne.id}_action`] || errors[`${ligne.id}_responsable`] || errors[`${ligne.id}_date_debut`] || errors[`${ligne.id}_date_fin`]);
              const actionChars = ligne.action.length;
              return (
                <div key={ligne.id} data-row={ligne.id} className="border border-border rounded-lg">
                  {/* EN-TÊTE */}
                  <div className="flex items-center justify-between px-3 py-2 border-b border-border bg-muted/10">
                    <div className="flex items-center gap-2">
                      <span className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-white text-[11px] font-bold ${
                        hasError ? 'bg-danger' : isComplete ? 'bg-success' : 'bg-brand'
                      }`}>
                        {rowNum}
                      </span>
                      <span className="text-xs font-semibold">Action corrective #{rowNum}</span>
                      {isComplete && !hasError && (
                        <span className="text-[11px] text-success">✓ Complète</span>
                      )}
                      {hasError && (
                        <span className="text-[11px] text-danger">Champs requis</span>
                      )}
                    </div>
                    {lignes.length > 1 && (
                      <button type="button" onClick={() => supprimerLigne(ligne.id)}
                        className="text-xs text-muted-foreground flex items-center gap-1"
                        title="Supprimer cette action">
                        Supprimer
                      </button>
                    )}
                  </div>

                  {/* CORPS */}
                  <div className="p-3 space-y-3">
                    {/* TEXTAREA PLEINE LARGEUR */}
                    <div>
                      <label className={labelClass}>Description de l'action</label>
                      <div className="relative mt-1">
                        <textarea aria-label="Décrivez l'action corrective..." ref={el => { textareaRefs.current[ligne.id] = el; }}
                          value={ligne.action} onChange={e => { updateLigne(ligne.id, 'action', e.target.value); autoResize(ligne.id); }}
                          aria-invalid={errors[`${ligne.id}_action`] ? true : undefined}
                          aria-describedby={errors[`${ligne.id}_action`] ? `pac-${ligne.id}-action-error` : undefined}
                          placeholder="Décrivez l'action corrective..."
                          rows={3}
                          className={`form-textarea w-full resize-none text-sm pr-10 ${focusClass} ${errors[`${ligne.id}_action`] ? 'border-danger' : ''}`} />
                        {ligne.action && (
                          <span className={`absolute bottom-2.5 right-2.5 text-[11px] font-mono ${actionChars >= 20 ? 'text-success' : 'text-muted-foreground'}`}>
                            {actionChars}
                          </span>
                        )}
                      </div>
                      {errors[`${ligne.id}_action`] && <p id={`pac-${ligne.id}-action-error`} className="field-error text-xs mt-1">{errors[`${ligne.id}_action`]}</p>}
                    </div>

                    {/* GRILLE 3 COLONNES : RESPONSABLE + DATES */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className={labelClass}>Responsable</label>
                        <div className="relative mt-1">
                          <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                          <input aria-label="Responsable" type="text" value={ligne.responsable}
                            onChange={e => updateLigne(ligne.id, 'responsable', e.target.value)}
                            aria-invalid={errors[`${ligne.id}_responsable`] ? true : undefined}
                            aria-describedby={errors[`${ligne.id}_responsable`] ? `pac-${ligne.id}-responsable-error` : undefined}
                            placeholder="Responsable"
                            className={`form-input text-sm pl-9 w-full ${focusClass} ${errors[`${ligne.id}_responsable`] ? 'border-danger' : ''}`} />
                        </div>
                        {errors[`${ligne.id}_responsable`] && <p id={`pac-${ligne.id}-responsable-error`} className="field-error text-xs mt-0.5">{errors[`${ligne.id}_responsable`]}</p>}
                      </div>
                      <div>
                        <label className={labelClass}>Date début</label>
                        <div className="relative mt-1">
                          <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                          <input aria-label="Date début" type="date" value={ligne.date_debut}
                            onChange={e => updateLigne(ligne.id, 'date_debut', e.target.value)}
                            aria-invalid={errors[`${ligne.id}_date_debut`] ? true : undefined}
                            aria-describedby={errors[`${ligne.id}_date_debut`] ? `pac-${ligne.id}-date-debut-error` : undefined}
                            min={today}
                            className={`form-input text-sm pl-9 w-full ${focusClass} ${errors[`${ligne.id}_date_debut`] ? 'border-danger' : ''}`} />
                        </div>
                        {errors[`${ligne.id}_date_debut`] && <p id={`pac-${ligne.id}-date-debut-error`} className="field-error text-xs mt-0.5">{errors[`${ligne.id}_date_debut`]}</p>}
                      </div>
                      <div>
                        <label className={labelClass}>Date fin</label>
                        <div className="relative mt-1">
                          <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                          <input aria-label="Date fin" type="date" value={ligne.date_fin}
                            onChange={e => updateLigne(ligne.id, 'date_fin', e.target.value)}
                            aria-invalid={errors[`${ligne.id}_date_fin`] ? true : undefined}
                            aria-describedby={
                              errors[`${ligne.id}_date_fin`]
                                ? `pac-${ligne.id}-date-fin-error`
                                : (delaiReg && !delaiRegPasse && ligne.date_fin && ligne.date_fin > delaiReg
                                  ? `pac-${ligne.id}-date-fin-delai-error`
                                  : undefined)
                            }
                            min={ligne.date_debut ? new Date(new Date(ligne.date_debut).getTime() + 86400000).toISOString().split('T')[0] : undefined}
                            max={!delaiRegPasse ? delaiReg || undefined : undefined}
                            className={`form-input text-sm pl-9 w-full ${focusClass} ${errors[`${ligne.id}_date_fin`] ? 'border-danger' : ''}`} />
                        </div>
                        {errors[`${ligne.id}_date_fin`] && <p id={`pac-${ligne.id}-date-fin-error`} className="field-error text-xs mt-0.5">{errors[`${ligne.id}_date_fin`]}</p>}
                        {delaiRegPasse && !errors[`${ligne.id}_date_fin`] && ligne.date_fin && (
                          <p className="text-xs text-warning mt-1">⚠️ Le délai de régularisation ({delaiReg}) est dépassé — ce PAC sera traité comme un retard.</p>
                        )}
                        {delaiReg && !delaiRegPasse && !errors[`${ligne.id}_date_fin`] && ligne.date_fin && ligne.date_fin > delaiReg && (
                          <p id={`pac-${ligne.id}-date-fin-delai-error`} className="field-error text-xs mt-0.5">⚠️ Dépasse le délai de régularisation ({delaiReg})</p>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <button type="button" onClick={ajouterLigne}
            className="w-full py-2 border border-dashed border-border rounded text-sm text-muted-foreground flex items-center justify-center gap-1">
            <Plus className="w-3.5 h-3.5" />Ajouter une action
          </button>
        </div>

        {/* FICHIERS */}
        <div className="border border-dashed border-border rounded-lg p-4">
          <input type="file" multiple onChange={handleFileUpload} className="hidden" id="pac-files" accept=".pdf,.doc,.docx,.jpg,.jpeg,.png" />
          <label htmlFor="pac-files" className="cursor-pointer flex flex-col items-center gap-1 text-sm text-muted-foreground">
            <Upload className="w-6 h-6" />
            <span>Pièces jointes <span className="text-xs opacity-60">(optionnel)</span></span>
          </label>
          {fichiers.length > 0 && (
            <div className="mt-3 space-y-1">
              {fichiers.map((file, idx) => (
                <div key={idx} className="flex items-center justify-between text-sm py-1.5 px-2 rounded bg-muted/20">
                  <span className="truncate">{file.name} ({(file.size / 1024).toFixed(0)} Ko)</span>
                  <button type="button" onClick={() => setFichiers(fichiers.filter((_, i) => i !== idx))} className="text-muted-foreground"><X className="w-3.5 h-3.5" /></button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Second regard AERORISQ : plan hors-sujet / famélique / vague (non bloquant) */}
        {(() => {
          if (!ecart) return null;
          const alertes = veillerSoumissionPAC({
            libelleEcart: ecart.libelle || '',
            domaine: (ecart as { domaine?: string }).domaine,
            niveauRisque: ecart.niveau_risque || '',
            actions: lignes.map(l => ({ description: l.action, responsable: l.responsable, date_prevue: l.date_fin })),
          });
          if (alertes.length === 0) return null;
          return (
            <div className="rounded-xl border border-warning/30 bg-warning/5 p-2.5 space-y-1">
              <p className="text-xs font-semibold">Second regard AERORISQ — avant envoi :</p>
              {alertes.map((a, i) => (
                <div key={i} className="flex items-start gap-1.5">
                  <AlertCircle className={`w-3 h-3 mt-0.5 flex-shrink-0 ${a.niveau === 'warning' ? 'text-warning' : 'text-brand'}`} />
                  <span className="text-[11px] text-foreground"><strong>{a.titre}.</strong> {a.detail}</span>
                </div>
              ))}
            </div>
          );
        })()}

        {/* ALERTE */}
        {progression < 100 && lignes.some(l => l.action.trim() || l.responsable.trim() || l.date_debut || l.date_fin) && (
          <div className="alert alert-warning text-sm flex items-center gap-2">
            <AlertCircle className="w-4 h-4" />Complétez ou supprimez les actions incomplètes.
          </div>
        )}

        <hr className="border-border" />

        {/* FOOTER */}
        <div className="flex justify-end gap-3">
          <button type="button" onClick={onCancel} disabled={isSubmitting} className="btn btn-secondary">{onSaveDraft ? 'Fermer' : 'Annuler'}</button>
          <button type="submit" disabled={isSubmitting || progression < 100} className="btn btn-primary">
            {isSubmitting ? 'Envoi...' : onSaveDraft ? 'Enregistrer le brouillon' : 'Soumettre le PAC'}
          </button>
        </div>
      </form>

      {/* FEEDBACK MODAL */}
      {showFeedback && typeof window !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[10001] flex items-center justify-center p-4 bg-black/50">
          <div className="bg-background rounded-2xl max-w-md w-full border-t-4 border-t-brand">
            <div className="modal-header">
              <div className="modal-title flex items-center gap-2">
                <HelpCircle className="w-5 h-5 text-brand" />Votre avis nous intéresse
              </div>
              <button className="modal-close" onClick={() => { setShowFeedback(false); onSuccess(); }}><X className="w-4 h-4" /></button>
            </div>
            <div className="modal-body p-5 space-y-4">
              <p className="text-sm">Le formulaire PAC vous a-t-il été utile ?</p>
              <div className="flex gap-3">
                <button onClick={handleFeedback} className="btn btn-success flex-1">Oui</button>
                <button onClick={handleFeedback} className="btn btn-warning flex-1">Peu</button>
                <button onClick={handleFeedback} className="btn btn-danger flex-1">Non</button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
