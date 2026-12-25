// components/forms/KitDocForm.tsx
// Formulaire réel « Ajouter / Modifier un document » du Kit Inspecteur.
// Extraits de KitInspecteurModule pour alléger le module.

'use client'


import { AerorisqMark } from '@/components/ui/AerorisqMark'
import React, { useState, useRef, useEffect } from 'react'
import {
  X,
  ChevronDown,
  Check,
  FileText,
  Upload,
  Calendar,
  RefreshCw,
  Tag,
  Briefcase,
} from 'lucide-react'
import { FormShell, FormProgressContext } from '@/components/ui/FormShell'
import { Card } from '@/components/ui/card'
import { useFormProgress } from '@/hooks/useFormProgress'
import {
  TYPES_DOCUMENTS, TYPES_OACI, FORMATS_FICHIER, ETATS_DOCUMENT, DOMAINES,
} from '@/lib/kitOptions'
import type { KitDocument, TypeDocumentOACI, FormatDocument } from '@/lib/store'
import {
  classerElementCritiqueDocument,
  LIBELLES_ELEMENT_CRITIQUE_USOAP,
} from '@/lib/reglementaire/elementsCritiques'

export interface KitDocFormProps {
  showForm: boolean
  setShowForm: (v: boolean) => void
  resetForm: () => void
  selectedDocument: KitDocument | null
  isSubmitting: boolean
  handleSubmit: (e: React.FormEvent) => Promise<void>
  formData: any
  setFormData: any
  formErrors: Record<string, string>
  erreurUpload?: string | null
  onEffacerErreurUpload?: () => void
  userRole: string
  focusClass: string
  selectStyle: React.CSSProperties
  mode?: 'creation' | 'edition' | 'amendement'
  aerodromes?: Array<{ id: string; code_oaci?: string; nom?: string }>
}

export function KitDocForm({
  showForm, setShowForm, resetForm, selectedDocument, isSubmitting,
  handleSubmit, formData, setFormData, formErrors, erreurUpload, onEffacerErreurUpload,
  userRole, focusClass, selectStyle, mode = 'creation', aerodromes = [],
}: KitDocFormProps) {
  const [domDropdown, setDomDropdown] = useState(false);
  const domDropdownRef = useRef<HTMLDivElement>(null);
  const estAmendement = mode === 'amendement';

  const progress = useFormProgress(formData as Record<string, unknown>, estAmendement
    ? ['nom', 'motif_amendement', 'fichier', 'domaines']
    : ['nom', 'type_document_oaci', 'fichier', 'domaines', 'resume']);
  const setProgress = React.useContext(FormProgressContext);
  useEffect(() => { setProgress(progress) }, [progress, setProgress]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (domDropdownRef.current && !domDropdownRef.current.contains(e.target as Node)) {
        setDomDropdown(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  if (!showForm) return null;
  const elementCritique = classerElementCritiqueDocument({
    type_document: formData.type_document,
    type_document_oaci: formData.type_document_oaci,
    nom: formData.nom,
  });
  return (
    <FormShell
      open={showForm}
      onClose={() => { setShowForm(false); resetForm(); }}
      title={estAmendement
        ? 'Amender le document — Nouvelle version'
        : selectedDocument ? 'Modifier les métadonnées' : 'Ajouter un document'}
      icon={Briefcase}
      size="3xl"
      dataRole={userRole}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={() => { setShowForm(false); resetForm(); }}>
            Annuler
          </button>
          <button type="submit" form="kit-document-form" disabled={isSubmitting} className="btn btn-primary gap-2">
            {isSubmitting ? 'Sauvegarde...' : (estAmendement ? 'Remplacer et publier' : (selectedDocument ? 'Enregistrer' : 'Ajouter'))}
          </button>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-6" id="kit-document-form">
        {estAmendement && (
          <div className="rounded-xl border border-brand/20 bg-brand-soft/20 p-3 text-xs text-foreground space-y-1">
            <p className="font-semibold">Amendement / remplacement du document</p>
            <p className="text-muted-foreground">
              Le nouveau fichier et la nouvelle version remplacent le document en vigueur (l’ancien état reste dans l’historique).
              L’entrée du <strong>journal des mises à jour</strong> est créée automatiquement avec le motif obligatoire,
              pour la collecte de preuves <strong>USOAP CMA</strong>.
            </p>
            <p className="text-muted-foreground">
              Critère USOAP CMA calculé : <span className="font-medium text-foreground">{LIBELLES_ELEMENT_CRITIQUE_USOAP[elementCritique]}</span>
            </p>
            {selectedDocument && (
              <p className="text-muted-foreground">
                Version actuelle : <span className="font-medium text-foreground">{selectedDocument.version}</span>
                {selectedDocument.fichier_nom ? ` — fichier actuel : ${selectedDocument.fichier_nom}` : ''}
              </p>
            )}
          </div>
        )}
        <div className="form-grid grid-cols-2 gap-4">
          <div className="form-field col-span-2">
            <label className="filter-label">
              <FileText className="w-3 h-3 inline mr-1" />
              Nom du document *
            </label>
            <input aria-label="Ex: RAS 14 - Section 9.2"
              type="text"
              value={formData.nom}
              onChange={(e) => setFormData({...formData, nom: e.target.value})}
              aria-invalid={formErrors.nom ? true : undefined}
              aria-describedby={formErrors.nom ? 'kitdoc-nom-error' : undefined}
              placeholder="Ex: RAS 14 - Section 9.2"
              className={`form-input w-full ${focusClass} ${formErrors.nom ? 'border-danger' : ''}`}
            />
            {formErrors.nom && <span id="kitdoc-nom-error" className="field-error">{formErrors.nom}</span>}
          </div>

          <div className="form-field">
            <label className="filter-label">Catégorie *</label>
            <select aria-label="Catégorie"
              value={formData.type_document}
              onChange={(e) => setFormData({...formData, type_document: e.target.value})}
              className={`form-select w-full ${focusClass}`}
              style={selectStyle}
            >
              {TYPES_DOCUMENTS.filter(t => !(t as { retireCreation?: boolean }).retireCreation).map(t => (
                <option key={t.id} value={t.id}>{t.label}</option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <label className="filter-label">
              <AerorisqMark className="w-3 h-3 inline mr-1" />
              Type OACI / Référence
            </label>
            <select aria-label="Type OACI / Référence"
              value={formData.type_document_oaci}
              onChange={(e) => setFormData({...formData, type_document_oaci: e.target.value as TypeDocumentOACI | ''})}
              className={`form-select w-full ${focusClass}`}
              style={selectStyle}
            >
              <option value="">— Sélectionner (optionnel) —</option>
              {TYPES_OACI.map(t => (
                <option key={t.id} value={t.id}>{t.label}</option>
              ))}
            </select>
            <p className="field-description">Référence OACI du document (optionnel)</p>
          </div>

          <div className="form-field">
            <label className="filter-label">{estAmendement ? 'Nouvelle version *' : 'Version *'}</label>
            <input aria-label={estAmendement ? 'Nouvelle version' : 'v1.0'}
              type="text"
              value={formData.version}
              onChange={(e) => setFormData({...formData, version: e.target.value})}
              aria-invalid={formErrors.version ? true : undefined}
              aria-describedby={formErrors.version ? 'kitdoc-version-error' : undefined}
              placeholder="v1.0"
              className={`form-input w-full ${focusClass} ${formErrors.version ? 'border-danger' : ''}`}
            />
            {formErrors.version && <span id="kitdoc-version-error" className="field-error">{formErrors.version}</span>}
          </div>

          <div className="form-field">
            <label className="filter-label">Format</label>
            <select aria-label="Format"
              value={formData.format}
              onChange={(e) => setFormData({...formData, format: e.target.value as FormatDocument})}
              className={`form-select w-full ${focusClass}`}
              style={selectStyle}
            >
              {FORMATS_FICHIER.map(f => (
                <option key={f.id} value={f.id}>{f.label}</option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <label className="filter-label">
              <Calendar className="w-3 h-3 inline mr-1" />
              Date de révision *
            </label>
            <input aria-label="Date de révision"
              type="date"
              value={formData.date_revision}
              onChange={(e) => setFormData({...formData, date_revision: e.target.value})}
              className={`form-input w-full ${focusClass}`}
            />
          </div>

          <div className="form-field">
            <label className="filter-label">
              <RefreshCw className="w-3 h-3 inline mr-1" />
              État *
            </label>
            <select aria-label="État"
              value={formData.etat}
              onChange={(e) => setFormData({...formData, etat: e.target.value})}
              className={`form-select w-full ${focusClass}`}
              style={selectStyle}
            >
              {ETATS_DOCUMENT.map(e => (
                <option key={e.id} value={e.id}>{e.label}</option>
              ))}
            </select>
          </div>

          {estAmendement && (
            <>
              <div className="form-field col-span-2">
                <label className="filter-label">
                  <FileText className="w-3 h-3 inline mr-1" />
                  Motif de l’amendement *
                </label>
                <textarea
                  aria-label="Motif de l'amendement"
                  value={formData.motif_amendement}
                  onChange={(e) => setFormData({ ...formData, motif_amendement: e.target.value })}
                  aria-invalid={formErrors.motif_amendement ? true : undefined}
                  aria-describedby={formErrors.motif_amendement ? 'kitdoc-motif-error' : undefined}
                  placeholder="Ex. Intégration de l’amendement 14 de l’Annexe 14, Volume I, et mise à jour des dispositions associées."
                  rows={3}
                  className={`form-textarea w-full ${focusClass} ${formErrors.motif_amendement ? 'border-danger' : ''}`}
                />
                {formErrors.motif_amendement && <span id="kitdoc-motif-error" className="field-error">{formErrors.motif_amendement}</span>}
                <p className="field-description">Obligatoire — c’est l’objet de l’amendement inscrit au journal (historique CARAS / EC 2).</p>
              </div>

              <div className="form-field">
                <label className="filter-label">Origine (procédure CARAS)</label>
                <select
                  aria-label="Origine de l'amendement"
                  value={formData.origine_amendement}
                  onChange={(e) => setFormData({ ...formData, origine_amendement: e.target.value })}
                  className={`form-select w-full ${focusClass}`}
                  style={selectStyle}
                >
                  <option value="oaci_amendement">Amendement OACI adopté</option>
                  <option value="oaci_proposition">Proposition d’amendement OACI</option>
                  <option value="interne">Proposition interne ANACIM</option>
                  <option value="industrie">Proposition de l’industrie</option>
                  <option value="autre">Autre source</option>
                </select>
              </div>

              <div className="form-field">
                <label className="filter-label">N° d’amendement</label>
                <input
                  aria-label="Numéro d'amendement"
                  type="text"
                  value={formData.numero_amendement}
                  onChange={(e) => setFormData({ ...formData, numero_amendement: e.target.value })}
                  placeholder="Ex. 14"
                  className={`form-input w-full ${focusClass}`}
                />
              </div>

              <div className="form-field">
                <label className="filter-label">Référence / note</label>
                <input
                  aria-label="Référence ou note de l'amendement"
                  type="text"
                  value={formData.reference_amendement}
                  onChange={(e) => setFormData({ ...formData, reference_amendement: e.target.value })}
                  placeholder="Ex. Décision ANACIM / note de la direction"
                  className={`form-input w-full ${focusClass}`}
                />
              </div>

              <div className="form-field">
                <label className="filter-label">Date d’entrée en vigueur</label>
                <input
                  aria-label="Date d'entrée en vigueur"
                  type="date"
                  value={formData.date_entree_vigueur}
                  onChange={(e) => setFormData({ ...formData, date_entree_vigueur: e.target.value })}
                  className={`form-input w-full ${focusClass}`}
                />
              </div>

              <div className="form-field">
                <label className="filter-label">Date d’application</label>
                <input
                  aria-label="Date d'application"
                  type="date"
                  value={formData.date_application}
                  onChange={(e) => setFormData({ ...formData, date_application: e.target.value })}
                  className={`form-input w-full ${focusClass}`}
                />
              </div>

              <div className="form-field col-span-2">
                <label className="flex items-center gap-2 cursor-pointer text-sm">
                  <input
                    type="checkbox"
                    checked={!!formData.ccefod}
                    onChange={(e) => setFormData({ ...formData, ccefod: e.target.checked })}
                    className="form-checkbox"
                  />
                  Fichier CCEFOD renseigné / différences significatives identifiées (amendement OACI)
                </label>
              </div>

              <div className="form-field col-span-2">
                <label className="filter-label">Différences significatives / observations</label>
                <textarea
                  aria-label="Différences significatives"
                  value={formData.differences_significatives}
                  onChange={(e) => setFormData({ ...formData, differences_significatives: e.target.value })}
                  placeholder="Le cas échéant : différences notifiées à l’OACI, options retenues, références."
                  rows={2}
                  className={`form-textarea w-full ${focusClass}`}
                />
              </div>
            </>
          )}

          <div className="form-field col-span-2">
            <label className="filter-label">
              <Tag className="w-3 h-3 inline mr-1" />
              Domaines concernés *
            </label>
            <div ref={domDropdownRef} className="relative">
              <div
                role="button"
                tabIndex={0}
                aria-invalid={formErrors.domaines ? true : undefined}
                aria-describedby={formErrors.domaines ? 'kitdoc-domaines-error' : undefined}
                onClick={() => setDomDropdown(o => !o)}
                onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setDomDropdown(o => !o) } }}
                className={`w-full min-h-10 flex flex-wrap items-center gap-1.5 px-3 py-2 rounded-xl border border-border bg-background text-foreground cursor-pointer transition-all ${focusClass} ${formErrors.domaines ? 'border-danger' : ''} ${domDropdown ? 'ring-2 ring-brand border-transparent' : ''}`}
              >
                {formData.domaines.length === 0 ? (
                  <span className="text-muted-foreground text-sm">-- Sélectionner des domaines --</span>
                ) : (
                  formData.domaines.map((d: string) => (
                    <span key={d}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-brand-soft/60 text-brand"
                      title={DOMAINES.find(x => x.id === d)?.label || d}>
                      {d}
                      <button
                        type="button"
                        onClick={e => { e.stopPropagation(); setFormData({...formData, domaines: formData.domaines.filter((id: string) => id !== d)}) }}
                        className="hover:text-danger transition-colors"
                        aria-label={`Retirer ${d}`} title={`Retirer ${d}`}>
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))
                )}
                <ChevronDown className={`w-4 h-4 ml-auto shrink-0 text-muted-foreground transition-transform ${domDropdown ? 'rotate-180' : ''}`} />
              </div>

              {domDropdown && (
                <div className="absolute z-50 w-full mt-1 bg-background border border-border rounded-xl shadow-lg overflow-hidden">
                  <div className="max-h-60 overflow-y-auto">
                    {DOMAINES.map(d => {
                      const selected = formData.domaines.includes(d.id)
                      return (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => {
                            if (d.id === 'AGA') {
                              setFormData({...formData, domaines: selected ? [] : ['AGA']})
                            } else {
                              const next = selected
                                ? formData.domaines.filter((id: string) => id !== d.id && id !== 'AGA')
                                : [...formData.domaines.filter((id: string) => id !== 'AGA'), d.id]
                              setFormData({...formData, domaines: next})
                            }
                          }}
                          className={`w-full text-left px-3 py-2.5 text-sm flex items-center gap-2 transition-colors ${selected ? 'bg-brand-soft text-brand font-medium' : 'text-foreground hover:bg-brand-soft'}`}
                        >
                          <span className={`w-4 h-4 shrink-0 rounded border flex items-center justify-center transition-colors ${selected ? 'bg-brand border-brand text-brand-foreground' : 'border-border text-transparent'}`}>
                            <Check className="w-3 h-3" />
                          </span>
                          <span className="truncate">{d.label}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
            {formErrors.domaines && <span id="kitdoc-domaines-error" className="field-error">{formErrors.domaines}</span>}
            <p className="field-description mt-1">Cliquez pour ouvrir, cochez les domaines — les sélections s'affichent en étiquettes</p>
          </div>

          <div className="form-field col-span-2">
            <label className="filter-label">
              <Tag className="w-3 h-3 inline mr-1" />
              Mots-clés
            </label>
            <input aria-label="sgs, sécurité, inspection..."
              type="text"
              value={formData.mots_cles.join(', ')}
              onChange={(e) => setFormData({...formData, mots_cles: e.target.value.split(',').map((s: string) => s.trim()).filter(Boolean)})}
              placeholder="sgs, sécurité, inspection..."
              className={`form-input w-full ${focusClass}`}
            />
            <p className="field-description">Séparés par des virgules</p>
          </div>

          <div className="form-field col-span-2">
            <label className="filter-label">Résumé</label>
            <textarea aria-label="Description succincte du document..."
              value={formData.resume}
              onChange={(e) => setFormData({...formData, resume: e.target.value})}
              placeholder="Description succincte du document..."
              rows={3}
              className={`form-textarea w-full ${focusClass}`}
            />
          </div>

          <div className="form-field col-span-2">
            <label className="filter-label">
              <Upload className="w-3 h-3 inline mr-1" />
              {estAmendement ? 'Nouveau fichier (document complet mis à jour) *' : 'Fichier *'}
            </label>
            <div className="border-2 border-dashed border-border rounded-xl p-6 text-center hover:border-brand transition-colors">
              <input
                type="file"
                aria-invalid={formErrors.fichier ? true : undefined}
                aria-describedby={formErrors.fichier ? 'kitdoc-fichier-error' : undefined}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                  if (e.target.files && e.target.files[0]) {
                    onEffacerErreurUpload?.();
                    setFormData({...formData, fichier: e.target.files[0]});
                  }
                }}
                className="hidden"
                id="kit-fichier"
                accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx"
              />
              <label htmlFor="kit-fichier" className="cursor-pointer flex flex-col items-center gap-2">
                <Upload className="w-8 h-8 text-muted-foreground" />
                <span className="text-small text-muted-foreground">
                  {formData.fichier ? formData.fichier.name : (selectedDocument?.fichier_nom || 'Cliquez pour ajouter un fichier')}
                </span>
                <span className="text-xs text-muted-foreground">
                  {estAmendement
                    ? 'PDF, Word, Excel, PowerPoint (max 10 Mo) — remplace le fichier en vigueur'
                    : 'PDF, Word, Excel, PowerPoint (max 10 Mo)'}
                </span>
              </label>
            </div>
            {formErrors.fichier && <span id="kitdoc-fichier-error" className="field-error">{formErrors.fichier}</span>}
            {erreurUpload && (
              <div className="mt-2 rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-foreground" role="alert">
                <strong>Enregistrement impossible.</strong> {erreurUpload}
              </div>
            )}
          </div>

          <Card variant="glass" className="col-span-2" contentClassName="!p-0">
            <label className="flex items-center gap-3 p-3 cursor-pointer">
              <input
                type="checkbox"
                id="accessible_exploitant"
                checked={formData.accessible_exploitant}
                onChange={(e) => setFormData({...formData, accessible_exploitant: e.target.checked})}
                className="form-checkbox"
              />
              <span className="text-sm cursor-pointer">
                {estAmendement
                  ? 'Rendre le document et la mise à jour accessibles aux exploitants'
                  : 'Rendre accessible aux exploitants (visible dans leur portail)'}
              </span>
            </label>
          </Card>

          {estAmendement && (
            <div className="col-span-2 rounded-xl border border-border p-3 space-y-3">
              <p className="text-xs font-semibold text-foreground">Diffusion et suivi (optionnels)</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="text-xs text-muted-foreground">
                  Impact
                  <select
                    aria-label="Impact de l'amendement"
                    value={formData.impact}
                    onChange={(e) => setFormData({ ...formData, impact: e.target.value })}
                    className={`mt-1 form-select w-full ${focusClass}`}
                    style={selectStyle}
                  >
                    <option value="majeur">Majeur</option>
                    <option value="modere">Modéré</option>
                    <option value="mineur">Mineur</option>
                  </select>
                </label>
                <label className="text-xs text-muted-foreground">
                  Échéance de mise en conformité
                  <input
                    aria-label="Échéance de mise en conformité"
                    type="date"
                    value={formData.echeance}
                    onChange={(e) => setFormData({ ...formData, echeance: e.target.value })}
                    className={`mt-1 form-input w-full ${focusClass}`}
                  />
                </label>
              </div>

              {formData.accessible_exploitant && (
                <div className="rounded-lg border border-border p-2.5 space-y-2">
                  <p className="text-xs font-medium text-foreground">Diffusion aux exploitants</p>
                  <label className="flex items-center gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={!!formData.tous_aerodromes}
                      onChange={(e) => setFormData({ ...formData, tous_aerodromes: e.target.checked })}
                    />
                    Tous les exploitants ayant accès au document
                  </label>
                  {!formData.tous_aerodromes && (
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-1.5 max-h-40 overflow-y-auto">
                      {aerodromes.map(a => (
                        <label key={a.id} className="flex items-center gap-1.5 text-[11px]">
                          <input
                            type="checkbox"
                            checked={(formData.aerodrome_ids || []).includes(a.id)}
                            onChange={(e) => setFormData({
                              ...formData,
                              aerodrome_ids: e.target.checked
                                ? [...new Set([...(formData.aerodrome_ids || []), a.id])]
                                : (formData.aerodrome_ids || []).filter((id: string) => id !== a.id),
                            })}
                          />
                          {a.code_oaci} — {a.nom}
                        </label>
                      ))}
                    </div>
                  )}
                  {formErrors.aerodrome_ids && <span className="field-error">{formErrors.aerodrome_ids}</span>}
                </div>
              )}

              <div className="rounded-lg border border-border p-2.5 space-y-2">
                <label className="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={!!formData.formation_requise}
                    onChange={(e) => setFormData({ ...formData, formation_requise: e.target.checked })}
                  />
                  Formation requise sur les nouvelles exigences
                </label>
                {formData.formation_requise && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    <label className="text-xs text-muted-foreground md:col-span-2">
                      Titre de la formation *
                      <input
                        aria-label="Titre de la formation"
                        value={formData.formation_titre}
                        onChange={(e) => setFormData({ ...formData, formation_titre: e.target.value })}
                        className={`mt-1 form-input w-full ${focusClass}`}
                      />
                      {formErrors.formation_titre && <span className="field-error">{formErrors.formation_titre}</span>}
                    </label>
                    <label className="text-xs text-muted-foreground">
                      Durée (heures)
                      <input
                        aria-label="Durée de la formation en heures"
                        type="number"
                        min={1}
                        value={formData.formation_duree_heures}
                        onChange={(e) => setFormData({ ...formData, formation_duree_heures: e.target.value })}
                        className={`mt-1 form-input w-full ${focusClass}`}
                      />
                    </label>
                    <label className="text-xs text-muted-foreground md:col-span-2">
                      Description / objectifs
                      <textarea
                        aria-label="Description de la formation"
                        value={formData.formation_description}
                        onChange={(e) => setFormData({ ...formData, formation_description: e.target.value })}
                        rows={2}
                        className={`mt-1 form-textarea w-full ${focusClass}`}
                      />
                    </label>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </form>
    </FormShell>
  );
}

export default KitDocForm
