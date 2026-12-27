// components/modules/surveillance/PresenceSheet.tsx
'use client';


import { AerorisqMark } from '@/components/ui/AerorisqMark'
import React, { useState, useEffect, useCallback } from 'react';
import { Users, UserPlus, Trash2, CheckCircle2, Download, Printer, Signature, Loader2 } from 'lucide-react'
import { Card } from '@/components/ui/card';
import { confirmDialog } from '@/lib/confirmDialog';
import { createPortal } from 'react-dom';
import { SignaturePadWithColor } from '@/components/modules/signatures/SignaturePadWithColor';
import { useOptimizedStore } from '@/lib/performance/globalOptimizer';
import { useAppStore } from '@/lib/store';
import { assistantAgent } from '@/lib/ia/agents/assistantAgent';

export interface PresenceEntry {
  id: string;
  surveillanceId: string;
  prenom_nom: string;
  structure: string;
  fonction: string;
  telephone: string;
  email: string;
  signature_url: string;
  signature_date: string;
  heure_arrivee?: string;
  heure_depart?: string;
  observations?: string;
  ordre: number;
}

const focusClass = "focus:outline-none focus:shadow-[0_0_0_2px_var(--s-accent)] focus:border-transparent transition-all";

// Conversion locale (surveillanceId) → store (surveillance_id) pour le slice fichesPresence
const toStoreEntry = (e: PresenceEntry): import('@/lib/store').PresenceEntry => ({
  id: e.id,
  surveillance_id: e.surveillanceId,
  prenom_nom: e.prenom_nom,
  structure: (e.structure as 'ANACIM' | 'EXPLOITANT' | 'AUTRE') || 'AUTRE',
  fonction: e.fonction,
  telephone: e.telephone,
  email: e.email,
  signature_url: e.signature_url,
  signature_date: e.signature_date,
  heure_arrivee: e.heure_arrivee,
  heure_depart: e.heure_depart,
  observations: e.observations,
  ordre: e.ordre,
});

// Conversion store → locale pour le rendu
const fromStoreEntry = (e: import('@/lib/store').PresenceEntry): PresenceEntry => ({
  id: e.id,
  surveillanceId: e.surveillance_id,
  prenom_nom: e.prenom_nom,
  structure: e.structure,
  fonction: e.fonction,
  telephone: e.telephone,
  email: e.email,
  signature_url: e.signature_url,
  signature_date: e.signature_date,
  heure_arrivee: e.heure_arrivee,
  heure_depart: e.heure_depart,
  observations: e.observations,
  ordre: e.ordre,
});

export interface PresenceSheetProps {
  surveillanceId: string;
  entries?: PresenceEntry[];
  onEntriesChange?: (entries: PresenceEntry[]) => void;
  onSignatureSave?: (entryId: string, signatureUrl: string) => void;
  readOnly?: boolean;
  isSigned?: boolean;
  userRole?: string;
}

export function PresenceSheet({
  surveillanceId,
  entries: externalEntries,
  onEntriesChange,
  onSignatureSave,
  readOnly = false,
  isSigned = false,
  userRole = 'inspector',
}: PresenceSheetProps) {
  const user = useOptimizedStore(s => s.user);
  const addNotification = useAppStore(s => s.addNotification);

  const [entries, setEntries] = useState<PresenceEntry[]>([]);
  const [signingId, setSigningId] = useState<string | null>(null);
  const [iaSuggestion, setIaSuggestion] = useState<string | null>(null);
  const [isIaLoading, setIsIaLoading] = useState(false);

  // Persiste les fiches de la surveillance dans le slice fichesPresence du store
  // (source de vérité lue par les annexes du rapport via getFichesBySurveillance).
  const persistToStore = useCallback((newEntries: PresenceEntry[]) => {
    const { fichesPresence, setFichesPresence } = useAppStore.getState();
    setFichesPresence([
      ...fichesPresence.filter(f => f.surveillance_id !== surveillanceId),
      ...newEntries.map(toStoreEntry),
    ]);
  }, [surveillanceId]);

  useEffect(() => {
    if (externalEntries && externalEntries.length > 0) {
      setEntries(externalEntries);
    } else {
      const stored = useAppStore.getState().getFichesBySurveillance(surveillanceId);
      setEntries(stored.map(fromStoreEntry));
    }
  }, [externalEntries, surveillanceId]);

  const currentSurveillance = useOptimizedStore(s => s.surveillances.find(sv => sv.id === surveillanceId));

  const getIaSuggestion = async () => {
    setIsIaLoading(true);
    try {
      const result = await assistantAgent.chat({
        message: 'Suggère une liste type de participants pour une surveillance sur un aérodrome',
        contexte: {
          module: 'presence',
          aerodromeId: currentSurveillance?.aerodrome_id,
          surveillanceId,
        },
        userRole,
      });
      setIaSuggestion(result.message);
      setTimeout(() => setIaSuggestion(null), 8000);
    } catch { /* silent */ } finally { setIsIaLoading(false); }
  };

  const handleUpdateEntry = (updatedEntry: PresenceEntry) => {
    const newEntries = entries.map(e => e.id === updatedEntry.id ? updatedEntry : e);
    setEntries(newEntries);
    persistToStore(newEntries);
    onEntriesChange?.(newEntries);
  };

  const handleAddRow = () => {
    const newEntry: PresenceEntry = {
      id: `pres-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
      surveillanceId,
      prenom_nom: '', structure: '', fonction: '', telephone: '', email: '',
      signature_url: '', signature_date: '', ordre: entries.length + 1,
    };
    const newEntries = [...entries, newEntry];
    setEntries(newEntries);
    persistToStore(newEntries);
    onEntriesChange?.(newEntries);
  };

  const handleDeleteEntry = async (id: string) => {
    const entry = entries.find(e => e.id === id);
    if (entry && await confirmDialog({
      title: 'Supprimer le participant',
      message: `Supprimer ${entry.prenom_nom || 'ce participant'} ?`,
      confirmLabel: 'Supprimer',
    })) {
      const newEntries = entries.filter(e => e.id !== id);
      setEntries(newEntries);
      persistToStore(newEntries);
      onEntriesChange?.(newEntries);
    }
  };

  const handleExportPDF = async () => {
    addNotification({ user_id: user?.id || '', type: 'info' as const, title: 'Export PDF', message: 'Génération du PDF…', canal: 'in_app' as const });
    try {
      const {
        rendreRapportPdf,
        compacterGraphiques,
        construireSectionGraphiques,
        construireSectionAnalyseApprofondie,
        graphiqueAnneau,
        graphiqueBarres,
      } = await import('@/lib/documents/rapports');
      const { downloadBlob } = await import('@/lib/pdfGenerator');
      const signes = entries.filter(e => e.signature_url).length;
      const nonSignes = entries.length - signes;
      const titreSurv = currentSurveillance ? currentSurveillance.type.replace(/_/g, ' ') : 'surveillance';
      const parStructure = (() => {
        const map = new Map<string, number>();
        for (const e of entries) {
          const cle = e.structure || 'Non précisée';
          map.set(cle, (map.get(cle) || 0) + 1);
        }
        return [...map.entries()].map(([libelle, valeur]) => ({ libelle, valeur })).sort((a, b) => b.valeur - a.valeur);
      })();
      const graphiquesPresence = compacterGraphiques([
        entries.length > 0
          ? graphiqueAnneau(
              'État de signature de la fiche de présence',
              [
                { libelle: 'Signé', valeur: signes, ton: 'success' as const },
                { libelle: 'Non signé', valeur: nonSignes, ton: 'warning' as const },
              ].filter(x => x.valeur > 0).map(x => ({
                libelle: x.libelle,
                valeur: x.valeur,
                affichage: `${x.valeur} (${Math.round((x.valeur / Math.max(1, entries.length)) * 100)} %)`,
                ton: x.ton,
              })),
              {
                centre: { valeur: String(entries.length), libelle: 'Participants' },
                max: entries.length,
                note: 'Source : fiche de présence de la surveillance.',
              },
            )
          : null,
        parStructure.length > 0
          ? graphiqueBarres(
              'Participants par structure',
              parStructure.map(x => ({
                libelle: x.libelle,
                valeur: x.valeur,
                affichage: `${x.valeur} participant(s)`,
                ton: 'info' as const,
              })),
              { note: 'Source : fiche de présence de la surveillance.' },
            )
          : null,
      ], 2);
      const sectionGraphiquesPresence = construireSectionGraphiques(
        graphiquesPresence,
        `Cette section présente ${graphiquesPresence.length} graphique(s) décrivant la fiche de présence : répartition des ${entries.length} participant(s) entre signatures obtenues (${signes}) et signatures manquantes (${nonSignes}), puis répartition par structure d’appartenance. Les valeurs portent uniquement sur les participants enregistrés dans la fiche.`,
      );
      const sectionAnalysePresence = construireSectionAnalyseApprofondie({
        tendances: [
          `La fiche de présence de la surveillance${currentSurveillance ? ` de type ${titreSurv}` : ''} recense ${entries.length} participant(s), dont ${signes} ont signé (${entries.length > 0 ? Math.round((signes / entries.length) * 100) : 0} %). ${parStructure.length > 0 ? `Les participants se répartissent sur ${parStructure.length} structure(s), la plus représentée étant ${parStructure[0].libelle} (${parStructure[0].valeur}).` : ''}`,
        ],
        vigilances: [
          ...(nonSignes > 0 ? [`${nonSignes} participant(s) n’ont pas signé la fiche : recueillir les signatures manquantes avant archivage.`] : []),
          ...(entries.length === 0 ? ['Aucun participant n’est enregistré sur la fiche de présence : compléter la liste avant diffusion.'] : []),
          'La fiche reflète les présences et signatures enregistrées au moment de l’export.',
        ],
        orientations: [
          ...(nonSignes > 0 ? ['Relancer les participants non signataires et conserver les preuves de présence.'] : []),
          'Archiver la fiche signée avec le rapport de surveillance de la mission.',
        ],
      });
      const rapport = {
        meta: {
          titre: 'FICHE DE PRÉSENCE',
          sousTitre: currentSurveillance ? `${titreSurv.toUpperCase()}` : 'Surveillance',
          reference: `PRESENCE-${surveillanceId.slice(0, 8).toUpperCase()}`,
          date: new Date().toLocaleDateString('fr-FR'),
          module: 'Surveillance',
          confidentialite: 'Document confidentiel — diffusion restreinte',
        },
        resume: [
          {
            type: 'paragraphe' as const,
            texte: `Cette fiche de présence recense les ${entries.length} participant(s) à la surveillance${currentSurveillance ? ` de type ${titreSurv}` : ''} du ${new Date().toLocaleDateString('fr-FR')}. ${signes} participant(s) ont signé la feuille de présence.`,
          },
          {
            type: 'kpis' as const,
            items: [
              { valeur: String(entries.length), libelle: 'Participants', ton: 'primary' as const },
              { valeur: String(signes), libelle: 'Signatures', ton: 'success' as const },
              { valeur: String(entries.length - signes), libelle: 'Non signés', ton: 'warning' as const },
            ],
          },
        ],
        sections: [
          {
            titre: 'Liste des participants',
            blocs: [
              {
                type: 'paragraphe' as const,
                texte: `Le tableau ci-dessous liste les participants par ordre d'inscription, avec leur structure, leur fonction et leur état de signature. Il permet de vérifier la couverture des parties prenantes de la mission.`,
              },
              {
                type: 'tableau' as const,
                entetes: ['Nom complet', 'Structure', 'Fonction', 'Téléphone', 'Email', 'Signature'],
                lignes: [...entries].sort((a, b) => a.ordre - b.ordre).map(e => [
                  e.prenom_nom || '—',
                  e.structure || '—',
                  e.fonction || '—',
                  e.telephone || '—',
                  e.email || '—',
                  e.signature_url ? 'Signé' : 'Non signé',
                ]),
              },
            ],
          },
          ...(sectionGraphiquesPresence ? [sectionGraphiquesPresence] : []),
          ...(sectionAnalysePresence ? [sectionAnalysePresence] : []),
        ],
        annexes: [],
      };
      const blob = await rendreRapportPdf(rapport);
      downloadBlob(blob, `Fiche_presence_${surveillanceId.slice(0, 8)}.pdf`);
      addNotification({ user_id: user?.id || '', type: 'success' as const, title: 'PDF généré', message: 'La fiche de présence a été exportée', canal: 'in_app' as const });
    } catch {
      addNotification({ user_id: user?.id || '', type: 'danger' as const, title: 'Export impossible', message: 'Impossible de générer le PDF', canal: 'in_app' as const });
    }
  };
  const handlePrint = () => window.print();

  const stats = {
    total: entries.length,
    signes: entries.filter(e => e.signature_url).length,
    anacim: entries.filter(e => e.structure === 'ANACIM').length,
    exploitant: entries.filter(e => e.structure === 'EXPLOITANT').length,
  };

  if (isSigned) {
    return (
      <Card variant="level" levelColor="success" className="bg-success/10 text-center">
        <CheckCircle2 className="h-12 w-12 text-success mx-auto mb-4" />
        <h3 className="text-lg font-medium text-success-800 mb-2">Fiche de présence signée</h3>
        <p className="text-small text-success-600">{stats.signes}/{stats.total} signatures enregistrées</p>
        <div className="flex justify-center gap-3 mt-4">
          <button onClick={handleExportPDF} className="btn btn-secondary gap-2"><Download className="w-4 h-4" /> Télécharger PDF</button>
          <button onClick={handlePrint} className="btn btn-secondary gap-2"><Printer className="w-4 h-4" /> Imprimer</button>
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {/* En-tête */}
      <div className="bg-white border border-border rounded-xl p-4 flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-brand-soft rounded-lg"><Users className="w-5 h-5 text-brand" /></div>
          <div>
            <h3 className="font-semibold text-foreground text-sm">Fiche de présence</h3>
            <p className="text-xs text-muted-foreground">{stats.signes}/{stats.total} signatures &middot; {stats.anacim} ANACIM &middot; {stats.exploitant} Exploitant(s)</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={getIaSuggestion} disabled={isIaLoading} className="action-button hover:text-brand hover:bg-brand/10 transition-all duration-200" title="Suggestion AERORISQ">
            {isIaLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <AerorisqMark className="w-4 h-4" />}
          </button>
          {!readOnly && <button onClick={handleAddRow} className="btn btn-secondary btn-sm gap-2"><UserPlus className="w-4 h-4" /> Ajouter</button>}
          <button onClick={handleExportPDF} className="action-button hover:text-brand hover:bg-brand/10 transition-all duration-200" aria-label="Exporter PDF" title="Exporter PDF"><Download className="w-4 h-4" /></button>
          <button onClick={handlePrint} className="action-button hover:text-brand hover:bg-brand/10 transition-all duration-200" aria-label="Imprimer" title="Imprimer"><Printer className="w-4 h-4" /></button>
        </div>
      </div>

      {iaSuggestion && (
        <div className="bg-info/10 border border-info/30 rounded-lg p-3 flex items-start gap-2">
          <AerorisqMark className="w-4 h-4 text-info mt-0.5 shrink-0" />
          <p className="text-xs text-foreground">{iaSuggestion}</p>
        </div>
      )}

      {/* Tableau */}
      <div className="bg-white border border-border rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full" style={{ borderCollapse: 'collapse' }}>
            <thead>
              <tr className="text-xs uppercase tracking-wide" style={{ backgroundColor: 'var(--s-accent)', color: 'var(--s-accent-ink)' }}>
                <th scope="col" className="p-2 border-r font-semibold text-left whitespace-nowrap" style={{ borderColor: 'var(--s-line)' }}>Nom complet</th>
                <th scope="col" className="p-2 border-r font-semibold text-left whitespace-nowrap" style={{ borderColor: 'var(--s-line)' }}>Structure</th>
                <th scope="col" className="p-2 border-r font-semibold text-left whitespace-nowrap" style={{ borderColor: 'var(--s-line)' }}>Fonction</th>
                <th scope="col" className="p-2 border-r font-semibold text-left whitespace-nowrap" style={{ borderColor: 'var(--s-line)' }}>Téléphone</th>
                <th scope="col" className="p-2 border-r font-semibold text-left whitespace-nowrap" style={{ borderColor: 'var(--s-line)' }}>Email</th>
                <th scope="col" className="p-2 border-r font-semibold text-center whitespace-nowrap" style={{ borderColor: 'var(--s-line)' }}>Signature</th>
                <th scope="col" className="p-2 font-semibold text-center whitespace-nowrap" style={{ color: 'var(--s-accent-ink)' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {[...entries].sort((a, b) => a.ordre - b.ordre).map(entry => {
    const inputClass = readOnly ? `bg-muted-soft p-2 w-full rounded text-sm border border-border ${focusClass}` : `form-input p-2 w-full text-sm ${focusClass}`;
    return (
    <tr key={entry.id} className="border-b border-border hover:bg-muted/30 transition-colors">
      <td className="p-2 border-r border-border"><input aria-label="Nom et prénom" type="text" value={entry.prenom_nom} onChange={e => handleUpdateEntry({ ...entry, prenom_nom: e.target.value })} placeholder="Nom et prénom" className={inputClass} disabled={readOnly} /></td>
      <td className="p-2 border-r border-border"><input aria-label="ANACIM, Exploitant, …" type="text" value={entry.structure} onChange={e => handleUpdateEntry({ ...entry, structure: e.target.value })} placeholder="ANACIM, Exploitant, …" className={inputClass} disabled={readOnly} /></td>
      <td className="p-2 border-r border-border"><input aria-label="Fonction" type="text" value={entry.fonction} onChange={e => handleUpdateEntry({ ...entry, fonction: e.target.value })} placeholder="Fonction" className={inputClass} disabled={readOnly} /></td>
      <td className="p-2 border-r border-border"><input aria-label="Téléphone" type="tel" value={entry.telephone} onChange={e => handleUpdateEntry({ ...entry, telephone: e.target.value })} placeholder="Téléphone" className={inputClass} disabled={readOnly} /></td>
      <td className="p-2 border-r border-border"><input aria-label="Email" type="email" value={entry.email} onChange={e => handleUpdateEntry({ ...entry, email: e.target.value })} placeholder="Email" className={inputClass} disabled={readOnly} /></td>
      <td className="p-2 border-r border-border text-center">
        {entry.signature_url ? (
          <div className="flex items-center justify-center gap-1">
            <span className="badge success text-xs flex items-center gap-1"><CheckCircle2 className="w-3 h-3" /> Signé</span>
            {!readOnly && <button onClick={() => setSigningId(entry.id)} className="action-button hover:text-brand hover:bg-brand/10" aria-label="Re-signer" title="Re-signer"><Signature className="w-3.5 h-3.5" /></button>}
          </div>
        ) : !readOnly ? (
          <button onClick={() => setSigningId(entry.id)} className="btn btn-secondary btn-sm gap-1"><Signature className="w-3 h-3" /> Signer</button>
        ) : null}
      </td>
      <td className="p-2 text-center whitespace-nowrap">{!readOnly && <button onClick={() => handleDeleteEntry(entry.id)} className="action-button hover:text-danger hover:bg-danger/10" aria-label="Supprimer" title="Supprimer"><Trash2 className="w-4 h-4" /></button>}</td>
    </tr>
    );
  })}
              {!readOnly && (
                <tr>
                  <td colSpan={7} className="p-2 text-center">
                    <button onClick={handleAddRow} className="btn btn-secondary btn-sm gap-1"><UserPlus className="w-3.5 h-3.5" /> Ajouter une ligne</button>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {entries.length === 0 && (
        <div className="text-center py-8 text-muted-foreground">
          <Users className="w-10 h-10 mx-auto mb-2 opacity-30" />
          <p className="text-sm">Aucun participant</p>
          {!readOnly && <button onClick={handleAddRow} className="btn btn-secondary btn-sm mt-2">Ajouter un participant</button>}
        </div>
      )}

      {/* Modal Signature */}
      {signingId && createPortal(
        <div className="modal-overlay" data-role={userRole} onClick={() => setSigningId(null)}>
          <div role="dialog" aria-modal="true" aria-label="Fenêtre de dialogue" className="modal-content max-w-xl" onClick={e => e.stopPropagation()}>
            <SignaturePadWithColor
              onSave={(url) => {
                const entry = entries.find(e => e.id === signingId)
                if (entry) {
                  const updated = { ...entry, signature_url: url, signature_date: new Date().toISOString() }
                  const newEntries = entries.map(e => e.id === updated.id ? updated : e)
                  setEntries(newEntries)
                  persistToStore(newEntries)
                  onEntriesChange?.(newEntries)
                  onSignatureSave?.(entry.id, url)
                }
                setSigningId(null)
              }}
              onCancel={() => setSigningId(null)}
              signataireNom={entries.find(e => e.id === signingId)?.prenom_nom || 'Signataire'}
            />
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

export default PresenceSheet;
