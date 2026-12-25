// components/modules/surveillance/AvisIAEvaluation.tsx
// Bouton « Demander à l’IA d’évaluer » : l’IA analyse la saisie (état, preuves,
// observations, critères) et affiche un avis de cohérence. Elle ne valide jamais
// à la place de l’inspecteur.
'use client';


import { AerorisqMark } from '@/components/ui/AerorisqMark'
import React, { useState } from 'react';
import { Loader2, AlertTriangle } from 'lucide-react'
import { authFetch } from '@/lib/api/authFetch';

export function AvisIAEvaluation({
  prompt,
  disabled = false,
  className = '',
}: {
  prompt: string;
  disabled?: boolean;
  className?: string;
}) {
  const [chargement, setChargement] = useState(false);
  const [avis, setAvis] = useState('');
  const [erreur, setErreur] = useState('');

  const demander = async () => {
    if (chargement || disabled) return;
    setChargement(true);
    setErreur('');
    try {
      const res = await authFetch('/api/ia/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: `Tu es AERORISQ, assistant de contrôle qualité pour les inspecteurs ANACIM. Analyse l'évaluation suivante et veille à sa cohérence. Tu ne valides pas à la place de l'inspecteur. Réponds en français, en 4 à 6 lignes maximum, en signalant : 1) les incohérences ou manques éventuels, 2) ton avis argumenté sur la conclusion et le risque résiduel. Ne réécris pas les faits et n'invente aucune preuve.\n\n${prompt}`,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Analyse IA indisponible');
      const texte = String(data.content || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
      setAvis(texte || 'Aucun avis retourné.');
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Analyse IA indisponible');
    } finally {
      setChargement(false);
    }
  };

  return (
    <div className={`space-y-1.5 ${className}`}>
      <button
        type="button"
        onClick={demander}
        disabled={disabled || chargement}
        className="inline-flex items-center gap-1.5 btn btn-sm px-2.5 py-1 btn-secondary text-[11px] disabled:opacity-50"
      >
        {chargement ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <AerorisqMark className="w-3.5 h-3.5 text-brand" />}
        {chargement ? 'Analyse AERORISQ...' : 'Demander à l’IA d’évaluer'}
      </button>
      {erreur && (
        <p className="text-[11px] text-danger flex items-start gap-1">
          <AlertTriangle className="w-3 h-3 mt-0.5 flex-shrink-0" /> {erreur}
        </p>
      )}
      {avis && (
        <div className="rounded-lg border border-border bg-muted/30 px-2.5 py-2 text-[11px] text-foreground whitespace-pre-wrap">
          <span className="font-semibold text-foreground">Avis AERORISQ : </span>{avis}
        </div>
      )}
    </div>
  );
}
