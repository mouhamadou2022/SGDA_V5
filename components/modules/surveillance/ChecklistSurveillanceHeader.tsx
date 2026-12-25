'use client';

import React from 'react';
import { Calendar, FileText, MapPin, Users } from 'lucide-react';
import { Card } from '@/components/ui/card';

interface ChecklistSurveillanceHeaderProps {
  /** Titre principal de la page (ex. « Checklist de surveillance »). */
  titre?: string;
  /** Sous-titre métier (ex. « Vérification terrain des actions correctives »). */
  sousTitre: string;
  aerodromeNom: string;
  dateVerification: string;
  dateSurveillance?: string | null;
  typeSurveillance?: string | null;
  codeSurveillance?: string | null;
  equipe?: React.ReactNode;
  onEditObservations?: () => void;
  /** Actions optionnelles alignées à droite (ex. retour, signalement, enregistrer). */
  actions?: React.ReactNode;
  /** Contenu complémentaire optionnel (ex. portée de la checklist standard). */
  children?: React.ReactNode;
}

function formatDateLongue(date?: string | null): string {
  if (!date) return '';
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
}

/**
 * En-tête moderne partagé par les checklists PAC et Suivi des écarts :
 * identité de la surveillance + informations terrain (aérodrome, date, équipe).
 */
export function ChecklistSurveillanceHeader({
  titre = 'Checklist de surveillance',
  sousTitre,
  aerodromeNom,
  dateVerification,
  dateSurveillance,
  typeSurveillance,
  codeSurveillance,
  equipe,
  onEditObservations,
  actions,
  children,
}: ChecklistSurveillanceHeaderProps) {
  const typeLabel = String(typeSurveillance || '').replace(/_/g, ' ').trim()
  const dateLongue = formatDateLongue(dateSurveillance || dateVerification)
  const eyebrow = [
    codeSurveillance ? `Surveillance ${codeSurveillance}` : 'Surveillance',
    typeLabel,
    dateLongue,
  ].filter(Boolean).join(' · ')

  return (
    <Card className="ck-surveillance-header overflow-hidden">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="min-w-0">
          <p className="ck-eyebrow">{eyebrow}</p>
          <h1 className="ck-title">{titre}</h1>
          <p className="ck-subtitle mt-1">{sousTitre}</p>
        </div>
        {(onEditObservations || actions) && (
          <div className="flex items-center gap-2 flex-wrap">
            {actions}
            {onEditObservations && (
              <button
                type="button"
                onClick={onEditObservations}
                className="btn btn-sm px-3 py-1 btn-secondary ck-header-action"
              >
                <FileText className="w-4 h-4" />
                Observations générales
              </button>
            )}
          </div>
        )}
      </div>

      <div className="ck-surveillance-meta mt-4">
        <div className="ck-meta-tile">
          <span className="ck-meta-icon"><MapPin className="w-4 h-4" /></span>
          <div className="min-w-0">
            <span className="ck-meta-label">Aérodrome</span>
            <p className="ck-meta-value">{aerodromeNom}</p>
          </div>
        </div>
        <div className="ck-meta-tile">
          <span className="ck-meta-icon"><Calendar className="w-4 h-4" /></span>
          <div className="min-w-0">
            <span className="ck-meta-label">Date de vérification</span>
            <p className="ck-meta-value">{dateVerification}</p>
          </div>
        </div>
        <div className="ck-meta-tile ck-meta-tile-equipe">
          <span className="ck-meta-icon"><Users className="w-4 h-4" /></span>
          <div className="min-w-0">
            <span className="ck-meta-label">Équipe</span>
            <div className="ck-meta-value ck-meta-equipe">{equipe}</div>
          </div>
        </div>
      </div>

      {children && (
        <div className="ck-header-extra mt-3 pt-3 border-t border-border space-y-2">
          {children}
        </div>
      )}
    </Card>
  )
}
